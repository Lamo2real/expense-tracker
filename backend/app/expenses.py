"""A person's own money: recurring costs, purchases, budgets, loans, and the state call that returns it all.

Tenant isolation: every key starts with _pk(req), built from the signed-in user and nothing else.
"""

import re
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from typing import Any

from app import auth, config, counts, loans
from app.auth import _limit, me_json
from app.counts import today
from app.http import ApiError, Request, key_works, route
from app.overview import overview, price_at
from app.store import Item, db

CATEGORIES = {
    "home", "electricity", "water", "heating", "loans", "subscriptions", "food", "transport",
    "insurance", "phone", "health", "family", "fun", "savings", "other",
}  # fmt: skip
INTERVALS = (1, 2, 3, 6, 12)
YEARS = range(1950, 2101)
MAX_AMOUNT = 100_000_000_000  # a billion kronor, in öre

# Far more than anyone needs, but one account must not be able to keep the API busy.
MAX_RECURRING = 300
MAX_LOANS = 50
MAX_PURCHASES = 3000  # per year
MAX_HISTORY = 200  # price changes, or pauses, of one recurring cost


# State


@route("GET", "/api/state")
def state(req: Request) -> dict[str, Any]:
    now = today()
    year = _year(req.query.get("year", str(now.year)))
    month = f"{now:%Y-%m}"

    # Side by side, and only the year that is shown: the time does not grow with the years of purchases.
    with ThreadPoolExecutor(8) as pool:
        allowed = pool.submit(_limit, f"state#{req.user['id']}", 120, 60)
        found = [pool.submit(db.query, _pk(req), prefix) for prefix in ("REC#", "LOAN#", f"BUY#{year}-")]
        limits = pool.submit(db.get, _pk(req), "BUDGETS")
        from_phone = pool.submit(db.query, _pk(req), "WAIT")  # the payments, and the key that sends them
        linked = pool.submit(_linked_banks, req)
        pool.submit(counts.seen, req.user, now)
    allowed.result()
    costs, owned_loans, purchases = ([_public(item) for item in query.result()] for query in found)
    recurring = [_with_every(cost) for cost in costs]
    budgets = (limits.result() or {"limits": {}})["limits"]
    return {
        "me": me_json(req.user),
        "recurring": recurring,
        "loans": [_with_summary(loan, now) for loan in owned_loans],
        "purchases": purchases,
        "budgets": budgets,
        "overview": overview(year, month, recurring, owned_loans, purchases),
        **linked.result(),
    } | _phone(req.user, from_phone.result())


def _linked_banks(req: Request) -> dict[str, Any]:
    """Left out for those who cannot connect a bank: see bank.py."""
    if req.user["role"] != "owner":
        return {}
    try:
        if not config.bank_ready():
            return {}
    except Exception as error:  # the settings live in another service, and Kolla opens without them
        print(f"bank settings failed: {type(error).__name__}")
        return {}
    banks = [
        {"id": bank["sk"].removeprefix("BANK#"), "bank": bank["bank"], "until": bank["until"]}
        for bank in db.query(_pk(req), "BANK#")
    ]
    return {"banks": banks}


def _phone(user: Item, items: list[Item]) -> dict[str, Any]:
    """The payments that wait for a yes, newest first, and whether the phone is set up to send them."""
    key = next((item for item in items if item["sk"] == "WAITKEY"), None)
    fields = ("id", "from", "title", "text", "date", "at")
    waiting = [
        {field: item[field] for field in fields}
        | ({"category": item["category"]} if "category" in item else {})  # a guess from the bank
        for item in items
        if item is not key
    ]
    return {
        "waiting": sorted(waiting, key=lambda item: item["at"], reverse=True),
        "phone": "off" if not key or not key_works(user, key) else "on" if key["used"] else "new",
    }


# Recurring costs


@route("POST", "/api/recurring")
def add_recurring(req: Request) -> dict[str, Any]:
    start = _date(req.json, "start")
    every = _every(req.json)
    cost = {
        "id": _new_id(req.json),
        "name": _name(req.json),
        "category": _category(req.json),
        "service": _service(req.json),
        "start": start,
        "end": None,
        "pauses": [],
        "prices": [{"from": start[:7], "amount": _amount(req.json), "every": every}],
    }
    _make_room(req, cost["id"], db.query(_pk(req), "REC#"), MAX_RECURRING)
    _save(req, f"REC#{cost['id']}", cost)
    return _with_every(cost)


