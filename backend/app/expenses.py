"""A person's own money: recurring costs, purchases, budgets, loans, and the state call that returns it all.

Tenant isolation: every key starts with _pk(req), built from the signed-in user and nothing else.
"""

import re
import secrets
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app import loans
from app.auth import _limit, me_json
from app.http import ApiError, Request, route
from app.overview import overview, price_at
from app.store import Item, db

CATEGORIES = {
    "home", "electricity", "water", "heating", "loans", "subscriptions", "food", "transport",
    "insurance", "phone", "health", "family", "fun", "savings", "other",
}  # fmt: skip
INTERVALS = (1, 2, 3, 6, 12)
YEARS = range(1950, 2101)
MAX_AMOUNT = 100_000_000_000  # a billion kronor, in öre
MAX_NAME = 80

# Far more than anyone needs, but one account must not be able to keep the API busy.
MAX_RECURRING = 300
MAX_LOANS = 50
MAX_PURCHASES = 3000  # per year
MAX_HISTORY = 200  # price changes, or pauses, of one recurring cost


def today() -> date:
    return datetime.now(ZoneInfo("Europe/Stockholm")).date()


# State


@route("GET", "/api/state")
def state(req: Request) -> dict[str, Any]:
    now = today()
    year = _year(req.query.get("year", str(now.year)))
    month = f"{now:%Y-%m}"

    # Side by side, and only the year that is shown: the time does not grow with the years of purchases.
    with ThreadPoolExecutor(5) as pool:
        allowed = pool.submit(_limit, f"state#{req.user['id']}", 120, 60)
        found = [pool.submit(db.query, _pk(req), prefix) for prefix in ("REC#", "LOAN#", f"BUY#{year}-")]
        limits = pool.submit(db.get, _pk(req), "BUDGETS")
    allowed.result()
    costs, owned_loans, purchases = ([_public(item) for item in query.result()] for query in found)
    recurring = [_with_every(cost) for cost in costs]
    budgets = (limits.result() or {"limits": {}})["limits"]
    return {
        "me": me_json(req.user),
        "recurring": recurring,
        "loans": [_with_summary(loan, month) for loan in owned_loans],
        "purchases": purchases,
        "budgets": budgets,
        "overview": overview(year, month, recurring, owned_loans, purchases),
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
    _make_room(req, "REC#", MAX_RECURRING)
    db.put({"pk": _pk(req), "sk": f"REC#{cost['id']}"} | cost)
    return _with_every(cost)


@route("PUT", "/api/recurring/:id")
def change_recurring(req: Request) -> dict[str, Any]:
    checks = {"name": _name, "category": _category, "service": _service}
    changes: Item = {field: check(req.json) for field, check in checks.items() if field in req.json}
    expect = None
    if req.json.keys() & {"amount", "every", "from"}:
        cost = _found(db.get(_pk(req), _recurring_sk(req)))
        changes["prices"] = _new_prices(req.json, cost)
        expect = {"prices": cost["prices"]}  # two devices at once must not lose a price
    if not changes:
        raise ApiError(400, "nothing_to_change")
    changed = db.update(_pk(req), _recurring_sk(req), changes, expect=expect)
    if changed is None and expect:
        raise ApiError(409, "conflict")
    return _with_every(_public(_found(changed)))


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
    # A pause after the end means nothing any more. This also undoes a resume.
    return _set_end(req, cost, end, [pause for pause in cost["pauses"] if pause["from"] <= end])


@route("POST", "/api/recurring/:id/resume")
def resume_recurring(req: Request) -> dict[str, Any]:
    """Pay again from this month. The months since the stop stay unpaid."""
    cost = _found(db.get(_pk(req), _recurring_sk(req)))
    pauses = cost["pauses"]
    if cost["end"] and cost["end"] < _this_month():
        last_month = today().replace(day=1) - timedelta(days=1)
        if (since := loans._next(cost["end"])) <= f"{last_month:%Y-%m}":
            pauses = [*pauses, {"from": since, "to": f"{last_month:%Y-%m}"}]
    if len(pauses) > MAX_HISTORY:
        raise ApiError(409, "too_many_items")
    return _set_end(req, cost, None, pauses)


@route("DELETE", "/api/recurring/:id")
def delete_recurring(req: Request) -> None:
    db.delete(_pk(req), _recurring_sk(req))


def _set_end(req: Request, cost: Item, end: str | None, pauses: list[Item]) -> dict[str, Any]:
    expect = {"end": cost["end"], "pauses": cost["pauses"]}
    changed = db.update(_pk(req), _recurring_sk(req), {"end": end, "pauses": pauses}, expect=expect)
    if not changed:
        raise ApiError(409, "conflict")
    return _with_every(_public(changed))


def _with_every(cost: Item) -> dict[str, Any]:
    """With the interval in force now (or at the start, when that is still to come)."""
    return cost | {"every": price_at(cost, max(_this_month(), cost["start"][:7]))["every"]}


def _recurring_sk(req: Request) -> str:
    return f"REC#{req.params['id']}"


# Loans


@route("POST", "/api/loans")
def add_loan(req: Request) -> dict[str, Any]:
    loan = {"id": _new_id(req.json)} | _loan_input(req)
    answer = _with_summary(loan, _this_month())
    _make_room(req, "LOAN#", MAX_LOANS)
    db.put({"pk": _pk(req), "sk": f"LOAN#{loan['id']}"} | loan)
    return answer


@route("POST", "/api/loans/preview")
def preview_loan(req: Request) -> dict[str, Any]:
    return loans.summary(_loan_input(req), _this_month())


@route("PUT", "/api/loans/:id")
def change_loan(req: Request) -> dict[str, Any]:
    loan = _loan_input(req)
    summary = loans.summary(loan, _this_month())
    return _public(_found(db.update(_pk(req), _loan_sk(req), loan))) | {"summary": summary}


@route("GET", "/api/loans/:id/schedule")
def loan_schedule(req: Request) -> dict[str, Any]:
    return {"rows": loans.schedule(_public(_found(db.get(_pk(req), _loan_sk(req)))))}


@route("DELETE", "/api/loans/:id")
def delete_loan(req: Request) -> None:
    db.delete(_pk(req), _loan_sk(req))


def _loan_input(req: Request) -> Item:
    return loans.normalize(req.json) | {"name": _name(req.json), "service": _service(req.json)}


def _with_summary(loan: Item, month: str) -> dict[str, Any]:
    return loan | {"summary": loans.summary(loan, month)}


def _loan_sk(req: Request) -> str:
    return f"LOAN#{req.params['id']}"


# Purchases: the date is part of the key, so an id is looked up among the person's own purchases.


@route("POST", "/api/purchases")
def add_purchase(req: Request) -> dict[str, Any]:
    new_id = _new_id(req.json)
    return _put_purchase(req, new_id, _find_purchase(req, new_id))


@route("PUT", "/api/purchases/:id")
def change_purchase(req: Request) -> dict[str, Any]:
    old = _found(_find_purchase(req, req.params["id"]))
    return _put_purchase(req, old["id"], old)


@route("DELETE", "/api/purchases/:id")
def delete_purchase(req: Request) -> None:
    if old := _find_purchase(req, req.params["id"]):
        db.delete(old["pk"], old["sk"])


def _put_purchase(req: Request, purchase_id: str, old: Item | None) -> dict[str, Any]:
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
        _make_room(req, f"BUY#{year}-", MAX_PURCHASES)
    db.put({"pk": _pk(req), "sk": f"BUY#{purchase['date']}#{purchase_id}"} | purchase)
    if old and old["date"] != purchase["date"]:
        db.delete(old["pk"], old["sk"])
    return purchase


def _find_purchase(req: Request, purchase_id: str) -> Item | None:
    return next((i for i in db.query(_pk(req), "BUY#") if i["id"] == purchase_id), None)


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
        if saved:
            return limits
    raise ApiError(409, "conflict")


# Keys and items


def _pk(req: Request) -> str:
    return f"U#{req.user['id']}"


def _make_room(req: Request, prefix: str, most: int) -> None:
    """Before something new is saved: neither too much at once nor too much in all."""
    _limit(f"add#{req.user['id']}", 300, 3600)
    if len(db.query(_pk(req), prefix)) >= most:
        raise ApiError(409, "too_many_items")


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
    return {key: value for key, value in item.items() if key not in ("pk", "sk")}


def _this_month() -> str:
    return f"{today():%Y-%m}"


# Validation: every value is checked for type and range, or the call fails with bad_<field>.


def _name(data: dict[str, Any]) -> str:
    value = data.get("name")
    if isinstance(value, str):
        value = " ".join(value.split())
        # No control characters or broken surrogates (which cannot be stored).
        if 0 < len(value) <= MAX_NAME and not any(unicodedata.category(c) in ("Cc", "Cs") for c in value):
            return value
    raise ApiError(400, "bad_name")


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
