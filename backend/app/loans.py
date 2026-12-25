"""Loan maths. Pure: no storage, no clock. Money is integer öre, rates are basis points (2.5 % = 250).

Interest is charged monthly on what is left (balance * yearly rate / 12), so it falls as the loan is paid.
Extra repayments go straight to the balance and make the loan end sooner; the normal payment stays the same.
A new rate changes an annuity's payment, never the month in which the loan ends.
"""

import re
from calendar import monthrange
from contextlib import suppress
from datetime import date
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal
from typing import Any

from app.http import ApiError

MAX_MONTHS = 1200  # 100 years
MAX_AMOUNT = 10**12
MAX_BP = 10_000
MAX_ENTRIES = 200
METHODS = ("straight", "annuity", "fixed")
MONTH = re.compile(r"[12][0-9]{3}-(0[1-9]|1[0-2])")

Loan = dict[str, Any]
Row = dict[str, Any]


def normalize(data: dict[str, Any]) -> Loan:
    """A checked LoanInput with only its own fields. Raises ApiError, also when it can never be paid off."""
    name = data.get("name")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
        raise ApiError(400, "bad_name")
    method = data.get("method")
    if method not in METHODS:
        raise ApiError(400, "bad_method")
    start = _start(data.get("start"))
    fixed = method == "fixed"
    loan = {
        "name": name.strip(),
        "principal": _whole(data.get("principal"), 1, MAX_AMOUNT, "bad_principal"),
        "start": start,
        "method": method,
        "months": None if fixed else _whole(data.get("months"), 1, MAX_MONTHS, "bad_months"),
        "payment": _whole(data.get("payment"), 0, MAX_AMOUNT, "bad_payment") if fixed else None,
        "rates": _rates(data.get("rates"), start[:7]),
        "extras": _extras(data.get("extras", []), start[:7]),
    }
    schedule(loan)
    return loan


def schedule(loan: Loan) -> list[Row]:
    """Every payment from the first to the one that brings the balance to exactly 0."""
    method, months = loan["method"], loan["months"]
    rates = {r["from"]: r["bp"] for r in loan["rates"]}
    extras = {e["month"]: e["amount"] for e in loan["extras"]}
    month = loan["start"][:7]
    balance = loan["principal"]
    # The rate in force at the first payment; the earliest one if all of them start later.
    bp = next((r["bp"] for r in reversed(loan["rates"]) if r["from"] <= month), loan["rates"][0]["bp"])
    payment = loan["payment"] if method == "fixed" else 0
    rows: list[Row] = []

    while balance > 0:
        paid = len(rows)
        if paid == MAX_MONTHS:
            raise ApiError(400, "payment_too_low")
        new_bp = rates.get(month, bp)
        if method == "annuity" and paid == 0:
            payment = _annuity(balance, new_bp, months)
        elif method == "annuity" and new_bp != bp:
            payment = _annuity(balance, new_bp, _months_left(balance, bp, payment, months - paid))
        bp = new_bp

        interest = int((Decimal(balance * bp) / 120_000).to_integral_value(ROUND_HALF_UP))
        if method == "fixed" and payment <= interest:
            raise ApiError(400, "payment_too_low")
        if paid + 1 == months:
            principal = balance  # the last payment also takes the rounding
        elif method == "straight":
            principal = loan["principal"] // months
        else:
            principal = max(payment - interest, 0)
        principal = min(principal + extras.get(month, 0), balance)
        balance -= principal
        rows.append(
            {
                "month": month,
                "payment": interest + principal,
                "interest": interest,
                "principal": principal,
                "balance": balance,
            }
        )
        month = _next(month)
    return rows


