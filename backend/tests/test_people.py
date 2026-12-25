import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest

from app import auth, config, mail, people
from app.http import ApiError
from app.store import USERS

PERSON_FIELDS = {"id", "email", "name", "role", "status", "created", "invite_expires"}
ANNA = {"email": "anna@example.com", "name": "Anna", "lang": "sv"}


def sign_in(store, client, user_id: str, role: str):
    email = f"{user_id}@example.com"
    created = "2026-01-01T00:00:00+00:00"
    profile = {"pk": f"U#{user_id}", "sk": "PROFILE", "gsi1pk": USERS, "gsi1sk": f"{created}#{user_id}"}
    profile |= {"id": user_id, "email": email, "name": user_id, "role": role, "lang": "sv"}
    store.put(profile | {"status": "active", "created": created, "income": 4_200_000})
    store.put({"pk": f"EMAIL#{email}", "sk": "USER", "user_id": user_id})
    return client.sign_in_as(user_id)


@pytest.fixture
def owner(store, new_client):
    config.use(owner_email="boss@example.com", gmail_user="sender@example.com", gmail_password="x")
    return sign_in(store, new_client(), "boss", "owner")


@pytest.fixture
def user(store, new_client):
    return sign_in(store, new_client(), "bo", "user")


def token_in(message) -> str:
    return re.search(r"https://kolla\.test/invite#([\w-]+)", message.get_body(("plain",)).get_content())[1]


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/people"),
        ("POST", "/api/people"),
        ("PUT", "/api/people/boss"),
        ("POST", "/api/people/boss/invite"),
        ("DELETE", "/api/people/boss"),
    ],
)
def test_only_the_owner_gets_in(store, client, owner, user, method, path):
    before = store.query_users()
    answer = user.request(method, path, ANNA)
    assert (answer.status, answer.json) == (403, {"error": "forbidden"})
    assert client.request(method, path, ANNA).status == 401
    assert store.query_users() == before


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/people"),
        ("POST", "/api/people"),
        ("PUT", "/api/people/bo"),
        ("POST", "/api/people/bo/invite"),
        ("DELETE", "/api/people/bo"),
    ],
)
def test_an_earlier_owner_does_not_get_in(store, owner, user, method, path):
    config.use(owner_email="new@example.com", gmail_user="", gmail_password="")
    before = store.query_users()
    answer = owner.request(method, path, ANNA)
    assert (answer.status, answer.json) == (403, {"error": "forbidden"})
    assert store.query_users() == before


def test_answers_hold_no_financial_fields(owner, user):
    added = owner.post("/api/people", ANNA).json
    answers = [
        added,
        owner.post(f"/api/people/{added['id']}/invite").json,
        owner.put("/api/people/bo", {"name": "Bosse"}).json,
        owner.put("/api/people/bo", {"status": "disabled"}).json,
        *owner.get("/api/people").json["people"],
    ]
    assert len(answers) == 7
    assert all(set(answer) == PERSON_FIELDS for answer in answers)


def test_invite_resend_and_accept(owner, client, outbox):
    person = owner.post("/api/people", ANNA | {"email": " Anna@Example.com "}).json
    assert (person["email"], person["status"]) == ("anna@example.com", "invited")
    assert person["invite_expires"]
    assert owner.post(f"/api/people/{person['id']}/invite").status == 200

    first, second = (token_in(message) for message in outbox)
    assert client.post("/api/invite/accept", {"token": first, "name": "Anna"}).status == 400
    assert client.post("/api/invite/accept", {"token": second, "name": "Anna"}).status == 200
    assert client.get("/api/people").status == 403
    assert owner.post(f"/api/people/{person['id']}/invite").json == {"error": "not_invited"}


def test_one_email_gives_one_person(store, owner, outbox):
    with ThreadPoolExecutor(8) as pool:
        answers = list(pool.map(lambda _: owner.post("/api/people", ANNA).status, range(8)))
    assert sorted(answers) == [200] + [409] * 7
    assert len(store.query_users()) == 2
    assert len(outbox) == 1


