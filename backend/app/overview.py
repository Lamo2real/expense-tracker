"""The year at a glance: what each month costs, by category. Pure; money in öre, months as "YYYY-MM"."""

from collections import Counter
from collections.abc import Iterable
from typing import Any

from app import loans as loan_maths

Item = dict[str, Any]


def overview(
    year: int, current_month: str, recurring: Iterable[Item], loans: Iterable[Item], purchases: Iterable[Item]
) -> dict[str, Any]:
    """Twelve months. `fixed` is recurring costs and loans, future months included; `total` adds purchases."""
    months = [f"{year:04}-{month:02}" for month in range(1, 13)]
    fixed = {month: Counter() for month in months}
    bought = {month: Counter() for month in months}

    for cost in recurring:
        for month in months:
            fixed[month][cost["category"]] += due(cost, month)
    for loan in loans:
        for row in loan_maths.schedule(loan):
            if row["month"] in fixed:
                fixed[row["month"]]["loans"] += row["payment"]
    for purchase in purchases:
        if (month := purchase["date"][:7]) in bought:
            bought[month][purchase["category"]] += purchase["amount"]

    return {
        "year": year,
        "current_month": current_month,
        "months": [
            {
                "month": month,
                "total": fixed[month].total() + bought[month].total(),
                "fixed": fixed[month].total(),
                "by_category": dict(fixed[month] + bought[month]),  # adding counters drops the zeros
            }
            for month in months
        ],
    }


def due(cost: Item, month: str) -> int:
    """What a recurring cost takes in this month: 0 when no payment falls in it."""
    if month < cost["start"][:7] or (cost["end"] and month > cost["end"]):
        return 0
    if any(pause["from"] <= month <= pause["to"] for pause in cost["pauses"]):
        return 0
    price = price_at(cost, month)
    # Payments are counted from the month in which this interval began. A new price alone keeps the rhythm.
    since = price["from"]
    for earlier in reversed(cost["prices"]):
        if earlier["from"] < since:
            if earlier["every"] != price["every"]:
                break
            since = earlier["from"]
    return 0 if (_number(month) - _number(since)) % price["every"] else price["amount"]


def price_at(cost: Item, month: str) -> Item:
    """The price and interval in force in a month, which is not before the start."""
    return [price for price in cost["prices"] if price["from"] <= month][-1]


def _number(date: str) -> int:
    """Months since year 0."""
    return int(date[:4]) * 12 + int(date[5:7])
