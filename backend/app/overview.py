"""The year at a glance: what each month costs, by category. Pure; money in öre, months as "YYYY-MM"."""

from collections import Counter
from collections.abc import Iterable
from typing import Any

from app import loans as loan_maths

Item = dict[str, Any]


def overview(
    year: int, current_month: str, recurring: Iterable[Item], loans: Iterable[Item], purchases: Iterable[Item]
) -> dict[str, Any]:
    """Twelve months. `fixed` is recurring costs and loans, future months included; `total` adds purchases.
    `extra` is the part of `fixed` that is extra loan repayments, and is left out when there are none."""
    months = [f"{year:04}-{month:02}" for month in range(1, 13)]
    fixed = {month: Counter() for month in months}
    bought = {month: Counter() for month in months}
    extra = Counter()

    for cost in recurring:
        for month in months:
            fixed[month][cost["category"]] += due(cost, month)
    for loan in loans:
        planned = {repayment["month"]: repayment["amount"] for repayment in loan.get("extras", [])}
        for row in loan_maths.schedule(loan):
            if (month := row["month"]) in fixed:
                fixed[month]["loans"] += row["payment"]
                if month in planned:
                    extra[month] += min(planned[month], row["principal"])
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
            | ({"extra": extra[month]} if extra[month] else {})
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
    now, begin, every = _number(month), _number(since), price["every"]
    # After a pause that missed a payment, the count starts again. Otherwise the period is already paid.
    for pause in cost["pauses"]:
        first, last = _number(pause["from"]), _number(pause["to"])
        if begin <= last < now and (last - begin) // every > (first - 1 - begin) // every:
            begin = last + 1
    return 0 if (now - begin) % every else price["amount"]


def price_at(cost: Item, month: str) -> Item:
    """The price and interval in force in a month, which is not before the start."""
    return [price for price in cost["prices"] if price["from"] <= month][-1]


def _number(date: str) -> int:
    """Months since year 0."""
    return int(date[:4]) * 12 + int(date[5:7])
