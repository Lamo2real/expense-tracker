"""The owner's statistics: how many people, never who, and nothing about anyone's money.

Reads the user list and STATS only. What people do is shown for finished months, as a range, and only when
at least MIN_PEOPLE could be in it.
"""

from datetime import date
from typing import Any

from app import counts
from app.auth import _limit
from app.http import ApiError, Request, route
from app.store import Item, db

MIN_PEOPLE = 20
WIDTH = 5
MAX_MONTHS = 24
SYSTEMS = ("mac", "windows", "linux")


def band(count: int, of: int) -> dict[str, int] | None:
    """The part of 0..of that count falls in. Every part holds at least five values, so any four people
    could all be in the figure, or all be outside it."""
    if of < MIN_PEOPLE:
        return None
    parts = (of + 1) // WIDTH
    part = min(min(count, of) // WIDTH, parts - 1)
    return {"low": WIDTH * part, "high": of if part == parts - 1 else WIDTH * part + WIDTH - 1, "of": of}


@route("GET", "/api/owner/stats", auth="owner")
def owner_stats(req: Request) -> dict[str, Any]:
    _limit(f"owner-stats#{req.user['id']}", 30, 60)

    counts.begin()
    now = counts.today()
    users = [user for user in db.query_users() if user["role"] == "user"]
    saved = _saved()
    since = date.fromisoformat(saved["START"]["date"]) if "START" in saved else now
    months = _months(since, now)
    finished = months[:-1]
    shown = months[-MAX_MONTHS:]
    whole = [day for day in shown[:-1] if day >= since]
    saved = _freeze(whole, users, saved)

    def returning(day: date) -> dict[str, int] | str:
        if day < since:
            return "partial"  # counting began halfway, so this month never gets a figure
        if day == months[-1]:
            return "later"
        return saved[f"SHOWN#{counts.month_of(day)}"]["band"] or "few"

    def status(name: str) -> int:
        return sum(user["status"] == name for user in users)

    return {
        "since": since.isoformat(),
        "people": status("active"),
        "waiting": status("invited"),
        "paused": status("disabled"),
        "months": [
            {
                "month": counts.month_of(day),
                "joined": _number(saved, day, "joined"),
                "closed": _number(saved, day, "closed"),
                "returning": returning(day),
            }
            for day in shown
        ],
        "started": _started(saved, finished, now),
        "downloads": {
            system: _tens(sum(_number(saved, day, system) for day in finished)) for system in SYSTEMS
        },
        "health": {kind: _level(_number(saved, now, kind)) for kind in ("errors", "mail")},
    }


@route("POST", "/api/downloads")
def count_download(req: Request) -> None:
    """Once per person and system in 30 days. The system is not saved for the person."""
    system = req.json.get("system")
    if system not in SYSTEMS:
        raise ApiError(400, "bad_system")
    if not counts.is_counted(req.user):
        return
    try:
        _limit(f"download#{req.user['id']}#{system}", 1, 30 * 86400)
    except ApiError:
        return  # counted already
    counts.download(system)


def _saved() -> dict[str, Item]:
    return {item["sk"]: item for item in db.query("STATS")}


def _months(since: date, now: date) -> list[date]:
    """The first day of every month from the one counting began in to this one."""
    months = [since.replace(day=1)]
    while (day := counts.next_month(months[-1])) <= now:
        months.append(day)
    return months


def _number(saved: dict[str, Item], day: date, field: str) -> int:
    return saved.get(f"MONTH#{counts.month_of(day)}", {}).get(field, 0)


def _freeze(months: list[date], users: list[Item], saved: dict[str, Item]) -> dict[str, Item]:
    """Decide the range of a finished month once. If it changed when somebody is paused or deleted, the
    difference would tell whether that person had been here."""
    missing = [day for day in months if f"SHOWN#{counts.month_of(day)}" not in saved]
    if not missing:
        return saved
    for day in missing:
        result = band(_number(saved, day, "returning"), sum(_could_return(user, day) for user in users))
        shown = {"pk": "STATS", "sk": f"SHOWN#{counts.month_of(day)}", "band": result}
        db.put(shown, if_absent=True)
    return _saved()  # another first view at the same moment can have won


def _could_return(user: Item, first_day: date) -> bool:
    """Joined before the month, and not paused or resumed since it began."""
    paused = user.get("paused_month")
    return (
        user["status"] == "active"
        and user.get("joined") is not False
        and (user.get("joined_on") or "") < first_day.isoformat()
        and (not paused or paused < counts.month_of(first_day))
    )


def _started(saved: dict[str, Item], finished: list[date], now: date) -> dict[str, Any] | None:
    """The newest full group of at least MIN_PEOPLE who joined. Groups never overlap, and a month waits until
    everyone who joined in it has had their first week."""
    newest, start, joined, started = None, None, 0, 0
    for day in finished:
        if now < counts.next_month(day).replace(day=8):
            break
        start = start or day
        joined += _number(saved, day, "joined")
        started += _number(saved, day, "started")
        if full := band(started, joined):
            newest = full | {"from": counts.month_of(start), "to": counts.month_of(day)}
            start, joined, started = None, 0, 0
    return newest


def _tens(count: int) -> int | None:
    return count // 10 * 10 or None


def _level(count: int) -> str:
    if count == 0:
        return "none"
    return "some" if count < 20 else "many"
