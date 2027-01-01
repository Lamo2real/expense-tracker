"""Payments that the phone sends by itself. They wait on Home until the person adds them or says no.

The phone's key can only call add_waiting: it reads nothing and changes no total.
Never log a title, a text or a key.
"""

import json
import re
import time
import unicodedata
from typing import Any

from app.auth import _TURNING, _limit
from app.counts import today
from app.expenses import _category, _date, _keep, _new_id, _pk
from app.http import ApiError, Request, hash_token, new_key, route
from app.store import db

MAX_WAITING = 50
KEEP_SECONDS = 30 * 86400
KEEP_ACCOUNT = 90 * 86400  # from the bank itself (bank.py), which Kolla asks for only once
SAME_SECONDS = 60  # a phone can send one payment twice

# Texts from a bank can hold more than the payment. Codes are not saved, and balances are taken out.
_MONEY = r"kronor|kr|sek|eur|usd|gbp|nok|dkk|€|:-"
_DIGITS = rf"(?:\d{{4,8}}|\d{{3}} \d{{3}})(?![.,-]?\d| ?(?:{_MONEY}))"  # a code, not an amount or a date
_CODE = re.compile(
    r"engångs(?:kod|lösen)|verifi(?:erings|kations)kod|säkerhetskod|din kod|passcode"
    r"|(?:one[- ]time|verification|security) (?:code|password)"
    rf"|(?:kod(?:en)?|lösenord)\b:?\s?(?:är )?{_DIGITS}"
    rf"|\b(?:code|password|otp|pin)(?::| is)\s?{_DIGITS}"  # "Dress Code 4512" is a shop
    rf"|{_DIGITS} (?:är|is|as|som) (?:din|your)\b",
    re.IGNORECASE,
)
_BALANCE = re.compile(
    r"(saldot?|(?<!new )balance|disponibelt|tillgängligt|\bavailable|\bkvar\b)"  # New Balance is a shop
    r"(?:[^\w.,;!?]|belopp|efter köp(?:et)?|after (?:this )?purchase|på|kontot|konto|kortet|är|nu|is|now|of"
    rf"|{_MONEY})*+"  # possessive: ":-" matches in two ways, and trying both again and again never ends
    rf"\d(?:[ .,]?\d)*(?: ?(?:{_MONEY}))?",
    re.IGNORECASE,
)


@route("POST", "/api/waiting", auth="key")
def add_waiting(req: Request) -> dict[str, Any]:
    _limit(f"waiting#{req.user['id']}", 60, 3600)
    source, title, text = _payment(req)
    if not req.key["used"]:
        db.update(_pk(req), "WAITKEY", {"used": True}, expect={"hash": req.key["hash"]})
    if not title and not text:  # the person tries the shortcut without a payment
        return {}
    if source == "bank":
        if _CODE.search(f"{title}\n{text}"):
            return {}
        title, text = _BALANCE.sub(r"\1", title), _BALANCE.sub(r"\1", text)
    title, text = title[:120], text[:400]  # cut, never refused: a refused payment is lost

    now = int(time.time())
    payment = {"from": source, "title": title, "text": text}
    saved = db.query(_pk(req), "WAIT#")
    if any(payment.items() <= item.items() and now - item["at"] < SAME_SECONDS for item in saved):
        return {}
    if sum(item["from"] != "account" for item in saved) >= MAX_WAITING:
        raise ApiError(409, "too_many_items")
    # The id follows from the payment, so that two calls at the same moment write one item.
    waiting_id = hash_token(json.dumps([source, title, text, now // SAME_SECONDS]))[:16]
    sk = f"WAIT#{waiting_id}"
    item = {"id": waiting_id, "date": today().isoformat(), "at": now, "ttl": now + KEEP_SECONDS}
    db.put({"pk": _pk(req), "sk": sk} | payment | item)
    _keep(req, sk)
    return {}


@route("PUT", "/api/waiting/:id")
def put_back(req: Request) -> None:
    """Undo: the app sends back a payment that was just added or removed, as /api/state gave it.
    Balances are not taken out again: a second time can take the payment's own amount."""
    waiting_id = _new_id(req.params)
    _limit(f"waiting-back#{req.user['id']}", 60, 3600)
    source, title, text, at = (req.json.get(field) for field in ("from", "title", "text", "at"))
    if source not in ("tap", "bank", "account"):
        raise ApiError(400, "bad_from")
    if not isinstance(title, str) or not isinstance(text, str):
        raise ApiError(400, "bad_text")
    title, text = _clean(title)[:120], _clean(text)[:400]
    if not (title or text) or (source == "bank" and _CODE.search(f"{title}\n{text}")):
        raise ApiError(400, "bad_text")
    now = int(time.time())
    keep = KEEP_ACCOUNT if source == "account" else KEEP_SECONDS
    if type(at) is not int or not now - keep < at <= now:
        raise ApiError(400, "bad_at")
    item = {"id": waiting_id, "from": source, "title": title, "text": text, "date": _date(req.json, "date")}
    if "category" in req.json:
        item["category"] = _category(req.json)

    saved = db.query(_pk(req), "WAIT#")
    others = sum(other["from"] != "account" and other["id"] != waiting_id for other in saved)
    if source != "account" and others >= MAX_WAITING:
        raise ApiError(409, "too_many_items")
    sk = f"WAIT#{waiting_id}"
    db.put({"pk": _pk(req), "sk": sk} | item | {"at": at, "ttl": at + keep})
    _keep(req, sk)


@route("DELETE", "/api/waiting/:id")
def delete_waiting(req: Request) -> None:
    db.delete(_pk(req), f"WAIT#{req.params['id']}")


@route("POST", "/api/waiting/key")
def make_key(req: Request) -> dict[str, Any]:
    _limit(f"waiting-key#{req.user['id']}", 10, 86400)
    key, item = new_key(req.user)
    db.put(item)
    _keep(req, item["sk"])
    return {"key": key}


@route("DELETE", "/api/waiting/key")
def delete_key(req: Request) -> None:
    db.delete(_pk(req), "WAITKEY")


def _payment(req: Request) -> tuple[str, str, str]:
    """What the shortcut sent: ?from=, and a body with the title on the first line and the text below it.
    Plain text, because a shortcut cannot put a shop's name safely into JSON."""
    source = req.query.get("from")
    if source not in ("tap", "bank"):
        raise ApiError(400, "bad_from")
    title, _, text = req.text.partition("\n")
    return source, _clean(title), _clean(text)


def _clean(value: str) -> str:
    """Single spaces, no empty lines, and nothing invisible that breaks or turns the text."""
    value = _TURNING.sub("", unicodedata.normalize("NFC", value))
    value = "".join(c for c in value if c.isspace() or unicodedata.category(c) not in ("Cc", "Cs"))
    lines = [" ".join(line.split()) for line in value.splitlines()]
    return "\n".join(line for line in lines if line)