def summary(loan: Loan, today: str) -> dict[str, Any]:
    """LoanSummary on the given day. A payment counts as made from the day after its pay day, because
    until then the app lists it as still to pay."""
    rows = schedule(loan)
    this_month = today[:7]
    by_month = {row["month"]: row for row in rows}
    left = [row["balance"] for row in rows if _pay_day(loan, row["month"]) < today]
    balance = left[-1] if left else loan["principal"]
    year = int(this_month[:4])

    def interest_in(wanted: int) -> int:
        return sum(row["interest"] for row in rows if row["month"][:4] == str(wanted))

    return {
        "balance": balance,
        "paid_off": loan["principal"] - balance,
        "this_month": by_month.get(this_month),
        "next_month": by_month.get(_next(this_month)),
        "total_interest": sum(row["interest"] for row in rows),
        "payoff_month": rows[-1]["month"],
        "this_year_interest": interest_in(year),
        "next_year_interest": interest_in(year + 1),
    }


def _pay_day(loan: Loan, month: str) -> str:
    """The day of the first payment, or the last day of a shorter month."""
    last = monthrange(int(month[:4]), int(month[5:]))[1]
    return f"{month}-{min(int(loan['start'][8:]), last):02}"


def _annuity(balance: int, bp: int, months: int) -> int:
    """The same total every month. Rounded up, so the last payment is a little smaller, never larger."""
    if bp == 0:
        return -(-balance // months)
    rate = Decimal(bp) / 120_000
    return int((balance * rate / (1 - (1 + rate) ** -months)).to_integral_value(ROUND_CEILING))


def _months_left(balance: int, bp: int, payment: int, most: int) -> int:
    """How many more payments an annuity needs at its present rate. Extra repayments make it fewer."""
    if bp == 0:
        return min(-(-balance // payment), most)
    rate = Decimal(bp) / 120_000
    share = 1 - balance * rate / payment
    if share <= 0:  # so long a loan that the payment is all interest, but for the rounding
        return most
    left = -share.ln() / (1 + rate).ln()
    return min(int(left.to_integral_value(ROUND_CEILING)), most)


def _next(month: str) -> str:
    year, number = int(month[:4]), int(month[5:])
    return f"{year + 1}-01" if number == 12 else f"{year}-{number + 1:02}"


def _whole(value: Any, low: int, high: int, code: str) -> int:
    if type(value) is not int or not low <= value <= high:
        raise ApiError(400, code)
    return value


def _month(value: Any, code: str) -> str:
    if not isinstance(value, str) or not MONTH.fullmatch(value):
        raise ApiError(400, code)
    return value


def _start(value: Any) -> str:
    if isinstance(value, str) and MONTH.fullmatch(value[:7]):
        with suppress(ValueError):
            if date.fromisoformat(value).isoformat() == value:
                return value
    raise ApiError(400, "bad_start")


def _entries(value: Any, code: str) -> list[dict[str, Any]]:
    if not isinstance(value, list) or len(value) > MAX_ENTRIES or not all(isinstance(e, dict) for e in value):
        raise ApiError(400, code)
    return value


def _rates(value: Any, first: str) -> list[dict[str, Any]]:
    """Sorted, one per month (the last given wins), and the first one covers the first payment."""
    by_month = {
        _month(e.get("from"), "bad_rate"): _whole(e.get("bp"), 0, MAX_BP, "bad_rate")
        for e in _entries(value, "bad_rate")
    }
    if not by_month:
        raise ApiError(400, "bad_rate")
    rates = [{"from": month, "bp": bp} for month, bp in sorted(by_month.items())]
    rates[0]["from"] = min(rates[0]["from"], first)
    return rates


def _extras(value: Any, first: str) -> list[dict[str, Any]]:
    """Sorted, one per month (several in a month are added up)."""
    by_month: dict[str, int] = {}
    for entry in _entries(value, "bad_extra"):
        month = _month(entry.get("month"), "bad_extra")
        if month < first:
            raise ApiError(400, "bad_extra")
        by_month[month] = by_month.get(month, 0) + _whole(entry.get("amount"), 1, MAX_AMOUNT, "bad_extra")
    return [{"month": month, "amount": amount} for month, amount in sorted(by_month.items())]
