import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime
from threading import Barrier

import pytest
from botocore.exceptions import EndpointConnectionError

from app import auth, counts
from app.store import USERS

RENT = {
    "name": "Hyra",
    "category": "home",
    "service": None,
    "every": 1,
    "start": "2027-01-28",
    "amount": 900_000,
}
SHOES = {"name": "Skor", "category": "family", "service": None, "date": "2027-01-02", "amount": 79_900}
LOAN = {
    "name": "Bolån",
    "service": None,
    "principal": 120_000_000,
    "start": "2027-01-31",
    "method": "straight",
    "months": 120,
    "payment": None,
    "rates": [{"from": "2027-01", "bp": 300}],
    "extras": [],
}


@pytest.fixture
def clock(monkeypatch):
    """Sets the time of the whole app, in UTC. Starts at noon on 15 January 2027."""

    def set_to(moment: str) -> None:
        now = datetime.fromisoformat(moment).replace(tzinfo=UTC)

        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return now.astimezone(tz)

        monkeypatch.setattr(counts, "datetime", Clock)
        monkeypatch.setattr(time, "time", now.timestamp)

    set_to("2027-01-15T12:00")
    return set_to


@pytest.fixture
def sign_in(store, new_client, clock):
    """A signed-in browser of someone who joined on 15 January, unless told otherwise."""

    def sign_in(user_id: str, **fields):
        profile = {"pk": f"U#{user_id}", "sk": "PROFILE", "gsi1pk": USERS, "gsi1sk": user_id, "id": user_id}
        profile |= {"email": f"{user_id}@example.com", "name": user_id, "role": "user", "lang": "sv"}
        profile |= {"status": "active", "created": "2027-01-15T12:00:00+00:00", "joined_on": "2027-01-15"}
        profile |= fields
        store.put({key: value for key, value in profile.items() if value is not None})
        browser = new_client()
        browser.sign_in_as(user_id)
        return browser

    return sign_in


def month(store, name: str) -> dict[str, int]:
    item = store.get("STATS", f"MONTH#{name}") or {}
    return {key: value for key, value in item.items() if key not in ("pk", "sk")}


def join_by_code(browser, outbox, email: str):
    browser.post("/api/auth/code", {"email": email})
    code = re.search(r"\b\d{6}\b", outbox[-1]["Subject"])[0]
    answer = browser.post("/api/auth/verify", {"email": email, "code": code})
    assert answer.status == 200
    return answer.json


# Using Kolla


def test_many_calls_at_once_count_a_person_once(sign_in, store):
    anna = sign_in("anna", joined_on="2026-12-31")
    with ThreadPoolExecutor(20) as pool:
        answers = list(pool.map(lambda _: anna.get("/api/state").status, range(20)))
    assert answers == [200] * 20
    assert month(store, "2027-01") == {"returning": 1}


def test_a_new_person_is_not_returning_until_the_next_month(sign_in, store, clock):
    sign_in("anna").get("/api/state")
    assert month(store, "2027-01") == {}
    clock("2027-02-01T12:00")
    sign_in("anna").get("/api/state")
    assert month(store, "2027-02") == {"returning": 1}


def test_an_account_from_before_the_counting_is_returning_never_new(sign_in, store):
    anna = sign_in("anna", joined_on=None)
    anna.get("/api/state")
    anna.post("/api/purchases", SHOES)
    assert month(store, "2027-01") == {"returning": 1}


@pytest.mark.parametrize(
    ("moment", "counted_in"),
    [
        ("2027-01-31T22:30", "2027-01"),
        ("2027-01-31T23:30", "2027-02"),  # winter: an hour ahead of UTC
        ("2027-06-30T21:30", "2027-06"),
        ("2027-06-30T22:30", "2027-07"),  # summer: two hours
        ("2027-12-31T22:30", "2027-12"),
        ("2027-12-31T23:30", "2028-01"),
    ],
)
def test_a_month_ends_at_midnight_in_sweden(sign_in, store, clock, moment, counted_in):
    clock(moment)
    sign_in("anna", joined_on="2026-05-01").get("/api/state")
    assert [item["sk"] for item in store.query("STATS", "MONTH#")] == [f"MONTH#{counted_in}"]
    assert store.get("U#anna", f"SEEN#{counted_in}")


