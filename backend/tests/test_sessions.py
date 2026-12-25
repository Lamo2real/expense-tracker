"""Staying signed in: a short access cookie, and a refresh cookie that renews both."""

import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from app import auth, config, http
from app.store import USERS

DAY = 86400
FLAGS = "Path=/; Max-Age={}; HttpOnly; SameSite=Strict; Secure"


class Clock:
    def __init__(self) -> None:
        self.now = 1_800_000_000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock(monkeypatch) -> Clock:
    clock = Clock()
    monkeypatch.setattr(time, "time", clock)
    return clock


def add_user(store, user_id="anna", role="user"):
    profile = {"pk": f"U#{user_id}", "sk": "PROFILE", "gsi1pk": USERS, "gsi1sk": user_id, "id": user_id}
    profile |= {"email": f"{user_id}@example.com", "name": user_id, "role": role, "lang": "sv"}
    store.put(profile | {"status": "active", "created": "2026-01-01T00:00:00+00:00"})


@pytest.fixture
def anna(store, client, clock):
    add_user(store)
    return client.sign_in_as("anna")


def session(store, user_id="anna"):
    (item,) = store.query(f"U#{user_id}", "S#")
    return item


def me(browser, **kw):
    return browser.put("/api/me", **kw)


def twin(new_client, cookies):
    browser = new_client()
    browser.cookies = dict(cookies)
    return browser


def refresh_only(cookies):
    return {"__Host-refresh": cookies["__Host-refresh"]}


def test_access_works_for_a_quarter_of_an_hour_and_is_then_renewed(anna, clock):
    old = dict(anna.cookies)
    clock.now += 14 * 60 + 59
    answer = me(anna)
    assert (answer.status, answer.raw["cookies"]) == (200, [])
    clock.now += 2
    answer = me(anna)
    assert answer.status == 200
    assert anna.cookies.keys() == old.keys()
    assert all(anna.cookies[name] != old[name] for name in old)
    assert me(anna).raw["cookies"] == []


def test_a_month_away_signs_out_and_using_the_app_starts_the_month_again(anna, clock, store):
    created = session(store)["created"]
    for _ in range(3):
        clock.now += 29 * DAY
        assert me(anna).status == 200
    assert session(store)["created"] == created
    clock.now += 30 * DAY + 1
    assert me(anna).status == 401


def test_the_exact_cookies_and_what_is_stored(anna, clock, store):
    clock.now += 16 * 60
    renewed = me(anna).raw["cookies"]
    for access, refresh in (http.start_session("anna"), renewed):
        name, value = access.split("; ", 1)[0].split("=", 1)
        assert name == "__Host-access" and re.fullmatch(r"anna\.[\w-]{22}\.[\w-]{43}", value)
        assert access.split("; ", 1)[1] == FLAGS.format(900)
        name, value = refresh.split("; ", 1)[0].split("=", 1)
        assert name == "__Host-refresh" and re.fullmatch(r"anna\.[\w-]{22}\.[\w-]{43}", value)
        assert refresh.split("; ", 1)[1] == FLAGS.format(2592000)
    _, session_id, secret = anna.cookies["__Host-refresh"].split(".")
    item = store.get("U#anna", f"S#{session_id}")
    assert item["refresh"] == http.hash_token(secret)
    assert item["ttl"] == clock.now + 30 * DAY
    assert secret not in str(item)


def all_at_once(store, monkeypatch, browsers):
    """Every browser asks at the same time, and all have read the session before the first one renews it."""
    real, gate, seen = store.get_many, threading.Barrier(len(browsers), timeout=10), threading.local()

    def get_many(keys):
        items = real(keys)
        if not getattr(seen, "waited", False):
            seen.waited = True
            gate.wait()
        return items

    with monkeypatch.context() as patch, ThreadPoolExecutor(len(browsers)) as pool:
        patch.setattr(store, "get_many", get_many)
        return list(pool.map(me, browsers))


def test_parallel_requests_with_the_current_token_all_work(anna, clock, new_client, store, monkeypatch):
    clock.now += 16 * 60
    browsers = [twin(new_client, anna.cookies) for _ in range(8)]
    answers = all_at_once(store, monkeypatch, browsers)
    assert [answer.status for answer in answers] == [200] * 8
    (winner,) = [b for b, answer in zip(browsers, answers, strict=True) if answer.raw["cookies"]]
    assert me(winner).status == 200


def test_parallel_requests_after_a_lost_answer_renew_once(anna, clock, new_client, store, monkeypatch):
    clock.now += 16 * 60
    lost = dict(anna.cookies)
    assert me(anna).status == 200  # these new cookies never reach the browser
    clock.now += 10 * 60
    browsers = [twin(new_client, lost) for _ in range(8)]
    answers = all_at_once(store, monkeypatch, browsers)
    assert [answer.status for answer in answers] == [200] * 8
    assert sum(bool(answer.raw["cookies"]) for answer in answers) == 1


