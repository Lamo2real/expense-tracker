from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest

from app import config, counts, stats
from app.http import Request
from app.store import USERS

ANSWER = {"since", "people", "waiting", "paused", "months", "started", "downloads", "health"}


@pytest.fixture
def today(monkeypatch):
    def set_to(day: str) -> None:
        monkeypatch.setattr(counts, "today", lambda: date.fromisoformat(day))

    set_to("2027-03-10")
    return set_to


@pytest.fixture
def person(store, new_client):
    def person(user_id: str, **fields):
        """Saves a profile. Joined in 2026, unless told otherwise."""
        profile = {"pk": f"U#{user_id}", "sk": "PROFILE", "gsi1pk": USERS, "gsi1sk": user_id, "id": user_id}
        profile |= {"email": f"{user_id}@example.com", "name": f"Name of {user_id}", "role": "user"}
        profile |= {"lang": "sv", "status": "active", "created": "2026-12-01T10:11:12+00:00"}
        store.put(profile | {"joined_on": "2026-12-01", "income": 4_200_000} | fields)

    return person


@pytest.fixture
def sign_in(person, new_client):
    def sign_in(user_id: str, **fields):
        person(user_id, **fields)
        browser = new_client()
        browser.sign_in_as(user_id)
        return browser

    return sign_in


@pytest.fixture
def owner(sign_in, today):
    return sign_in("boss", role="owner", email="owner@example.com")


@pytest.fixture
def crowd(person):
    def crowd(count: int, **fields) -> None:
        for i in range(count):
            person(f"p{i}", **fields)

    return crowd


@pytest.fixture
def saved(store):
    """saved("2027-01", since="2027-01-01", returning=12): what was counted."""

    def saved(month: str, *, since: str | None = None, **numbers: int) -> None:
        if since:
            store.put({"pk": "STATS", "sk": "START", "date": since})
        store.put({"pk": "STATS", "sk": f"MONTH#{month}"} | numbers)

    return saved


def look(owner) -> dict:
    answer = owner.get("/api/owner/stats")
    assert answer.status == 200
    return answer.json


def returning(owner) -> list:
    return [month["returning"] for month in look(owner)["months"]]


# Who may look


def test_only_the_owner_may_look(client, sign_in, today):
    assert client.get("/api/owner/stats").status == 401
    refused = sign_in("bo").get("/api/owner/stats")
    assert (refused.status, refused.json) == (403, {"error": "forbidden"})


def test_an_earlier_owner_may_not_look(owner):
    look(owner)
    config.use(owner_email="new@example.com", gmail_user="", gmail_password="")
    refused = owner.get("/api/owner/stats")
    assert (refused.status, refused.json) == (403, {"error": "forbidden"})


def test_looking_has_a_limit(owner):
    assert {owner.get("/api/owner/stats").status for _ in range(30)} == {200}
    refused = owner.get("/api/owner/stats")
    assert (refused.status, refused.json) == (429, {"error": "too_many"})


# Ranges


def test_no_range_under_20_people():
    assert [stats.band(count, 19) for count in range(20)] == [None] * 20
    assert stats.band(0, 0) is None


@pytest.mark.parametrize("of", range(20, 61))
def test_a_range_never_points_at_four_people(of):
    bands = [stats.band(count, of) for count in range(of + 1)]
    for count, band in enumerate(bands):
        assert band["of"] == of
        assert band["low"] <= count <= band["high"]
        # Any four people could all be in the figure, or all be outside it.
        assert band["high"] >= 4 and of - band["low"] >= 4
    parts = sorted({(band["low"], band["high"]) for band in bands})
    assert [n for low, high in parts for n in range(low, high + 1)] == list(range(of + 1))
    assert all(high - low + 1 >= 5 for low, high in parts)
    assert stats.band(of + 3, of) == bands[-1]  # a number can rarely be counted twice


# Months


def test_later_partial_few_and_a_range(owner, crowd, saved, today):
    crowd(25, joined_on="2027-01-20")
    saved("2027-01", since="2027-01-10", joined=25, returning=3)
    saved("2027-02", returning=12, closed=2)
    saved("2027-03", returning=9, joined=1)
    assert look(owner)["months"] == [
        {"month": "2027-01", "joined": 25, "closed": 0, "returning": "partial"},
        {"month": "2027-02", "joined": 0, "closed": 2, "returning": {"low": 10, "high": 14, "of": 25}},
        {"month": "2027-03", "joined": 1, "closed": 0, "returning": "later"},
    ]


def test_a_month_counted_from_its_first_day_is_whole(owner, crowd, saved):
    crowd(19)
    saved("2027-02", since="2027-02-01", returning=12)
    assert returning(owner) == ["few", "later"]


def test_the_first_view_begins_the_counting(owner):
    answer = look(owner)
    assert answer["since"] == "2027-03-10"
    # Not "later": this month never gets a figure, also not when it is over.
    assert answer["months"] == [{"month": "2027-03", "joined": 0, "closed": 0, "returning": "partial"}]
    assert answer["started"] is None


