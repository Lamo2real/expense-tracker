"""Purchases straight from the bank, through Enable Banking: the licensed company between Kolla and the banks.

The person approves at their own bank. Kolla asks to read, and can never move money. What was bought waits on
Home like the payments from the phone: nothing is added without a tap. Without a contract Enable Banking
only shows the accounts that the owner has linked there, so only the owner is offered this.
Never log a name, an amount, an account or a key.
"""

import base64
import hashlib
import hmac
import json
import re
import secrets
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import urlencode

from app import config
from app.auth import _limit
from app.counts import today
from app.expenses import _keep, _pk
from app.http import ApiError, Request, hash_token, route
from app.store import Item, db
from app.waiting import KEEP_ACCOUNT, _clean

API = "https://api.enablebanking.com"
TIMEOUT = 15  # seconds for one call; some banks are slow
DEADLINE = 13  # for all calls of one fetch: what came must be saved before the function stops at 20
CONSENT = 180 * 86400  # the longest the law allows; some banks allow less
APPROVE_SECONDS = 3600  # how long someone may take at the bank
REST = 6 * 3600  # banks allow about four calls a day when the person is not there
OVERLAP = timedelta(days=10)  # banks book some purchases days later, under the day they were made
MAX_BANKS = 10
PERIOD = timedelta(days=89)  # many banks show no more than this, an hour after the approval
MAX_NEW = 300  # waiting at the same time; the rest come later
SEEN_SECONDS = 400 * 86400
MARK = "ba4c"  # how the app knows a purchase that came from the bank, also after it was added
ENDED = {"EXPIRED_SESSION", "CLOSED_SESSION", "REVOKED_SESSION"}
NOT_THERE = ENDED | {"SESSION_DOES_NOT_EXIST", "404"}

# The kind of shop, as the card networks number them, for shops that Kolla does not know by name.
_KINDS = [
    ("food", "5411 5412 5422 5441 5451 5462 5499 5811 5812 5813 5814 5921"),
    ("transport", "4111 4112 4121 4131 4411 4511 4784 4789 5541 5542 5552 7512 7523"),
    ("health", "5912 5975 5976 7230 7298 7997 8011 8021 8042 8043 8062 8099"),
    ("phone", "4812 4814"),
    ("insurance", "5960 6300"),
    ("family", "5641 5945 8211 8351"),
    ("home", "5200 5211 5231 5251 5261 5712 5714 5719 5722"),
    ("fun", "5815 5816 7832 7922 7929 7932 7933 7941 7991 7996 7998 7999"),
]
_CATEGORY = {code: category for category, codes in _KINDS for code in codes.split()}

# What banks write around the shop's name: "Kortköp 261224 ICA NÄRA" and "ICA NÄRA /26-12-24".
_BEFORE = re.compile(r"^(?:kortköp|köp|kortbetalning|card purchase)\b[\s:]*(?:\d{6}\b\s*)?", re.IGNORECASE)
_AFTER = re.compile(r"[\s/,]+(?:20)?\d{2}-\d{2}-\d{2}$")


class BankError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@route("GET", "/api/banks", auth="owner")
def list_banks(req: Request) -> dict[str, Any]:
    _ready()
    _limit(f"banks#{req.user['id']}", 30, 3600)
    names = {bank["name"] for bank in _banks()}
    return {"banks": sorted(names, key=str.casefold)}


@route("POST", "/api/banks/connect", auth="owner")
def connect(req: Request) -> dict[str, Any]:
    """Where to send the person to approve."""
    _ready()
    _limit(f"bank-connect#{req.user['id']}", 20, 86400)
    name = req.json.get("bank")
    bank = next((bank for bank in _banks() if bank["name"] == name), None)
    if not bank:
        raise ApiError(400, "bad_bank")
    seconds = min(CONSENT, bank.get("maximum_consent_validity") or CONSENT) - 60
    until = datetime.now(UTC) + timedelta(seconds=seconds)
    state = secrets.token_urlsafe(32)
    sk = f"BANKSTATE#{hash_token(state)}"
    db.put({"pk": _pk(req), "sk": sk, "bank": name, "ttl": int(time.time()) + APPROVE_SECONDS})
    _keep(req, sk)
    answer = _ask(
        "POST",
        "/auth",
        {
            "access": {"valid_until": until.isoformat(timespec="seconds")},
            "aspsp": {"name": name, "country": "SE"},
            "state": state,
            "redirect_url": f"{'http' if config.DEV else 'https'}://{req.host}/bank",
            "psu_type": "personal",
            "language": req.user["lang"],
        },
    )
    if not config.DEV and not answer["url"].startswith("https://"):
        raise ApiError(502, "bank_failed")
    return {"url": answer["url"]}