def test_what_is_saved_about_a_person_is_only_a_marker_that_expires(sign_in, store):
    anna = sign_in("anna")
    anna.get("/api/state")
    anna.post("/api/purchases", SHOES)
    seen, started = store.get("U#anna", "SEEN#2027-01"), store.get("U#anna", "STARTED")
    # Midnight in Sweden after 2 February.
    assert seen == {
        "pk": "U#anna",
        "sk": "SEEN#2027-01",
        "ttl": int(datetime(2027, 2, 2, 23, tzinfo=UTC).timestamp()),
    }
    assert started == {"pk": "U#anna", "sk": "STARTED", "ttl": int(time.time()) + 8 * 86400}


@pytest.mark.parametrize("fields", [{"role": "owner"}, {"counted": False}])
def test_the_owner_and_those_who_said_no_are_not_counted(sign_in, store, fields):
    old, new = sign_in("old", joined_on="2026-12-01", **fields), sign_in("new", **fields)
    for browser in (old, new):
        assert browser.get("/api/state").status == 200
        assert browser.post("/api/purchases", SHOES).status == 200
    assert store.query("STATS") == []
    assert store.query("U#old", "SEEN#") == store.query("U#new", "STARTED") == []


# Getting started


@pytest.mark.parametrize(("path", "item"), [("recurring", RENT), ("loans", LOAN), ("purchases", SHOES)])
def test_the_first_thing_saved_counts_once(sign_in, store, path, item):
    anna = sign_in("anna")
    saved = anna.post(f"/api/{path}", item).json
    assert month(store, "2027-01") == {"started": 1}
    anna.post(f"/api/{path}", item)
    anna.put(f"/api/{path}/{saved['id']}", item | {"name": "Ny"})
    assert month(store, "2027-01") == {"started": 1}


def test_an_edit_is_not_a_start(sign_in, store):
    anna = sign_in("anna", counted=False)
    shoes = anna.post("/api/purchases", SHOES).json
    anna = sign_in("anna")
    for changes in ({"date": "2027-01-03"}, {"date": "2027-01-03", "amount": 1}):
        assert anna.put(f"/api/purchases/{shoes['id']}", SHOES | changes).status == 200
    assert month(store, "2027-01") == {}


@pytest.mark.parametrize(("moment", "counted"), [("2027-02-05T12:00", 1), ("2027-02-06T12:00", 0)])
def test_the_first_week_is_day_0_to_6_and_counts_in_the_joining_month(sign_in, store, clock, moment, counted):
    clock(moment)
    sign_in("anna", joined_on="2027-01-30").post("/api/purchases", SHOES)
    assert month(store, "2027-01") == ({"started": 1} if counted else {})
    assert month(store, "2027-02") == {}


# Joining and leaving


def test_signing_up_counts_once(client, new_client, outbox, store, clock):
    join_by_code(client, outbox, "anna@example.com")
    join_by_code(new_client(), outbox, "anna@example.com")
    assert month(store, "2027-01") == {"joined": 1}
    assert store.get("STATS", "START")["date"] == "2027-01-15"


@pytest.mark.parametrize("by_link", [True, False])
def test_an_invited_person_counts_once_on_the_day_they_join(
    sign_in, new_client, outbox, store, clock, by_link
):
    boss = sign_in("boss", role="owner", email="owner@example.com")
    assert boss.post("/api/people", {"email": "bo@example.com", "name": "Bo", "lang": "sv"}).status == 200
    assert month(store, "2027-01") == {}
    clock("2027-01-18T12:00")
    browser = new_client()
    if by_link:
        token = re.search(r"/invite#([\w-]+)", outbox[-1].get_body(("plain",)).get_content())[1]
        me = browser.post("/api/invite/accept", {"token": token, "name": "Bo"}).json
    else:
        me = join_by_code(browser, outbox, "bo@example.com")
    join_by_code(new_client(), outbox, "bo@example.com")
    assert month(store, "2027-01") == {"joined": 1}
    assert store.get(f"U#{me['id']}", "PROFILE")["joined_on"] == "2027-01-18"