def test_the_first_month_is_never_promised_a_figure_it_will_not_get(owner, today):
    assert returning(owner) == ["partial"]
    today("2027-04-02")
    assert returning(owner) == ["partial", "later"]


def test_a_first_month_counted_from_its_first_day_is_ready_later(owner, today):
    today("2027-03-01")
    assert returning(owner) == ["later"]


def test_the_day_counting_began_falls_back_to_today(owner, store, monkeypatch):
    monkeypatch.setattr(counts, "begin", lambda: None)
    assert look(owner)["since"] == "2027-03-10"


def test_at_most_24_months_and_none_is_skipped(owner, saved, today):
    saved("2025-01", since="2025-01-01")
    months = [month["month"] for month in look(owner)["months"]]
    assert (months[0], months[-1], len(months)) == ("2025-04", "2027-03", 24)
    assert "2026-12" in months and "2027-01" in months


def test_who_could_have_come_back(owner, crowd, person, saved):
    crowd(20)
    person("owner-too", role="owner")
    person("new", joined_on="2027-02-01")
    person("off", status="disabled", paused_month="2027-01")
    person("invited", status="invited", joined=False)
    person("on-again", paused_month="2027-02")
    person("on-again-later", paused_month="2027-03")
    person("on-since-january", paused_month="2027-01")
    person("said-no", counted=False)
    saved("2027-02", since="2027-02-01", returning=22)
    assert returning(owner)[0] == {"low": 15, "high": 22, "of": 22}


def test_an_account_from_before_the_counting_could_come_back(owner, crowd, store, saved):
    crowd(20)
    for i in range(20):
        profile = store.get(f"U#p{i}", "PROFILE")
        del profile["joined_on"]
        store.put(profile)
    saved("2027-02", since="2027-02-01", returning=20)
    assert returning(owner)[0] == {"low": 15, "high": 20, "of": 20}


def test_a_shown_month_never_changes(owner, crowd, saved, today):
    crowd(25)
    saved("2027-02", since="2027-02-01", returning=12)
    first = returning(owner)[0]
    assert first == {"low": 10, "high": 14, "of": 25}
    assert returning(owner)[0] == first
    assert owner.put("/api/people/p1", {"status": "disabled"}).status == 200
    assert returning(owner)[0] == first
    assert owner.put("/api/people/p1", {"status": "active"}).status == 200
    assert returning(owner)[0] == first
    for i in range(2, 12):
        assert owner.delete(f"/api/people/p{i}").status == 204
    assert returning(owner)[0] == first
    today("2027-04-02")
    assert returning(owner)[0] == first


def test_two_first_views_at_once_give_one_answer(owner, crowd, person, store, saved, monkeypatch):
    crowd(25)
    saved("2027-02", since="2027-02-01", returning=12)
    real_put, others = store.put, []

    def put(item, **options):
        if item["sk"].startswith("SHOWN#") and not others:
            others.append(None)
            person("p0", status="disabled")
            others[0] = returning(owner)[0]  # a second view, after a change, saves its answer first
        return real_put(item, **options)

    monkeypatch.setattr(store, "put", put)
    assert returning(owner)[0] == others[0] == {"low": 10, "high": 14, "of": 24}


def test_views_side_by_side_agree(owner, crowd, saved):
    crowd(25)
    saved("2027-02", since="2027-02-01", returning=12)
    with ThreadPoolExecutor(8) as pool:
        answers = list(pool.map(lambda _: look(owner), range(8)))
    assert all(answer == answers[0] for answer in answers)


def test_pausing_most_people_does_not_reveal_the_rest(owner, crowd, saved, today):
    crowd(20)
    today("2027-02-01")
    saved("2027-02", since="2027-02-01", returning=6)
    for i in range(14):
        assert owner.put(f"/api/people/p{i}", {"status": "disabled"}).status == 200
    today("2027-03-01")
    for i in range(14):
        assert owner.put(f"/api/people/p{i}", {"status": "active"}).status == 200
    assert returning(owner)[0] == "few"


# Getting started


def test_a_group_waits_for_the_8th(owner, saved, today):
    saved("2027-02", since="2027-02-01", joined=20, started=9)
    today("2027-03-07")
    assert look(owner)["started"] is None
    today("2027-03-08")
    assert look(owner)["started"] == {"low": 5, "high": 9, "of": 20, "from": "2027-02", "to": "2027-02"}


def test_groups_wait_for_20_people_and_do_not_overlap(owner, saved, today):
    saved("2026-10", since="2026-10-05", joined=12, started=12)
    saved("2026-11", joined=7, started=0)
    today("2026-12-31")
    assert look(owner)["started"] is None  # 19 people
    saved("2026-12", joined=6, started=1)
    today("2027-01-08")
    first = {"low": 10, "high": 14, "of": 25, "from": "2026-10", "to": "2026-12"}
    assert look(owner)["started"] == first
    saved("2027-01", joined=19, started=19)
    today("2027-02-28")
    assert look(owner)["started"] == first  # the next group is not full
    saved("2027-02", joined=1, started=0)
    today("2027-03-08")
    assert look(owner)["started"] == {"low": 15, "high": 20, "of": 20, "from": "2027-01", "to": "2027-02"}