def test_failed_mail_keeps_the_person_for_a_resend(owner, monkeypatch):
    def fail(*args):
        raise ApiError(502, "mail_failed")

    with monkeypatch.context() as patch:
        patch.setattr(mail, "send_invite", fail)
        answer = owner.post("/api/people", ANNA)
    assert (answer.status, answer.json) == (502, {"error": "mail_failed"})
    person = owner.get("/api/people").json["people"][-1]
    assert (person["email"], person["status"]) == (ANNA["email"], "invited")
    assert person["invite_expires"] is None
    assert owner.post(f"/api/people/{person['id']}/invite").status == 200


def test_the_owner_can_correct_the_email_of_an_invite(store, owner, client, outbox):
    person = owner.post("/api/people", ANNA).json
    path = f"/api/people/{person['id']}"
    assert owner.put(path, {"email": "boss@example.com"}).json == {"error": "email_taken"}
    assert store.get("EMAIL#boss@example.com", "USER")["user_id"] == "boss"

    assert owner.put(path, {"email": "new@example.com"}).json["email"] == "new@example.com"
    assert store.get("EMAIL#new@example.com", "USER")["user_id"] == person["id"]
    assert store.get(f"EMAIL#{ANNA['email']}", "USER") is None
    assert client.post("/api/invite/accept", {"token": token_in(outbox[0]), "name": "Eve"}).status == 400


@pytest.mark.parametrize("status", ["active", "disabled"])
def test_the_owner_can_never_move_the_sign_in_of_someone_who_joined(store, owner, user, status):
    owner.put("/api/people/bo", {"status": status})
    answer = owner.put("/api/people/bo", {"email": "new@example.com"})
    assert (answer.status, answer.json) == (409, {"error": "already_joined"})
    assert store.get("EMAIL#new@example.com", "USER") is None
    assert store.get("EMAIL#bo@example.com", "USER")["user_id"] == "bo"
    assert owner.put("/api/people/bo", {"name": "Bosse", "email": "bo@example.com"}).status == 200


def test_joining_wins_over_an_email_change_at_the_same_moment(store, owner):
    person = owner.post("/api/people", ANNA).json
    seen = store.get(f"U#{person['id']}", "PROFILE")
    store.update(seen["pk"], "PROFILE", {"status": "active", "invite": None})
    with pytest.raises(ApiError, match="conflict"):
        people._change_email(seen, "new@example.com")
    assert store.get(seen["pk"], "PROFILE")["email"] == ANNA["email"]
    assert store.get("EMAIL#new@example.com", "USER") is None
    assert store.get(f"EMAIL#{ANNA['email']}", "USER")["user_id"] == person["id"]


def test_disable_ends_sessions_for_good(owner, user):
    assert owner.put("/api/people/bo", {"status": "disabled"}).json["status"] == "disabled"
    assert user.put("/api/me", {}).status == 401
    assert owner.put("/api/people/bo", {"status": "active"}).json["status"] == "active"
    assert user.put("/api/me", {}).status == 401


def test_a_pause_keeps_only_its_month_and_shows_no_time(store, owner, user, monkeypatch):
    for month, status in (("2027-01", "disabled"), ("2027-03", "active")):
        monkeypatch.setattr(people.counts, "today", lambda month=month: date.fromisoformat(f"{month}-15"))
        answer = owner.put("/api/people/bo", {"status": status}).json
        assert store.get("U#bo", "PROFILE")["paused_month"] == month
        assert set(answer) == PERSON_FIELDS
        assert answer["created"] == "2026-01-01"
    monkeypatch.setattr(people.counts, "today", lambda: date(2027, 5, 1))
    owner.put("/api/people/bo", {"name": "Bosse", "status": "active"})
    assert store.get("U#bo", "PROFILE")["paused_month"] == "2027-03"