def test_the_owner_joining_is_not_counted(client, outbox, store, clock):
    join_by_code(client, outbox, "owner@example.com")
    assert month(store, "2027-01") == {}


def test_only_closing_your_own_account_counts_as_closed(sign_in, store):
    boss, anna = sign_in("boss", role="owner", email="owner@example.com"), sign_in("anna")
    sign_in("bo")
    assert boss.delete("/api/people/bo").status == 204
    assert month(store, "2027-01") == {}
    assert anna.delete("/api/me").status == 204
    assert month(store, "2027-01") == {"closed": 1}


def test_two_deletions_at_once_close_one_account(sign_in, store, monkeypatch):
    anna = sign_in("anna")
    both_inside, real = Barrier(2, timeout=5), auth.delete_user

    def delete_user(*args):
        both_inside.wait()  # both requests are past the session check
        return real(*args)

    monkeypatch.setattr(auth, "delete_user", delete_user)
    with ThreadPoolExecutor(2) as pool:
        answers = list(pool.map(lambda _: anna.delete("/api/me").status, range(2)))
    assert answers == [204, 204]
    assert store.query("U#anna") == []
    assert month(store, "2027-01") == {"closed": 1}


# Counting never gets in the way


def test_broken_counting_stops_nobody_and_says_only_the_type(sign_in, store, monkeypatch, capsys):
    anna = sign_in("anna", joined_on="2027-01-14")
    old = sign_in("old", joined_on="2026-12-01")
    real_put = store.put

    def put(item, **options):
        if item["sk"] == "START":
            raise ConnectionError("secret-detail")
        return real_put(item, **options)

    def add(*args):
        raise TimeoutError("secret-detail")

    monkeypatch.setattr(store, "put", put)
    monkeypatch.setattr(store, "add", add)
    assert old.get("/api/state").status == 200
    assert anna.post("/api/purchases", SHOES).status == 200
    printed = capsys.readouterr().out
    assert printed.count("count failed: ConnectionError\n") == 2
    assert printed.count("count failed: TimeoutError\n") == 2
    assert "secret-detail" not in printed and "anna" not in printed


def test_a_marker_that_cannot_be_saved_stops_nobody(sign_in, store, monkeypatch, capsys):
    anna = sign_in("anna")
    real_put = store.put

    def put(item, **options):
        if item["sk"].startswith(("SEEN#", "STARTED")):
            raise ConnectionError("secret-detail")
        return real_put(item, **options)

    monkeypatch.setattr(store, "put", put)
    assert anna.get("/api/state").status == 200
    assert anna.post("/api/purchases", SHOES).status == 200
    printed = capsys.readouterr().out
    assert printed.count("count failed: ConnectionError\n") == 2
    assert "secret-detail" not in printed
    assert month(store, "2027-01") == {}


def test_nothing_here_ever_raises(store, monkeypatch, capsys):
    def broken(*args, **options):
        raise RuntimeError("secret-detail")

    for name in ("get", "put", "add"):
        monkeypatch.setattr(store, name, broken)
    user = {"id": "anna", "role": "user", "joined_on": "2027-01-15"}
    counts.begin()
    counts.joined(user)
    counts.seen(user, date(2027, 1, 15))
    counts.started(user, date(2027, 1, 15))
    counts.closed()
    counts.download("mac")
    counts.problem("errors")
    lines = set(capsys.readouterr().out.splitlines())
    assert lines == {"count failed: RuntimeError"}


# Problems


@pytest.mark.parametrize(
    ("error", "counted"),
    [
        (KeyError("anna"), {"errors": 1}),
        # AWS did not answer: the alarms already mail about that, and one more call would only wait too.
        (EndpointConnectionError(endpoint_url="https://dynamodb.example"), {}),
    ],
)
def test_unexpected_errors_are_counted_but_not_those_of_aws(sign_in, store, monkeypatch, error, counted):
    anna = sign_in("anna")

    def broken(*args):
        raise error

    with monkeypatch.context() as patch:
        patch.setattr(store, "query", broken)
        assert anna.get("/api/state").status == 500
    assert month(store, "2027-01") == counted
    assert store.get("STATS", "START") is None  # problems are not people: they do not begin the counting