# Downloads and health


def test_a_download_counts_once_per_person_and_system(sign_in, owner, store):
    anna, bo = sign_in("anna"), sign_in("bo")
    for browser in (anna, anna, bo, owner):
        assert browser.post("/api/downloads", {"system": "mac"}).status == 204
    assert anna.post("/api/downloads", {"system": "linux"}).status == 204
    item = store.get("STATS", "MONTH#2027-03")
    assert item == {"pk": "STATS", "sk": "MONTH#2027-03", "mac": 2, "linux": 1}
    # The session and the profile are all there is about Anna.
    assert [i["sk"][:2] for i in store.query("U#anna")] == ["PR", "S#"]


def test_the_download_of_someone_who_said_no_is_not_counted(sign_in, today, store):
    anna = sign_in("anna")
    assert anna.put("/api/me", {"counted": False}).status == 200
    assert anna.post("/api/downloads", {"system": "mac"}).status == 204
    assert store.query("STATS") == []


@pytest.mark.parametrize(
    "body", [{}, {"system": "amiga"}, {"system": None}, {"system": ["mac"]}, {"system": 1}]
)
def test_another_system_is_refused(sign_in, today, store, body):
    refused = sign_in("anna").post("/api/downloads", body)
    assert (refused.status, refused.json) == (400, {"error": "bad_system"})
    assert store.query("STATS") == []


def test_downloads_need_sign_in(client):
    assert client.post("/api/downloads", {"system": "mac"}).status == 401


def test_downloads_are_rounded_down_and_leave_out_this_month(owner, saved):
    saved("2027-01", since="2027-01-20", mac=9, windows=9, linux=5)
    saved("2027-02", mac=10, windows=1, linux=4)
    saved("2027-03", mac=50, windows=50, linux=50)
    assert look(owner)["downloads"] == {"mac": 10, "windows": 10, "linux": None}


@pytest.mark.parametrize(("count", "level"), [(0, "none"), (1, "some"), (19, "some"), (20, "many")])
def test_health_is_a_level_of_this_month(owner, saved, count, level):
    saved("2027-02", since="2027-02-01", errors=99, mail=99)
    saved("2027-03", errors=count)
    assert look(owner)["health"] == {"errors": level, "mail": "none"}


# What the answer may hold


def test_people_waiting_and_paused_add_up_to_the_list(owner, person):
    person("a")
    person("b", counted=False)
    person("c", status="invited", joined=False)
    person("d", status="disabled")
    answer = look(owner)
    assert (answer["people"], answer["waiting"], answer["paused"]) == (2, 1, 1)
    others = [p for p in owner.get("/api/people").json["people"] if p["role"] != "owner"]
    assert len(others) == 4


def test_the_answer_has_only_these_fields_and_nobody_in_it(owner, crowd, saved):
    crowd(20)
    saved("2027-01", since="2027-01-01", joined=20, started=20, returning=20, mac=10)
    reply = owner.get("/api/owner/stats")
    answer = reply.json
    assert answer.keys() == ANSWER
    assert [month.keys() for month in answer["months"]] == [{"month", "joined", "closed", "returning"}] * 3
    assert answer["months"][0]["returning"].keys() == {"low", "high", "of"}
    assert answer["started"].keys() == {"low", "high", "of", "from", "to"}
    assert answer["downloads"].keys() == {"mac", "windows", "linux"}
    assert answer["health"].keys() == {"errors", "mail"}
    text = repr(answer)
    for private in ("p1", "Name of", "@", "4200000", "boss"):
        assert private not in text


def test_it_reads_nothing_about_what_a_person_did(owner, crowd, store, saved, monkeypatch):
    crowd(20)
    saved("2027-01", since="2027-01-01", returning=9)

    class OnlyTheseCalls:
        """Raises on everything else: REC#, LOAN#, BUY#, BUDGETS, S#, SEEN#, STARTED and single profiles."""

        def query_users(self):
            users = store.query_users()
            assert not any("income" in user for user in users)
            return users

        def query(self, pk, prefix=""):
            assert pk == "STATS"
            return store.query(pk, prefix)

        def put(self, item, **options):
            assert item["pk"] == "STATS"
            return store.put(item, **options)

    monkeypatch.setattr(stats, "db", OnlyTheseCalls())
    monkeypatch.setattr(counts, "db", OnlyTheseCalls())
    request = Request("GET", "/api/owner/stats", "", "", {}, {}, user=store.get("U#boss", "PROFILE"))
    answer = stats.owner_stats(request)
    assert answer["months"][0]["returning"] == {"low": 5, "high": 9, "of": 20}


def test_the_people_list_has_a_date_without_a_time(owner):
    (boss,) = owner.get("/api/people").json["people"]
    assert boss["created"] == "2026-12-01"
    assert boss.keys() == {"id", "email", "name", "role", "status", "created", "invite_expires"}