def test_a_replaced_token_works_for_a_minute_without_a_renewal(anna, clock, new_client):
    clock.now += 16 * 60
    late = twin(new_client, anna.cookies)
    me(anna)
    clock.now += 60
    answer = me(late)
    assert (answer.status, answer.raw["cookies"]) == (200, [])
    clock.now += 1
    assert len(me(late).raw["cookies"]) == 2


def test_a_token_from_two_renewals_ago_ends_the_session(anna, clock, new_client, store, capsys):
    copy = twin(new_client, refresh_only(anna.cookies))
    for _ in range(2):
        clock.now += 16 * 60
        assert me(anna).status == 200
    capsys.readouterr()
    answer = me(copy)
    assert (answer.status, answer.raw["cookies"]) == (401, [])
    assert store.query("U#anna", "S#") == []
    assert me(anna).status == 401
    log = capsys.readouterr().out
    assert "session ended: unknown refresh token\n" in log
    for value in (*copy.cookies.values(), *anna.cookies.values()):
        for part in value.split("."):
            assert part not in log and http.hash_token(part) not in log


def test_a_session_that_always_changes_is_an_error_and_not_a_sign_out(anna, clock, store, monkeypatch):
    clock.now += 16 * 60
    tries = []
    monkeypatch.setattr(store, "update", lambda *args, **kw: tries.append(kw["expect"]))
    assert me(anna).status == 500
    assert tries == [{"refresh": session(store)["refresh"]}] * 3


def test_an_access_cookie_of_another_session_is_ignored(anna, new_client, store):
    add_user(store, "bo")
    bo = new_client().sign_in_as("bo")
    mixed = {"__Host-access": bo.cookies["__Host-access"], "__Host-refresh": anna.cookies["__Host-refresh"]}
    answer = me(twin(new_client, mixed))
    assert answer.json["id"] == "anna"
    assert len(answer.raw["cookies"]) == 2

    other = new_client().sign_in_as("anna")  # the same person on another device
    mixed["__Host-access"] = other.cookies["__Host-access"]
    mixed["__Host-refresh"] = bo.cookies["__Host-refresh"]
    assert me(twin(new_client, mixed)).json["id"] == "bo"


def test_the_access_cookie_alone_works_until_it_ends(anna, clock):
    del anna.cookies["__Host-refresh"]
    assert me(anna).status == 200
    clock.now += 15 * 60
    assert me(anna).status == 401


def test_a_wrong_access_secret_gets_nobody_in(anna, new_client):
    user_id, session_id, _ = anna.cookies["__Host-access"].split(".")
    forged = {"__Host-access": f"{user_id}.{session_id}.{'x' * 43}"}
    assert me(twin(new_client, forged)).status == 401
    assert me(anna).status == 200


@pytest.mark.parametrize(
    "value",
    [
        "",
        "x",
        "anna",
        f"anna.{'s' * 22}",
        f"anna.{'s' * 21}.{'x' * 43}",
        f"anna.{'s' * 22}.{'x' * 44}",
        f"an#na.{'s' * 22}.{'x' * 43}",
        f".{'s' * 22}.{'x' * 43}",
        f"{'a' * 65}.{'s' * 22}.{'x' * 43}",
        f"anna.{'s' * 22}.{'x' * 43}\n",
    ],
)
def test_malformed_cookies_cause_no_read(client, store, monkeypatch, value):
    def read(*args):
        raise AssertionError("no read expected")

    for name in ("get", "get_many", "query"):
        monkeypatch.setattr(store, name, read)
    for names in (["access"], ["refresh"], ["access", "refresh"]):
        client.cookies = {f"__Host-{name}": value for name in names}
        assert me(client).status == 401


def test_errors_also_carry_the_renewed_cookies(anna, clock, store, monkeypatch):
    def renewed(status, answer):
        assert (answer.status, len(answer.raw["cookies"])) == (status, 2)

    clock.now += 16 * 60
    renewed(400, me(anna, body={"name": ""}))
    clock.now += 16 * 60
    renewed(403, anna.get("/api/people"))

    def broken(user):
        raise ValueError

    monkeypatch.setattr(auth, "me_json", broken)
    clock.now += 16 * 60
    renewed(500, me(anna))


@pytest.mark.parametrize(
    ("method", "path"),
    [("POST", "/api/auth/logout"), ("POST", "/api/auth/logout-all"), ("DELETE", "/api/me")],
)
def test_leaving_clears_both_cookies_and_wins_over_renewal(anna, clock, new_client, store, method, path):
    clock.now += 16 * 60
    before = dict(anna.cookies)
    answer = anna.request(method, path, {})
    assert answer.status == 204
    assert answer.raw["cookies"] == [f"__Host-{n}=; {FLAGS.format(0)}" for n in ("access", "refresh")]
    assert anna.cookies == {}
    assert store.query("U#anna", "S#") == []
    assert me(twin(new_client, before)).status == 401