def test_enabling_someone_who_never_joined_keeps_them_invited(owner):
    person = owner.post("/api/people", ANNA).json
    path = f"/api/people/{person['id']}"
    assert owner.put(path, {"status": "active"}).json["status"] == "invited"
    assert owner.put(path, {"status": "disabled"}).json["status"] == "disabled"
    assert owner.put(path, {"status": "active"}).json["status"] == "invited"


def test_someone_who_joined_is_never_invited_again(store, owner, client, outbox):
    person = owner.post("/api/people", ANNA).json
    path = f"/api/people/{person['id']}"
    client.post("/api/invite/accept", {"token": token_in(outbox[0]), "name": "Anna"})
    store.update(f"U#{person['id']}", "PROFILE", {"invite": "left behind"})
    owner.put(path, {"status": "disabled"})
    assert owner.put(path, {"status": "active"}).json["status"] == "active"
    assert owner.put(path, {"email": "new@example.com"}).json == {"error": "already_joined"}


def test_a_deletion_that_fails_can_be_run_again(store, owner, user, monkeypatch):
    for n in range(3):
        store.put({"pk": "U#bo", "sk": f"REC#{n}", "id": str(n)})
    real = store.delete_all

    def fails(pk, **options):
        if pk == "U#bo":
            store.delete(pk, "REC#0")
            raise RuntimeError
        real(pk, **options)

    with monkeypatch.context() as patch:
        patch.setattr(store, "delete_all", fails)
        assert owner.delete("/api/people/bo").status == 500
    assert user.get("/api/state").status == 401
    assert [p["status"] for p in owner.get("/api/people").json["people"] if p["id"] == "bo"] == ["disabled"]
    assert owner.put("/api/people/bo", {"status": "active"}).json == {"error": "conflict"}
    assert owner.delete("/api/people/bo").status == 204
    assert store.query("U#bo") == []


def test_a_second_deletion_leaves_the_new_account_of_that_address(store, owner, user):
    old = store.get("U#bo", "PROFILE")
    store.put({"pk": "EMAIL#bo@example.com", "sk": "USER", "user_id": "new"})
    auth.delete_user(store, old)
    assert store.get("EMAIL#bo@example.com", "USER")["user_id"] == "new"


def test_owner_cannot_lock_themself_out(owner):
    assert owner.put("/api/people/boss", {"status": "disabled"}).status == 403
    assert owner.put("/api/people/boss", {"email": "other@example.com"}).status == 403
    assert owner.delete("/api/people/boss").status == 403
    assert owner.put("/api/people/boss", {"name": "Bossen"}).json["name"] == "Bossen"


def test_delete_leaves_nothing_of_that_person_and_nobody_else_is_touched(store, owner, user):
    store.put({"pk": "U#bo", "sk": "LOAN#1", "principal": 100})
    store.put({"pk": "U#bo", "sk": "KEY#cred", "created": 1})
    store.put({"pk": "CRED#cred", "sk": "USER", "user_id": "bo"})
    store.put({"pk": "U#boss", "sk": "LOAN#2", "principal": 200})

    assert owner.delete("/api/people/bo").status == 204
    assert store.query("U#bo") == []
    assert store.get("CRED#cred", "USER") is None
    assert store.get("EMAIL#bo@example.com", "USER") is None
    assert user.put("/api/me", {}).status == 401
    left = [item["sk"] for item in store.query("U#boss")]
    assert left[:2] == ["LOAN#2", "PROFILE"] and len(left) == 3 and left[2].startswith("S#")
    assert owner.delete("/api/people/bo").status == 404

    invited = owner.post("/api/people", ANNA).json
    invite = store.get(f"U#{invited['id']}", "PROFILE")["invite"]
    assert owner.delete(f"/api/people/{invited['id']}").status == 204
    assert store.get(f"INVITE#{invite}", "INVITE") is None
