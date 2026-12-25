from datetime import UTC, date, datetime

import pytest

from app import auth, counts, expenses

RENT = {
    "name": "Hyra",
    "category": "home",
    "service": None,
    "every": 1,
    "start": "2026-01-28",
    "amount": 900_000,
}
SHOES = {
    "name": "Skor",
    "category": "family",
    "service": "app:123456789",
    "date": "2026-05-02",
    "amount": 79_900,
}
LOAN = {
    "name": "Bolån",
    "service": "sbab",
    "principal": 120_000_000,
    "start": "2026-01-31",
    "method": "straight",
    "months": 120,
    "payment": None,
    "rates": [{"from": "2026-01", "bp": 300}],
    "extras": [],
}


@pytest.fixture(autouse=True)
def fixed_today(monkeypatch):
    monkeypatch.setattr(expenses, "today", lambda: date(2026, 6, 15))


@pytest.fixture
def sign_in(store, new_client):
    def sign_in(user_id: str):
        profile = {"id": user_id, "email": f"{user_id}@example.com", "name": user_id, "role": "user"}
        store.put({"pk": f"U#{user_id}", "sk": "PROFILE", "lang": "sv", "status": "active"} | profile)
        browser = new_client()
        browser.sign_in_as(user_id)
        return browser

    return sign_in


@pytest.fixture
def anna(sign_in):
    return sign_in("anna")


def test_other_tenants_can_never_read_change_or_delete(anna, sign_in, store):
    rent = anna.post("/api/recurring", RENT).json["id"]
    loan = anna.post("/api/loans", LOAN).json["id"]
    shoes = anna.post("/api/purchases", SHOES).json["id"]
    anna.put("/api/budgets", {"food": 500_000})
    before = store.query("U#anna")
    assert len(before) == 6  # the profile, the session and four things saved

    bo = sign_in("bo")
    as_anna = {"user_id": "anna", "id": "anna", "pk": "U#anna"}
    state = bo.get("/api/state?year=2026&user_id=anna&id=anna").json
    assert state["me"]["id"] == "bo"
    assert (state["recurring"], state["loans"], state["purchases"], state["budgets"]) == ([], [], [], {})
    assert sum(m["total"] for m in state["overview"]["months"]) == 0

    refused = [
        bo.put(f"/api/recurring/{rent}", {"name": "x"} | as_anna),
        bo.put(f"/api/recurring/{rent}", {"amount": 1, "from": "2026-02"}),
        bo.post(f"/api/recurring/{rent}/stop", {"month": "2026-02"}),
        bo.post(f"/api/recurring/{rent}/resume"),
        bo.put(f"/api/loans/{loan}", LOAN | as_anna),
        bo.get(f"/api/loans/{loan}/schedule"),
        bo.put(f"/api/purchases/{shoes}", SHOES | as_anna),
    ]
    assert [r.status for r in refused] == [404] * len(refused)
    for path in (f"recurring/{rent}", f"loans/{loan}", f"purchases/{shoes}"):
        bo.delete(f"/api/{path}")
    bo.put("/api/budgets", {"food": 1})
    bo.post("/api/purchases", SHOES | as_anna)

    assert store.query("U#anna") == before


def test_signed_out_gets_nothing(client):
    assert client.get("/api/state").status == 401
    assert client.post("/api/purchases", SHOES).status == 401


def test_recurring_price_change_stop_and_resume(anna):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    anna.put(path, {"amount": 950_000, "from": "2026-04"})
    anna.put(path, {"amount": 960_000, "from": "2026-04"})  # replaces
    changed = anna.put(path, {"amount": 910_000, "from": "2026-02", "name": " Ny  hyra "}).json
    assert changed["name"] == "Ny hyra"
    assert [(p["from"], p["amount"]) for p in changed["prices"]] == [
        ("2026-01", 900_000),
        ("2026-02", 910_000),
        ("2026-04", 960_000),
    ]
    assert anna.put(path, {"amount": 1, "from": "2025-12"}).json == {"error": "bad_from"}

    assert changed["every"] == 1

    assert anna.post(f"{path}/stop", {"month": "2026-06"}).json["end"] == "2026-06"
    assert anna.get("/api/state").json["overview"]["months"][6]["total"] == 0
    resumed = anna.post(f"{path}/resume").json
    assert (resumed["end"], resumed["pauses"]) == (None, [])
    assert anna.delete(path).status == 204
    assert anna.get("/api/state").json["recurring"] == []