def test_signing_out_works_with_the_access_cookie_alone(anna, store):
    del anna.cookies["__Host-refresh"]
    assert anna.post("/api/auth/logout").status == 204
    assert store.query("U#anna", "S#") == []


def test_pausing_locks_out_at_once(anna, new_client, store):
    add_user(store, "boss", "owner")
    config.use(owner_email="boss@example.com", gmail_user="", gmail_password="")
    boss = new_client().sign_in_as("boss")
    assert boss.put("/api/people/anna", {"status": "disabled"}).status == 200
    answer = me(anna)
    assert (answer.status, answer.raw["cookies"]) == (401, [])


def test_another_origin_renews_nothing(anna, clock, store):
    clock.now += 16 * 60
    before = session(store)
    answer = me(anna, headers={"origin": "https://evil.test"})
    assert (answer.status, answer.raw["cookies"]) == (403, [])
    assert session(store) == before


def test_the_old_cookie_no_longer_works(client, store):
    add_user(store)
    token = "x" * 43
    old = {"pk": f"S#{http.hash_token(token)}", "sk": "SESSION", "user_id": "anna"}
    store.put(old | {"created": int(time.time()), "ttl": int(time.time()) + DAY})
    client.cookies["__Host-session"] = token
    answer = me(client)
    assert (answer.status, answer.raw["cookies"]) == (401, [])


def test_signing_in_ends_the_session_the_browser_had(anna, new_client, outbox, store):
    late = twin(new_client, anna.cookies)
    bo = {"email": "bo@example.com"}
    assert anna.post("/api/auth/code", bo).status == 204
    code = re.search(r"\b\d{6}\b", outbox[-1]["Subject"]).group()
    assert anna.post("/api/auth/verify", bo | {"code": code}).status == 200
    assert me(anna).json["email"] == "bo@example.com"
    assert store.query("U#anna", "S#") == []
    assert me(late).status == 401


def test_a_database_that_does_not_answer_signs_nobody_out(anna, store, monkeypatch):
    def broken(keys):
        raise RuntimeError("get_many did not finish")

    with monkeypatch.context() as patch:
        patch.setattr(store, "get_many", broken)
        answer = me(anna)
    assert (answer.status, answer.raw["cookies"]) == (500, [])
    assert me(anna).status == 200


def test_the_log_holds_no_token_hash_or_id(anna, clock, capsys):
    old = dict(anna.cookies)
    clock.now += 16 * 60
    me(anna)
    anna.post("/api/auth/logout")
    log = capsys.readouterr().out
    assert log
    for value in old.values():
        for part in value.split("."):
            assert part not in log and http.hash_token(part) not in log


def test_the_local_server_uses_plain_names(anna, monkeypatch):
    monkeypatch.setattr(http.config, "DEV", True)
    assert [c.split("=")[0] for c in http.start_session("anna")] == ["access", "refresh"]
    assert not any("Secure" in c or "Expires" in c for c in http.start_session("anna"))


def test_a_copied_sign_in_gets_a_session_of_its_own(anna, clock, new_client, store):
    app = twin(new_client, anna.cookies)  # what an iPhone does when Kolla is put on the home screen
    assert app.post("/api/auth/separate").status == 204
    assert len(store.query("U#anna", "S#")) == 2
    for _ in range(3):
        clock.now += 16 * 60
        assert me(app).status == me(anna).status == 200
    app.post("/api/auth/logout")
    assert me(anna).status == 200


def test_the_copy_can_be_renewed_and_separated_in_one_request(anna, clock, new_client):
    app = twin(new_client, refresh_only(anna.cookies))
    clock.now += 16 * 60
    assert app.post("/api/auth/separate").status == 204
    clock.now += 16 * 60
    assert me(app).status == me(anna).status == 200


def test_a_short_access_cookie_cannot_make_a_long_session(anna, new_client, store):
    user_id, session_id, _ = anna.cookies["__Host-refresh"].split(".")
    for refresh in ({}, {"__Host-refresh": f"{user_id}.{session_id}.{'x' * 43}"}):
        thief = twin(new_client, {"__Host-access": anna.cookies["__Host-access"]} | refresh)
        answer = thief.post("/api/auth/separate")
        assert (answer.status, answer.json["error"], answer.raw["cookies"]) == (409, "not_renewable", [])
    assert len(store.query("U#anna", "S#")) == 1
    assert new_client().post("/api/auth/separate").status == 401