@route("POST", "/api/banks/finish", auth="owner")
def finish(req: Request) -> dict[str, Any]:
    """Back from the bank. The state must be one that this same person was given, or someone could be
    tricked into approving their bank for another person's Kolla. It works once."""
    _ready()
    code, state = req.json.get("code"), req.json.get("state")
    if not isinstance(code, str) or not isinstance(state, str) or not code:
        raise ApiError(400, "bad_state")
    asked = db.take(_pk(req), f"BANKSTATE#{hash_token(state)}")
    if not asked:
        raise ApiError(400, "bad_state")
    session = _ask("POST", "/sessions", {"code": code})
    accounts = [_account(account) for account in session.get("accounts") or [] if account.get("uid")]
    if not accounts:  # not linked at Enable Banking
        _close(session["session_id"])
        raise ApiError(409, "no_accounts")

    saved = db.query(_pk(req), "BANK#")
    before = [bank for bank in saved if bank["bank"] == asked["bank"]]
    if len(saved) - len(before) >= MAX_BANKS:
        _close(session["session_id"])
        raise ApiError(409, "too_many_items")
    until = datetime.fromisoformat(session["access"]["valid_until"])
    # From the 1st of this month. Approved again: from where it stopped.
    stopped = {account["key"]: account["since"] for old in before for account in old["accounts"]}
    bank = {
        "pk": _pk(req),
        "sk": f"BANK#{secrets.token_hex(8)}",
        "bank": asked["bank"],
        "session": session["session_id"],
        "accounts": [{"since": stopped.get(a["key"], f"{today():%Y-%m}-01")} | a for a in accounts],
        "until": int(until.timestamp()),
        "synced": 0,
    }
    db.put(bank)
    _keep(req, bank["sk"])
    for old in before:
        _end(old)
    return {"bank": bank["bank"]}  # the app asks for the purchases next


@route("POST", "/api/banks/sync", auth="owner")
def sync(req: Request) -> dict[str, Any]:
    """The app asks when it opens. Each bank is asked at most every sixth hour."""
    if not config.bank_ready():
        return {"new": 0}
    return {"new": _sync(req, db.query(_pk(req), "BANK#"))}


@route("DELETE", "/api/banks/:id", auth="owner")
def disconnect(req: Request) -> None:
    """Ends the approval at the bank too. What was added stays."""
    if bank := db.get(_pk(req), f"BANK#{req.params['id']}"):
        _end(bank)


def end_all(pk: str) -> None:
    """For someone who leaves, or who is no longer the owner."""
    for bank in db.query(pk, "BANK#"):
        _end(bank)


def _end(bank: Item) -> None:
    """Kolla forgets the bank at once. The approval is kept apart until the bank has ended it too."""
    close = {"pk": bank["pk"], "sk": f"BANKCLOSE#{bank['session']}", "session": bank["session"]}
    if bank["until"] > time.time():
        db.put(close | {"ttl": bank["until"]})
    db.delete(bank["pk"], bank["sk"])
    if _close(bank["session"]):
        db.delete(close["pk"], close["sk"])


def _ready() -> None:
    if not config.bank_ready():
        raise ApiError(409, "bank_off")


def _banks() -> list[Item]:
    query = {"country": "SE", "psu_type": "personal", "service": "AIS"}
    return _ask("GET", f"/aspsps?{urlencode(query)}")["aspsps"]


def _account(account: Item) -> Item:
    """What is needed to fetch, and a way to recognise the account. Never its number."""
    number = account.get("account_id") or {}
    numbers = [number.get("iban"), (number.get("other") or {}).get("identification")]
    numbers += [other.get("identification") for other in account.get("all_account_ids") or []]
    return {
        "uid": account["uid"],
        "key": account.get("identification_hash") or hash_token(account["uid"]),
        "numbers": sorted({_number(n) for n in numbers if n}),
    }