def test_the_months_between_stop_and_resume_stay_unpaid(anna):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    anna.post(f"{path}/stop", {"month": "2026-03"})
    assert anna.post(f"{path}/resume").json["pauses"] == [{"from": "2026-04", "to": "2026-05"}]
    totals = [m["total"] for m in anna.get("/api/state").json["overview"]["months"]]
    assert totals == [900_000] * 3 + [0] * 2 + [900_000] * 7
    undone = anna.post(f"{path}/stop", {"month": "2026-03", "undo": True}).json
    assert (undone["end"], undone["pauses"]) == ("2026-03", [])


@pytest.mark.parametrize("wrong", ["2026-02", "2026-03", "2026-05"])
def test_a_wrong_last_month_does_not_make_unpaid_months_paid(anna, monkeypatch, wrong):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    anna.post(f"{path}/stop", {"month": "2026-03"})
    monkeypatch.setattr(expenses, "today", lambda: date(2027, 1, 10))
    pauses = anna.post(f"{path}/resume").json["pauses"]
    assert pauses == [{"from": "2026-04", "to": "2026-12"}]

    anna.post(f"{path}/stop", {"month": "2027-01"})
    anna.post(f"{path}/stop", {"month": wrong})
    assert anna.post(f"{path}/stop", {"month": "2027-01"}).json["pauses"] == pauses
    totals = [m["total"] for m in anna.get("/api/state?year=2026").json["overview"]["months"]]
    assert totals == [900_000] * 3 + [0] * 9


@pytest.mark.parametrize("wrong", ["2026-03", "2026-05"])
def test_undoing_a_resume_after_a_wrong_last_month_brings_the_old_pause_back(anna, monkeypatch, wrong):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    anna.post(f"{path}/stop", {"month": "2026-05"})
    monkeypatch.setattr(expenses, "today", lambda: date(2026, 9, 10))
    pauses = anna.post(f"{path}/resume").json["pauses"]
    assert pauses == [{"from": "2026-06", "to": "2026-08"}]
    monkeypatch.setattr(expenses, "today", lambda: date(2027, 1, 10))
    anna.post(f"{path}/stop", {"month": "2026-12"})
    before = anna.get("/api/state?year=2026").json

    anna.post(f"{path}/stop", {"month": wrong})
    anna.post(f"{path}/resume")
    resumed = anna.post(f"{path}/resume").json  # pressed again after a lost answer
    assert len(resumed["pauses"]) == 1 and "before_resume" not in resumed
    assert "before_resume" not in anna.get("/api/state").json["recurring"][0]
    assert anna.post(f"{path}/stop", {"month": wrong, "undo": True}).json["pauses"] == pauses
    anna.post(f"{path}/stop", {"month": "2026-12"})
    after = anna.get("/api/state?year=2026").json
    assert (after["recurring"], after["overview"]) == (before["recurring"], before["overview"])


def test_undoing_a_resume_from_before_the_old_pauses_were_kept(anna, store):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    anna.post(f"{path}/stop", {"month": "2026-03"})
    anna.post(f"{path}/resume")
    [item] = store.query("U#anna", "REC#")
    del item["before_resume"]
    store.put(item)
    undone = anna.post(f"{path}/stop", {"month": "2026-03", "undo": True}).json
    assert (undone["end"], undone["pauses"]) == ("2026-03", [])


def test_starting_again_after_an_earlier_last_month_makes_one_pause(anna, monkeypatch):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    anna.post(f"{path}/stop", {"month": "2026-03"})
    monkeypatch.setattr(expenses, "today", lambda: date(2027, 1, 10))
    anna.post(f"{path}/resume")
    anna.post(f"{path}/stop", {"month": "2026-02"})
    assert anna.post(f"{path}/resume").json["pauses"] == [{"from": "2026-03", "to": "2026-12"}]