@route("PUT", "/api/recurring/:id")
def change_recurring(req: Request) -> dict[str, Any]:
    checks = {"name": _name, "category": _category, "service": _service}
    changes: Item = {field: check(req.json) for field, check in checks.items() if field in req.json}
    expect = None
    if req.json.keys() & {"amount", "every", "from", "start"}:
        cost = _found(db.get(_pk(req), _recurring_sk(req)))
        expect = {"prices": cost["prices"]}  # two devices at once must not lose a price
        if "start" in req.json:
            expect |= {field: cost[field] for field in ("start", "end", "pauses")}
            changes |= _new_start(req.json, cost)
            cost |= changes
        if req.json.keys() & {"amount", "every", "from"}:
            changes["prices"] = _new_prices(req.json, cost)
    if not changes:
        raise ApiError(400, "nothing_to_change")
    return _with_every(_public(_change(req, _recurring_sk(req), changes, expect)))


def _new_start(data: dict[str, Any], cost: Item) -> Item:
    """Another first payment. The first price moves along, and must stay before every later change."""
    start = _date(data, "start")
    first, *later = cost["prices"]
    changed = [price["from"] for price in later[:1]] + [pause["from"] for pause in cost["pauses"][:1]]
    if any(start[:7] >= month for month in changed) or (cost["end"] and start[:7] > cost["end"]):
        raise ApiError(400, "bad_start")
    return {"start": start, "prices": [first | {"from": start[:7]}, *later]}


def _new_prices(data: dict[str, Any], cost: Item) -> list[Item]:
    """The price history with a new amount, a new interval or both. Earlier months stay as they were.
    An interval sent without a month counts from this month."""
    first = cost["start"][:7]
    since = _month(data, "from") if data.keys() & {"amount", "from"} else max(_this_month(), first)
    if since < first:
        raise ApiError(400, "bad_from")
    old = price_at(cost, since)
    new = {
        "from": since,
        "amount": _amount(data) if "amount" in data else old["amount"],
        "every": _every(data) if "every" in data else old["every"],
    }
    if new | {"from": old["from"]} == old:
        return cost["prices"]
    before = [price for price in cost["prices"] if price["from"] < since]
    after = [price for price in cost["prices"] if price["from"] > since]
    # Later prices follow the new interval, up to the next month in which the interval changes anyway.
    for i, price in enumerate(after):
        if price["every"] != old["every"]:
            break
        after[i] = price | {"every": new["every"]}
    prices = [*before, new, *after]
    if len(prices) > MAX_HISTORY:
        raise ApiError(409, "too_many_items")
    return prices


@route("POST", "/api/recurring/:id/stop")
def stop_recurring(req: Request) -> dict[str, Any]:
    end = _month(req.json, "month")
    cost = _found(db.get(_pk(req), _recurring_sk(req)))
    if end < cost["start"][:7]:
        raise ApiError(400, "bad_month")
    pauses = cost["pauses"]
    # A pause after the end stays, for when the end was wrong. Only undoing a resume removes the one it made.
    if req.json.get("undo") is True:
        made = loans._next(end)
        # Costs resumed before the replaced pauses were kept have no before_resume.
        pauses = cost.get("before_resume", [pause for pause in pauses if pause["from"] != made])
    return _set_end(req, cost, end, pauses)


@route("POST", "/api/recurring/:id/resume")
def resume_recurring(req: Request) -> dict[str, Any]:
    """Pay again from this month. The months since the stop stay unpaid."""
    cost = _found(db.get(_pk(req), _recurring_sk(req)))
    # The new pause covers those after the end.
    pauses = [pause for pause in cost["pauses"] if not cost["end"] or pause["from"] <= cost["end"]]
    if cost["end"] and cost["end"] < _this_month():
        last_month = today().replace(day=1) - timedelta(days=1)
        if (since := loans._next(cost["end"])) <= f"{last_month:%Y-%m}":
            pauses = [*pauses, {"from": since, "to": f"{last_month:%Y-%m}"}]
    if len(pauses) > MAX_HISTORY:
        raise ApiError(409, "too_many_items")
    # Kept for undo. Pressed twice, the second must not replace them.
    replaced = {"before_resume": cost["pauses"]} if cost["end"] else {}
    return _set_end(req, cost, None, pauses, replaced)


@route("DELETE", "/api/recurring/:id")
def delete_recurring(req: Request) -> None:
    db.delete(_pk(req), _recurring_sk(req))


def _set_end(
    req: Request, cost: Item, end: str | None, pauses: list[Item], more: Item | None = None
) -> dict[str, Any]:
    expect = {field: cost[field] for field in ("start", "end", "pauses")}
    changes = {"end": end, "pauses": pauses} | (more or {})
    return _with_every(_public(_change(req, _recurring_sk(req), changes, expect)))


