from app.overview import due, overview

RENT = {"category": "home", "start": "2025-11-28", "end": None, "pauses": []}
RENT["prices"] = [
    {"from": "2025-11", "amount": 1000, "every": 1},
    {"from": "2026-03", "amount": 1200, "every": 1},
]


def paid_in(year, cost):
    return [month for n in range(1, 13) if due(cost, month := f"{year}-{n:02}")]


def test_price_change_keeps_history():
    assert [due(RENT, m) for m in ("2025-10", "2025-11", "2026-02", "2026-03", "2027-01")] == [
        0,
        1000,
        1000,
        1200,
        1200,
    ]


def test_counts_only_months_with_a_payment_until_the_last_active_month():
    # The price change in March does not move the rhythm.
    prices = [price | {"every": 3} for price in RENT["prices"]]
    assert paid_in(2026, RENT | {"prices": prices, "end": "2026-05"}) == ["2026-02", "2026-05"]


def test_a_new_interval_counts_from_its_own_month():
    prices = [*RENT["prices"], {"from": "2026-12", "amount": 9000, "every": 12}]
    cost = RENT | {"prices": prices}
    assert len(paid_in(2026, cost)) == 12
    assert due(cost, "2026-12") == 9000
    assert paid_in(2027, cost) == ["2027-12"]


def test_nothing_is_paid_in_a_pause():
    cost = RENT | {"pauses": [{"from": "2026-04", "to": "2026-11"}]}
    assert paid_in(2026, cost) == ["2026-01", "2026-02", "2026-03", "2026-12"]


def test_extra_repayments_are_told_apart():
    loan = {"principal": 1000, "start": "2026-01-01", "method": "straight", "months": 10, "payment": None}
    loan |= {"rates": [{"from": "2026-01", "bp": 0}], "extras": [{"month": "2026-02", "amount": 300}]}
    loan["extras"].append({"month": "2026-03", "amount": 5000})  # more than what is left
    months = overview(2026, "2026-06", [], [loan], [])["months"][:4]
    assert [(m["fixed"], m.get("extra")) for m in months] == [
        (100, None),
        (400, 300),
        (500, 500),
        (0, None),
    ]


def test_adds_up_recurring_loans_and_purchases(monkeypatch):
    rows = [{"month": "2025-12", "payment": 999}, {"month": "2026-01", "payment": 500}]
    monkeypatch.setattr("app.loans.schedule", lambda loan: rows)
    purchases = [
        {"category": "home", "date": "2026-01-31", "amount": 70},
        {"category": "food", "date": "2025-01-31", "amount": 5},
    ]
    result = overview(2026, "2026-06", [RENT], [{}], purchases)

    assert [m["month"] for m in result["months"]] == [f"2026-{n:02}" for n in range(1, 13)]
    assert result["months"][0] == {
        "month": "2026-01",
        "total": 1570,
        "fixed": 1500,
        "by_category": {"home": 1070, "loans": 500},
    }
    assert result["months"][11]["fixed"] == 1200  # planned