def test_the_first_payment_can_move_but_not_past_what_came_later(anna):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    moved = anna.put(path, {"start": "2025-11-05"}).json
    assert (moved["start"], moved["prices"][0]["from"]) == ("2025-11-05", "2025-11")
    assert anna.get("/api/state?year=2025").json["overview"]["months"][10]["total"] == 900_000

    both = anna.put(path, {"start": "2026-02-28", "amount": 950_000, "from": "2026-04"}).json
    assert [(p["from"], p["amount"]) for p in both["prices"]] == [("2026-02", 900_000), ("2026-04", 950_000)]
    assert anna.put(path, {"start": "2026-03-31"}).status == 200
    assert anna.put(path, {"start": "2026-04-01"}).json == {"error": "bad_start"}
    assert anna.put(path, {"start": "2026-02-30"}).json == {"error": "bad_start"}

    assert anna.post(f"{path}/stop", {"month": "2026-02"}).json == {"error": "bad_month"}
    assert anna.post(f"{path}/stop", {"month": "2026-03"}).status == 200
    assert anna.put(path, {"start": "2026-04-01"}).json == {"error": "bad_start"}


def test_the_first_payment_stays_before_the_first_pause_and_the_end(anna):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    anna.post(f"{path}/stop", {"month": "2026-03"})
    assert anna.put(path, {"start": "2026-04-01"}).json == {"error": "bad_start"}
    anna.post(f"{path}/resume")
    assert anna.put(path, {"start": "2026-04-01"}).json == {"error": "bad_start"}
    assert anna.put(path, {"start": "2026-03-31"}).status == 200


def test_a_new_interval_keeps_history(anna):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    anna.put(path, {"amount": 950_000, "from": "2026-09"})
    same = anna.put(path, {"every": 1, "name": "Hyran"}).json
    assert len(same["prices"]) == 2
    changed = anna.put(path, {"every": 6}).json
    assert changed["every"] == 6
    assert [(p["from"], p["amount"], p["every"]) for p in changed["prices"]] == [
        ("2026-01", 900_000, 1),
        ("2026-06", 900_000, 6),
        ("2026-09", 950_000, 6),
    ]
    totals = [m["total"] for m in anna.get("/api/state").json["overview"]["months"]]
    assert totals == [900_000] * 6 + [0] * 5 + [950_000]


def test_one_account_cannot_save_or_ask_without_end(anna, monkeypatch):
    monkeypatch.setattr(expenses, "MAX_LOANS", 1)
    monkeypatch.setattr(expenses, "MAX_PURCHASES", 1)
    assert [anna.post("/api/loans", LOAN).status for _ in range(2)] == [200, 409]
    assert anna.post("/api/purchases", SHOES).status == 200
    assert anna.post("/api/purchases", SHOES).json == {"error": "too_many_items"}
    old = anna.post("/api/purchases", SHOES | {"date": "2025-01-01"}).json
    assert anna.put(f"/api/purchases/{old['id']}", SHOES).status == 409
    assert anna.put(f"/api/purchases/{old['id']}", old | {"amount": 1}).status == 200
    assert {anna.get("/api/state").status for _ in range(120)} == {200}
    assert anna.get("/api/state").status == 429


def test_saving_twice_makes_one_item_with_the_latest_values(anna):
    same = {"id": "0123456789abcdef"}
    for path, item in (("recurring", RENT), ("loans", LOAN), ("purchases", SHOES)):
        anna.post(f"/api/{path}", item | same)
        assert anna.post(f"/api/{path}", item | same | {"name": "Ny"}).json["id"] == same["id"]
        assert [i["name"] for i in anna.get("/api/state").json[path]] == ["Ny"]
        assert anna.post(f"/api/{path}", item | {"id": "../x"}).json == {"error": "bad_id"}

    anna.post("/api/purchases", SHOES | same | {"date": "2026-05-03"})
    assert [p["date"] for p in anna.get("/api/state").json["purchases"]] == ["2026-05-03"]


def test_the_last_one_can_be_sent_again_when_the_answer_was_lost(anna, monkeypatch):
    monkeypatch.setattr(expenses, "MAX_RECURRING", 1)
    monkeypatch.setattr(expenses, "MAX_LOANS", 1)
    monkeypatch.setattr(expenses, "MAX_PURCHASES", 1)
    for path, item in (("recurring", RENT), ("loans", LOAN), ("purchases", SHOES)):
        first, other = {"id": "0" * 16}, {"id": "1" * 16}
        sent = [anna.post(f"/api/{path}", item | one).status for one in (first, first, other)]
        assert sent == [200, 200, 409]