def _with_every(cost: Item) -> dict[str, Any]:
    """With the interval in force now (or at the start, when that is still to come)."""
    return cost | {"every": price_at(cost, max(_this_month(), cost["start"][:7]))["every"]}


def _recurring_sk(req: Request) -> str:
    return f"REC#{req.params['id']}"


# Loans


@route("POST", "/api/loans")
def add_loan(req: Request) -> dict[str, Any]:
    loan = {"id": _new_id(req.json)} | _loan_input(req.json)
    answer = _with_summary(loan, today())
    _make_room(req, loan["id"], db.query(_pk(req), "LOAN#"), MAX_LOANS)
    _save(req, f"LOAN#{loan['id']}", loan)
    return answer


@route("POST", "/api/loans/preview")
def preview_loan(req: Request) -> dict[str, Any]:
    return loans.summary(_loan_input(req.json), today().isoformat())


@route("PUT", "/api/loans/:id")
def change_loan(req: Request) -> dict[str, Any]:
    """Only what is sent changes, so a device with old data keeps what another one added."""
    saved = _found(db.get(_pk(req), _loan_sk(req)))
    loan = _loan_input(saved | req.json)
    answer = _with_summary(loan, today())  # refuses a loan that never ends, before anything is saved
    expect = {field: saved.get(field) for field in loan}
    return answer | _public(_change(req, _loan_sk(req), loan, expect))


@route("GET", "/api/loans/:id/schedule")
def loan_schedule(req: Request) -> dict[str, Any]:
    return {"rows": loans.schedule(_public(_found(db.get(_pk(req), _loan_sk(req)))))}


@route("DELETE", "/api/loans/:id")
def delete_loan(req: Request) -> None:
    db.delete(_pk(req), _loan_sk(req))


def _loan_input(data: dict[str, Any]) -> Item:
    return loans.normalize(data) | {"name": _name(data), "service": _service(data)}


def _with_summary(loan: Item, day: date) -> dict[str, Any]:
    return loan | {"summary": loans.summary(loan, day.isoformat())}


def _loan_sk(req: Request) -> str:
    return f"LOAN#{req.params['id']}"


# Purchases: the date is part of the key, so an id is looked up among the person's own purchases.


@route("POST", "/api/purchases")
def add_purchase(req: Request) -> dict[str, Any]:
    purchase = _put_purchase(req, _new_id(req.json), db.query(_pk(req), "BUY#"))
    # A payment sent by the phone is added under its own id, and then waits no more.
    db.delete(_pk(req), f"WAIT#{purchase['id']}")
    return purchase


@route("PUT", "/api/purchases/:id")
def change_purchase(req: Request) -> dict[str, Any]:
    saved = db.query(_pk(req), "BUY#")
    if not _with_id(saved, req.params["id"]):
        raise ApiError(404, "not_found")
    return _put_purchase(req, req.params["id"], saved)


@route("DELETE", "/api/purchases/:id")
def delete_purchase(req: Request) -> None:
    found = _with_id(db.query(_pk(req), "BUY#"), req.params["id"])
    # Look again when one is gone already: it can have been moved to another date a moment ago.
    while not all([db.take(item["pk"], item["sk"]) for item in found]):
        found = _with_id(db.query(_pk(req), "BUY#"), req.params["id"])


def _put_purchase(req: Request, purchase_id: str, saved: list[Item]) -> dict[str, Any]:
    """Save a new purchase, or change the one with this id. `saved` is all the person has."""
    old = next(iter(_with_id(saved, purchase_id)), None)
    purchase = {
        "id": purchase_id,
        "name": _name(req.json),
        "category": _category(req.json),
        "service": _service(req.json),
        "date": _date(req.json, "date"),
        "amount": _amount(req.json),
    }
    year = purchase["date"][:4]
    if not old or old["date"][:4] != year:
        _make_room(req, purchase_id, [i for i in saved if i["date"][:4] == year], MAX_PURCHASES)
    sk = f"BUY#{purchase['date']}#{purchase_id}"
    if old and old["sk"] == sk:
        _change(req, sk, purchase)
    else:
        _save(req, sk, purchase, instead_of=old)
    return purchase


def _with_id(items: list[Item], wanted: str) -> list[Item]:
    return [item for item in items if item["id"] == wanted]


# Budgets