def _number(number: str) -> str:
    """With our key: account numbers are few enough to guess from a hash alone."""
    plain = re.sub(r"\W", "", number).upper()
    return hmac.new(config.bank_key().encode(), plain.encode(), hashlib.sha256).hexdigest()


def _sync(req: Request, banks: list[Item]) -> int:
    now, started = int(time.time()), time.monotonic()
    due = [
        bank
        for bank in banks
        if bank["until"] > now
        and now - bank["synced"] >= REST
        # Said first, so that two devices opened at once do not both ask the bank.
        and db.update(bank["pk"], bank["sk"], {"synced": now}, expect={"synced": bank["synced"]})
    ]
    if not due:
        return 0
    seen = {item["sk"].removeprefix("BANKTX#") for item in db.query(_pk(req), "BANKTX#")}
    waiting = [item for item in db.query(_pk(req), "WAIT#") if item["from"] == "account"]
    own = {number for bank in banks for account in bank["accounts"] for number in account["numbers"]}
    for late in db.query(_pk(req), "BANKCLOSE#"):
        if _close(late["session"]):
            db.delete(late["pk"], late["sk"])
    jobs = [(bank, account) for bank in due for account in bank["accounts"]]
    with ThreadPoolExecutor(8) as pool:
        answers = list(pool.map(lambda job: _fetch(*job, started), jobs))
        found = [row for rows, _ in answers for row in _purchases(rows, own)]
        new = list({row["id"]: row for row in found if row["id"] not in seen}.values())
        room = max(0, MAX_NEW - len(waiting))
        list(pool.map(lambda row: _save(req, row, now), new[:room]))
    _keep_all(req, new[:room])

    for bank in due:
        errors = {
            account["uid"]: error
            for (b, account), (_, error) in zip(jobs, answers, strict=True)
            if b is bank and error
        }
        codes = set(errors.values())
        if codes & ENDED:
            db.update(bank["pk"], bank["sk"], {"until": 0})
            continue
        changes: Item = {}
        if len(new) <= room:  # each account on its own, so that one that fails does not hold the others back
            since = (today() - OVERLAP).isoformat()
            changes["accounts"] = [
                account if account["uid"] in errors else account | {"since": max(account["since"], since)}
                for account in bank["accounts"]
            ]
        if (codes - {"ASPSP_RATE_LIMIT_EXCEEDED"}) or len(new) > room:
            changes["synced"] = now - REST + 3600  # again in an hour
        db.update(bank["pk"], bank["sk"], changes)
    return len(new[:room])


def _save(req: Request, row: Item, now: int) -> None:
    item = {"pk": _pk(req), "sk": f"WAIT#{row['id']}", "from": "account", "at": now}
    db.put(item | {"ttl": now + KEEP_ACCOUNT} | row)
    db.put({"pk": _pk(req), "sk": f"BANKTX#{row['id']}", "ttl": now + SEEN_SECONDS})


def _keep_all(req: Request, rows: list[Item]) -> None:
    """As _keep, but for many: takes them back if the account was deleted meanwhile."""
    user = db.get(_pk(req), "PROFILE")
    if rows and (not user or user.get("deleting")):
        for row in rows:
            db.delete(_pk(req), f"WAIT#{row['id']}")
            db.delete(_pk(req), f"BANKTX#{row['id']}")
        raise ApiError(401, "unauthorized")


def _fetch(_bank: Item, account: Item, started: float) -> tuple[list[Item], str | None]:
    """What has happened on an account, and what went wrong, if anything did."""
    rows: list[Item] = []
    query = {"date_from": account["since"]}
    try:
        while True:
            left = DEADLINE - (time.monotonic() - started)
            if left < 2:
                return rows, "TOO_SLOW"
            path = f"/accounts/{account['uid']}/transactions?{urlencode(query)}"
            try:
                answer = _ask("GET", path, raw=True, timeout=left)
            except BankError as error:
                latest = {"date_from": (today() - PERIOD).isoformat()}
                if error.code != "WRONG_TRANSACTIONS_PERIOD" or query == latest:
                    raise
                rows, query = [], latest
                continue
            rows += [row | {"account": account["key"]} for row in answer.get("transactions") or []]
            if not (more := answer.get("continuation_key")):
                return rows, None
            query["continuation_key"] = more
    except BankError as error:
        return rows, error.code