def between(monkeypatch, store, name, action):
    """Run something else just before the first call of a store method."""
    real = getattr(store, name)

    def call(*args, **options):
        monkeypatch.setattr(store, name, real)
        action()
        return real(*args, **options)

    monkeypatch.setattr(store, name, call)


def test_two_moves_at_once_leave_one_purchase(anna, store, monkeypatch):
    path = "/api/purchases/" + anna.post("/api/purchases", SHOES).json["id"]
    between(monkeypatch, store, "move", lambda: anna.put(path, SHOES | {"date": "2026-05-03"}))
    assert anna.put(path, SHOES | {"date": "2026-05-04"}).json == {"error": "conflict"}
    assert [p["date"] for p in anna.get("/api/state").json["purchases"]] == ["2026-05-03"]


def test_a_change_never_brings_a_deleted_purchase_back(anna, store, monkeypatch):
    for method, changes, status in (("move", {"date": "2026-05-04"}, 409), ("update", {"amount": 1}, 404)):
        path = "/api/purchases/" + anna.post("/api/purchases", SHOES).json["id"]
        between(monkeypatch, store, method, lambda path=path: anna.delete(path))
        assert anna.put(path, SHOES | changes).status == status
        assert anna.get("/api/state").json["purchases"] == []


def test_deleting_wins_over_a_move_at_the_same_moment(anna, store, monkeypatch):
    path = "/api/purchases/" + anna.post("/api/purchases", SHOES).json["id"]
    between(monkeypatch, store, "take", lambda: anna.put(path, SHOES | {"date": "2026-05-04"}))
    assert anna.delete(path).status == 204
    assert anna.get("/api/state").json["purchases"] == []


@pytest.mark.parametrize(("path", "item"), [("recurring", RENT), ("loans", LOAN), ("purchases", SHOES)])
def test_a_save_during_the_deletion_of_the_account_leaves_nothing(anna, store, monkeypatch, path, item):
    user = store.get("U#anna", "PROFILE")
    anna.post(f"/api/{path}", item)  # starts the rate counter, so that the next put is the item itself
    between(monkeypatch, store, "put", lambda: auth.delete_user(store, user))
    assert anna.post(f"/api/{path}", item).status == 401
    assert store.query("U#anna") == []


def test_a_change_whose_answer_was_lost_is_not_a_conflict(anna, store, monkeypatch):
    path = "/api/recurring/" + anna.post("/api/recurring", RENT).json["id"]
    real = store.update

    def sent_twice(*args, **options):
        real(*args, **options)
        return real(*args, **options)

    monkeypatch.setattr(store, "update", sent_twice)
    assert anna.put(path, {"amount": 950_000, "from": "2026-04"}).json["prices"][1]["amount"] == 950_000
    assert anna.post(f"{path}/stop", {"month": "2026-06"}).json["end"] == "2026-06"


def test_purchase_can_move_to_another_year(anna):
    shoes = anna.post("/api/purchases", SHOES).json
    assert shoes == SHOES | {"id": shoes["id"]}
    moved = anna.put(f"/api/purchases/{shoes['id']}", SHOES | {"date": "2025-12-31"}).json
    assert moved == shoes | {"date": "2025-12-31"}
    assert anna.get("/api/state").json["purchases"] == []
    old_year = anna.get("/api/state?year=2025").json
    assert old_year["purchases"] == [moved]
    assert old_year["overview"]["months"][11]["by_category"] == {"family": 79_900}
    anna.delete(f"/api/purchases/{shoes['id']}")
    assert anna.get("/api/state?year=2025").json["purchases"] == []


def test_loan_shows_in_state_and_overview(anna):
    loan = anna.post("/api/loans", LOAN).json
    assert loan["service"] == "sbab"
    assert loan["summary"] == anna.post("/api/loans/preview", LOAN).json
    rows = anna.get(f"/api/loans/{loan['id']}/schedule").json["rows"]
    state = anna.get("/api/state").json
    assert state["loans"] == [loan]
    assert state["overview"]["months"][0]["by_category"] == {"loans": rows[0]["payment"]}

    changed = anna.put(f"/api/loans/{loan['id']}", LOAN | {"name": "Huset", "months": 60}).json
    assert (changed["id"], changed["name"], changed["months"]) == (loan["id"], "Huset", 60)
    assert anna.get("/api/state").json["loans"] == [changed]


