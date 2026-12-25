"""Counts how many people use Kolla, never who.

A month's numbers are about nobody. That a person is counted already is a marker of theirs that expires.
Counting must never get in the way of what someone is doing: nothing here raises, a missed count is accepted.
"""

import time
from collections.abc import Callable
from datetime import date, datetime, timedelta
from functools import wraps
from zoneinfo import ZoneInfo

from app.store import Item, db

STOCKHOLM = ZoneInfo("Europe/Stockholm")
START_DAYS = 7  # a first cost within this many days counts as getting started


def today() -> date:
    return datetime.now(STOCKHOLM).date()


def month_of(day: date) -> str:
    return f"{day:%Y-%m}"


def next_month(day: date) -> date:
    """The first day of the month after."""
    return (day.replace(day=1) + timedelta(days=32)).replace(day=1)


def is_counted(user: Item) -> bool:
    """Not the owner, and not someone who turned it off in Profile."""
    return user["role"] != "owner" and user.get("counted") is not False


def _never_raises[**P](count: Callable[P, None]) -> Callable[P, None]:
    @wraps(count)
    def run(*args: P.args, **kwargs: P.kwargs) -> None:
        try:
            count(*args, **kwargs)
        except Exception as error:  # the type only: a message can hold a key, and so a person
            print(f"count failed: {type(error).__name__}")

    return run


@_never_raises
def begin() -> None:
    """Remember the day counting began."""
    db.put({"pk": "STATS", "sk": "START", "date": today().isoformat()}, if_absent=True)


@_never_raises
def joined(user: Item) -> None:
    if user["role"] != "owner":
        _add(user["joined_on"][:7], "joined")


@_never_raises
def seen(user: Item, day: date) -> None:
    """Once per person and month. Someone who joined this month is in `joined` already."""
    if not is_counted(user):
        return
    pk, sk = f"U#{user['id']}", f"SEEN#{month_of(day)}"
    if db.get(pk, sk):
        return
    month_ends = datetime.combine(next_month(day), datetime.min.time(), STOCKHOLM)
    marker = {"pk": pk, "sk": sk, "ttl": int(month_ends.timestamp()) + 2 * 86400}
    if db.put(marker, if_absent=True) and (user.get("joined_on") or "")[:7] != month_of(day):
        _add(month_of(day), "returning")


@_never_raises
def started(user: Item, day: date) -> None:
    """The first thing someone saves in their first week, counted in the month they joined."""
    joined_on = user.get("joined_on")
    if not is_counted(user) or not joined_on or (day - date.fromisoformat(joined_on)).days >= START_DAYS:
        return
    marker = {"pk": f"U#{user['id']}", "sk": "STARTED", "ttl": int(time.time()) + 8 * 86400}
    if db.put(marker, if_absent=True):
        _add(joined_on[:7], "started")


@_never_raises
def closed() -> None:
    _add(month_of(today()), "closed")


@_never_raises
def download(system: str) -> None:
    _add(month_of(today()), system)


@_never_raises
def problem(kind: str) -> None:
    """Not a count of people, so it does not begin the counting."""
    db.add("STATS", f"MONTH#{month_of(today())}", kind)


def _add(month: str, field: str) -> None:
    begin()
    db.add("STATS", f"MONTH#{month}", field)