def _purchases(rows: list[Item], own: set[str]) -> list[Item]:
    """Money that has left the account for someone else, as items that can wait on Home."""
    found, same = [], {}
    for row in rows:
        if row.get("credit_debit_indicator") != "DBIT" or row.get("status") != "BOOK":
            continue
        to = row.get("creditor_account") or {}
        numbers = [to.get("iban"), (to.get("other") or {}).get("identification")]
        also = row.get("creditor_account_additional_identification") or []
        numbers += [other.get("identification") for other in also]
        if any(_number(number) in own for number in numbers if number):
            continue  # between the person's own accounts
        day = _day(row)
        amount = _amount(row.get("transaction_amount") or {})
        if not day or not amount:
            continue
        said = [_clean(line) for line in row.get("remittance_information") or [] if line]
        written = _clean((row.get("creditor") or {}).get("name") or "") or " ".join(said)
        title = (_BEFORE.sub("", _AFTER.sub("", written)).strip() or written)[:120]
        what = [row["account"], day, amount, title]
        if reference := row.get("entry_reference"):
            what = [row["account"], reference, amount]  # some banks use one reference for many
        else:  # two coffees on one day are two purchases
            same[tuple(what)] = nth = same.get(tuple(what), 0) + 1
            what.append(nth)
        item = {"id": MARK + hash_token(json.dumps(what))[:12], "title": title, "text": amount}
        item["date"] = min(day, today().isoformat())  # a weekend can be booked on the Monday after
        if category := _CATEGORY.get(str(row.get("merchant_category_code") or "")):
            item["category"] = category
        found.append(item)
    return found


def _day(row: Item) -> str | None:
    """The day it was bought, or else the day the bank wrote it down, as the bank says it: it is part of the
    id, which must be the same tomorrow."""
    for field in ("transaction_date", "booking_date", "value_date"):
        try:
            return date.fromisoformat((row.get(field) or "")[:10]).isoformat()
        except ValueError:
            continue
    return None


def _amount(amount: Item) -> str | None:
    """As the app reads it: "1234,50 kr", or "12,00 EUR"."""
    try:
        value = abs(Decimal(amount["amount"])).quantize(Decimal("0.01"))
    except (KeyError, TypeError, InvalidOperation):
        return None
    currency = str(amount.get("currency") or "")
    if not value or not re.fullmatch(r"[A-Z]{3}", currency):
        return None
    return f"{value}".replace(".", ",") + (" kr" if currency == "SEK" else f" {currency}")


def _close(session: str) -> bool:
    """Whether the approval has ended."""
    try:
        _ask("DELETE", f"/sessions/{session}", raw=True, timeout=5)
    except BankError as error:
        print(f"bank session not closed: {error.code}")
        return error.code in NOT_THERE
    return True


def _ask(
    method: str, path: str, body: Item | None = None, *, raw: bool = False, timeout: float = TIMEOUT
) -> Item:
    """One call to Enable Banking. With raw, its own error code comes as a BankError."""
    call = urllib.request.Request(  # noqa: S310  (always API)
        API + path,
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={
            "authorization": f"Bearer {_token()}",
            "content-type": "application/json",
            "accept": "application/json",
            "user-agent": "expenses/1.0",
        },
    )
    try:
        with urllib.request.urlopen(call, timeout=timeout) as answer:  # noqa: S310
            return json.loads(answer.read() or b"{}")
    except urllib.error.HTTPError as error:
        try:
            code = str(json.loads(error.read()).get("error") or error.code)
        except (ValueError, AttributeError, OSError):
            code = str(error.code)
    except (OSError, ValueError) as error:
        code = type(error).__name__
    code = code if re.fullmatch(r"\w{1,60}", code) else "unknown"
    if raw:
        raise BankError(code)
    print(f"bank failed: {code}")
    raise ApiError(502, "bank_failed") from None


def _token() -> str:
    """Signed with the key that only this server has."""
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding

    now = int(time.time())
    head = {"typ": "JWT", "alg": "RS256", "kid": config.bank_app().strip()}
    claims = {"iss": "enablebanking.com", "aud": "api.enablebanking.com", "iat": now, "exp": now + 600}
    signed = ".".join(_base64(json.dumps(part).encode()) for part in (head, claims))
    key = serialization.load_pem_private_key(config.bank_key().encode(), None)
    return f"{signed}.{_base64(key.sign(signed.encode(), padding.PKCS1v15(), hashes.SHA256()))}"


def _base64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()