def test_changing_a_loan_keeps_what_another_device_added(anna, store, monkeypatch):
    path = "/api/loans/" + anna.post("/api/loans", LOAN).json["id"]
    extras = [{"month": "2026-07", "amount": 5_000_000}]
    anna.put(path, {"extras": extras})
    renamed = anna.put(path, {"name": "Huset"}).json
    assert (renamed["name"], renamed["extras"], renamed["months"]) == ("Huset", extras, 120)
    assert anna.get("/api/state").json["loans"] == [renamed]

    assert anna.put(path, {"method": "fixed"}).json == {"error": "bad_payment"}
    assert anna.put(path, {"method": "fixed", "payment": 1}).json == {"error": "payment_too_low"}

    # Also when both save at the same moment. Saving again then works.
    rates = [*LOAN["rates"], {"from": "2027-01", "bp": 250}]
    between(monkeypatch, store, "update", lambda: anna.put(path, {"rates": rates}))
    assert anna.put(path, {"name": "Hemma"}).json == {"error": "conflict"}
    assert anna.put(path, {"name": "Hemma"}).json["rates"] == rates


@pytest.mark.parametrize(
    ("path", "body", "error"),
    [
        ("purchases", SHOES | {"amount": True}, "bad_amount"),
        ("purchases", SHOES | {"amount": 12.5}, "bad_amount"),
        ("purchases", SHOES | {"amount": -1}, "bad_amount"),
        ("purchases", SHOES | {"amount": 10**12}, "bad_amount"),
        ("purchases", SHOES | {"date": "2026-02-30"}, "bad_date"),
        ("purchases", SHOES | {"date": "2026-01-01#x"}, "bad_date"),
        ("purchases", SHOES | {"date": "20260101"}, "bad_date"),
        ("purchases", SHOES | {"name": "  "}, "bad_name"),
        ("purchases", SHOES | {"name": "x" * 81}, "bad_name"),
        ("purchases", SHOES | {"name": "\ud800"}, "bad_name"),
        ("purchases", SHOES | {"category": ["food"]}, "bad_category"),
        ("recurring", RENT | {"every": 4}, "bad_every"),
        ("recurring", RENT | {"every": True}, "bad_every"),
        ("recurring", RENT | {"service": "<script>"}, "bad_service"),
        ("recurring", RENT | {"start": None}, "bad_start"),
        ("purchases", SHOES | {"service": "app:12x"}, "bad_service"),
        ("loans", LOAN | {"service": "../x"}, "bad_service"),
    ],
)
def test_bad_input_is_refused_and_not_stored(anna, store, path, body, error):
    before = store.query("U#anna")
    assert len(before) == 2  # only the profile and the session
    answer = anna.post(f"/api/{path}", body)
    assert (answer.status, answer.json) == (400, {"error": error})
    assert store.query("U#anna") == before


def test_budgets_change_one_by_one_and_are_checked(anna):
    anna.put("/api/budgets", {"food": 500_000, "fun": 100})
    assert anna.put("/api/budgets", {"food": 400_000}).json == {"food": 400_000, "fun": 100}
    assert anna.put("/api/budgets", {"fun": None}).json == {"food": 400_000}
    assert anna.put("/api/budgets", {"cars": 1}).json == {"error": "bad_category"}
    assert anna.put("/api/budgets", {"food": 0}).json == {"error": "bad_amount"}
    assert anna.get("/api/state").json["budgets"] == {"food": 400_000}


@pytest.mark.parametrize("year", ["abc", "26", "9999", "-001"])
def test_bad_year(anna, year):
    assert anna.get(f"/api/state?year={year}").json == {"error": "bad_year"}


def test_today_is_swedish(monkeypatch):
    monkeypatch.undo()

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 12, 31, 23, 30, tzinfo=UTC).astimezone(tz)

    monkeypatch.setattr(counts, "datetime", Clock)
    assert expenses.today() == date(2027, 1, 1)