@route("PUT", "/api/budgets")
def set_budgets(req: Request) -> dict[str, Any]:
    """Change only the limits that are sent; null removes one. Other devices' limits are left alone."""
    if not req.json.keys() <= CATEGORIES:
        raise ApiError(400, "bad_category")
    sent = {name: None if req.json[name] is None else _amount(req.json, name) for name in req.json}
    key = {"pk": _pk(req), "sk": "BUDGETS"}
    for _ in range(10):
        item = db.get(**key)
        merged = (item["limits"] if item else {}) | sent
        limits = {name: amount for name, amount in merged.items() if amount is not None}
        if item:
            saved = db.update(**key, changes={"limits": limits}, expect={"limits": item["limits"]})
        else:
            saved = db.put(key | {"limits": limits}, if_absent=True)
            _keep(req, key["sk"])
        if saved:
            return limits
    raise ApiError(409, "conflict")


# Keys and items


def _pk(req: Request) -> str:
    return f"U#{req.user['id']}"


def _make_room(req: Request, new_id: str, saved: list[Item], most: int) -> None:
    """Before something new is saved: neither too much at once nor too much in all. Saving the same id
    again takes no room."""
    _limit(f"add#{req.user['id']}", 300, 3600)
    if len(saved) >= most and not _with_id(saved, new_id):
        raise ApiError(409, "too_many_items")


def _save(req: Request, sk: str, values: Item, *, instead_of: Item | None = None) -> None:
    item = {"pk": _pk(req), "sk": sk} | values
    if not instead_of:
        db.put(item)
    elif not db.move(instead_of, item):
        raise ApiError(409, "conflict")  # changed or deleted on another device a moment ago
    _keep(req, sk)
    if instead_of is None:
        counts.started(req.user, today())


def _keep(req: Request, sk: str) -> None:
    """After a write: take it back if the account was deleted meanwhile, or it would stay for good."""
    user = db.get(_pk(req), "PROFILE")
    if not user or user.get("deleting"):
        db.delete(_pk(req), sk)
        raise ApiError(401, "unauthorized")


def _change(req: Request, sk: str, changes: Item, expect: Item | None = None) -> Item:
    if changed := db.update(_pk(req), sk, changes, expect=expect):
        return changed
    # When DynamoDB's answer is lost, the library sends the change again and the first one is in its way.
    item = _found(db.get(_pk(req), sk))
    if changes.items() <= item.items():
        return item
    raise ApiError(409, "conflict")


def _new_id(data: dict[str, Any]) -> str:
    """Picked by the app, so that saving again after a lost answer writes the same item, not a second one."""
    value = data.get("id")
    if value is None:
        return secrets.token_hex(8)
    if isinstance(value, str) and re.fullmatch(r"[0-9a-f]{16}", value):
        return value
    raise ApiError(400, "bad_id")


def _found(item: Item | None) -> Item:
    if item is None:
        raise ApiError(404, "not_found")
    return item


def _public(item: Item) -> dict[str, Any]:
    return {key: value for key, value in item.items() if key not in ("pk", "sk", "before_resume")}


def _this_month() -> str:
    return f"{today():%Y-%m}"


# Validation: every value is checked for type and range, or the call fails with bad_<field>.


def _name(data: dict[str, Any]) -> str:
    return auth._name(data.get("name"))


def _category(data: dict[str, Any]) -> str:
    value = data.get("category")
    if isinstance(value, str) and value in CATEGORIES:
        return value
    raise ApiError(400, "bad_category")


def _service(data: dict[str, Any]) -> str | None:
    """A catalogue id, or app:<number> for a company found by live lookup."""
    value = data.get("service")
    if value is None or (isinstance(value, str) and re.fullmatch(r"[a-z0-9-]{1,40}|app:[0-9]{1,12}", value)):
        return value
    raise ApiError(400, "bad_service")


def _every(data: dict[str, Any]) -> int:
    value = data.get("every")
    if type(value) is int and value in INTERVALS:
        return value
    raise ApiError(400, "bad_every")


def _amount(data: dict[str, Any], field: str = "amount") -> int:
    value = data.get(field)
    if type(value) is int and 0 < value <= MAX_AMOUNT:  # type(), because True is an int too
        return value
    raise ApiError(400, "bad_amount")


def _date(data: dict[str, Any], field: str) -> str:
    value = data.get(field)
    if isinstance(value, str) and _is_date(value):
        return value
    raise ApiError(400, f"bad_{field}")


def _month(data: dict[str, Any], field: str) -> str:
    value = data.get(field)
    if isinstance(value, str) and _is_date(f"{value}-01"):
        return value
    raise ApiError(400, f"bad_{field}")


def _is_date(value: str) -> bool:
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return False
    try:
        return date.fromisoformat(value).year in YEARS
    except ValueError:
        return False


def _year(value: str) -> int:
    if re.fullmatch(r"[0-9]{4}", value) and int(value) in YEARS:
        return int(value)
    raise ApiError(400, "bad_year")
