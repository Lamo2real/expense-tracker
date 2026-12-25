"""Expected numbers are worked out by hand (or with the textbook annuity formula), in öre."""

import pytest

from app.http import ApiError
from app.loans import normalize, schedule, summary


def loan(**changes):
    return normalize(
        {
            "name": "Home",
            "principal": 1_200_000,
            "start": "2026-01-31",
            "method": "straight",
            "months": 12,
            "payment": None,
            "rates": [{"from": "2026-01", "bp": 250}],
            "extras": [],
        }
        | changes
    )


def check(rows, principal):
    """True for every loan: the parts add up and it ends at exactly 0."""
    left = principal
    for row in rows:
        left -= row["principal"]
        assert row["balance"] == left
        assert row["payment"] == row["interest"] + row["principal"]
    assert left == 0


def test_straight_interest_falls_with_the_balance():
    # 12 000 kr at 2.5 %: 12 000 * 0.025 / 12 = 25 kr, then 11 000 kr gives 22.92 kr.
    rows = schedule(loan())
    check(rows, 1_200_000)
    assert rows[0] == {
        "month": "2026-01", "payment": 102_500, "interest": 2_500, "principal": 100_000, "balance": 1_100_000,
    }  # fmt: skip
    assert rows[1]["interest"] == 2_292
    assert rows[-1]["interest"] == 208
    assert len(rows) == 12
    # 25 * (12 + 11 + ... + 1) / 12 = 162.50 kr, within the monthly rounding
    assert abs(sum(r["interest"] for r in rows) - 16_250) <= 6


def test_annuity_is_the_same_every_month():
    # 2 000 000 kr, 2.5 %, 30 years: 7 902.42 kr a month (7 902.418), first interest 4 166.67 kr.
    rows = schedule(loan(principal=200_000_000, method="annuity", months=360))
    check(rows, 200_000_000)
    assert len(rows) == 360
    assert rows[0]["interest"] == 416_667
    assert {r["payment"] for r in rows[:-1]} == {790_242}
    assert 0 < rows[-1]["payment"] <= 790_242


def test_annuity_is_recomputed_when_the_rate_changes():
    rates = [{"from": "2026-07", "bp": 0}, {"from": "2026-01", "bp": 1200}]
    rows = schedule(loan(method="annuity", rates=rates))
    check(rows, 1_200_000)
    assert len(rows) == 12
    # 1 % a month over 12 months: 1 066.19 kr. Then no interest, so the rest is split over the 6 months left.
    assert rows[5]["payment"] == 106_619
    assert rows[6]["payment"] == -(-rows[5]["balance"] // 6)
    assert rows[6]["interest"] == 0


def test_extra_repayment_still_shortens_an_annuity_after_a_rate_change():
    home = {"principal": 100_000_000, "method": "annuity", "months": 360}
    extras = [{"month": "2026-06", "amount": 30_000_000}]
    rates = [{"from": "2026-01", "bp": 350}]
    before = schedule(loan(**home, rates=rates, extras=extras))
    after = schedule(loan(**home, rates=[*rates, {"from": "2027-01", "bp": 351}], extras=extras))
    check(after, 100_000_000)
    assert before[-1]["month"] == after[-1]["month"] == "2043-07"
    assert before[12]["payment"] == 449_045
    assert abs(after[12]["payment"] - 449_045) < 1_000  # the last, smaller payment is spread out


def test_fixed_payment_ends_with_a_smaller_one():
    # 1 000 kr at 12 %, 400 kr a month: 10.00, 6.10 and 2.16 kr interest.
    rows = schedule(
        loan(principal=100_000, method="fixed", payment=40_000, rates=[{"from": "2026-01", "bp": 1200}])
    )
    check(rows, 100_000)
    assert [r["interest"] for r in rows] == [1_000, 610, 216]
    assert [r["payment"] for r in rows] == [40_000, 40_000, 21_826]


def test_extra_repayment_shortens_the_loan():
    rows = schedule(
        loan(extras=[{"month": "2026-02", "amount": 300_000}, {"month": "2026-02", "amount": 200_000}])
    )
    check(rows, 1_200_000)
    assert rows[1]["principal"] == 600_000
    assert rows[2]["interest"] == 1_042  # 5 000 kr left: 10.42 kr
    assert len(rows) == 7


@pytest.mark.parametrize("method", ["straight", "annuity"])
def test_zero_interest_and_uneven_split(method):
    rows = schedule(loan(principal=100_000, method=method, months=3, rates=[{"from": "2026-01", "bp": 0}]))
    check(rows, 100_000)
    assert len(rows) == 3
    assert max(r["payment"] for r in rows) - min(r["payment"] for r in rows) <= 2


@pytest.mark.parametrize("method", ["straight", "annuity"])
def test_a_hundred_years_has_no_large_last_payment(method):
    rows = schedule(
        loan(principal=200_000_000, method=method, months=1200, rates=[{"from": "2026-01", "bp": 1000}])
    )
    check(rows, 200_000_000)
    assert len(rows) <= 1200
    assert rows[-1]["payment"] <= rows[0]["payment"]


@pytest.mark.parametrize(
    "changes",
    [
        {"payment": 0},
        {"payment": 2_500},  # exactly the first month's interest
        {"payment": 1, "rates": [{"from": "2026-01", "bp": 0}]},  # more than 100 years
        {"payment": 5_000, "rates": [{"from": "2026-01", "bp": 250}, {"from": "2026-06", "bp": 900}]},
    ],
)
def test_payment_too_low(changes):
    with pytest.raises(ApiError) as error:
        loan(**{"method": "fixed"} | changes)
    assert (error.value.status, error.value.code) == (400, "payment_too_low")


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"name": " "}, "bad_name"),
        ({"principal": 0}, "bad_principal"),
        ({"principal": True}, "bad_principal"),
        ({"principal": 10.5}, "bad_principal"),
        ({"start": "2026-02-30"}, "bad_start"),
        ({"start": None}, "bad_start"),
        ({"start": {}}, "bad_start"),
        ({"start": "2026-01-31x"}, "bad_start"),
        ({"method": []}, "bad_method"),
        ({"months": 1201}, "bad_months"),
        ({"rates": []}, "bad_rate"),
        ({"rates": [{"from": "2026-13", "bp": 250}]}, "bad_rate"),
        ({"extras": [{"month": "2025-12", "amount": 1}]}, "bad_extra"),
        ({"extras": [{"month": "2\u066026-05", "amount": 1}]}, "bad_extra"),
    ],
)
def test_bad_input(changes, code):
    with pytest.raises(ApiError) as error:
        loan(**changes)
    assert error.value.code == code


def test_first_rate_covers_the_start_and_unknown_fields_are_dropped():
    clean = loan(rates=[{"from": "2026-05", "bp": 250}], id="x", pk="U#other")
    assert clean["rates"] == [{"from": "2026-01", "bp": 250}]
    assert not {"id", "pk"} & clean.keys()


def test_summary():
    home = loan(start="2026-07-31")
    rows = schedule(home)
    now = summary(home, "2026-10-01")
    assert (now["balance"], now["paid_off"]) == (900_000, 300_000)
    assert (now["this_month"], now["next_month"]) == (rows[3], rows[4])
    assert summary(home, "2026-06-30")["next_month"] == rows[0]
    assert summary(home, "2027-06-01")["next_month"] is None  # the last payment is this month
    assert now["payoff_month"] == "2027-06"
    assert now["this_year_interest"] == sum(r["interest"] for r in rows[:6])
    assert now["next_year_interest"] == sum(r["interest"] for r in rows[6:])
    assert now["total_interest"] == now["this_year_interest"] + now["next_year_interest"]
    assert summary(home, "2026-01-15")["balance"] == 1_200_000
    done = summary(home, "2028-01-01")
    assert (done["balance"], done["this_month"], done["next_year_interest"]) == (0, None, 0)


def test_a_payment_counts_from_the_day_after_its_pay_day():
    home = loan(start="2026-01-31")
    left = {
        day: summary(home, day)["balance"] for day in ("2026-01-31", "2026-02-01", "2026-02-28", "2026-03-01")
    }
    assert list(left.values()) == [1_200_000, 1_100_000, 1_100_000, 1_000_000]
    assert summary(home, "2026-12-31")["balance"] == 100_000  # the last payment is still to come
    assert summary(home, "2027-01-01")["balance"] == 0
