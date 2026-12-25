import base64
import time

import pytest

from app import auth, waiting
from app.http import hash_token
from app.main import handler

COFFEE = {"from": "tap", "title": "Espresso House", "text": "25,00 kr"}
BOUGHT = {"name": "Espresso House", "category": "food", "service": None, "date": "2026-05-02", "amount": 2500}
BACK = COFFEE | {"date": "2026-05-02", "at": 0}
OWNER_ID = "olle"


@pytest.fixture
def clock(monkeypatch):
    """Time stands still in the middle of the next minute, and moves when a test says so."""

    class Clock:
        now = time.time() // 60 * 60 + 90

    monkeypatch.setattr(time, "time", lambda: Clock.now)
    return Clock


@pytest.fixture
def sign_in(store, new_client):
    def sign_in(user_id: str):
        email = "owner@example.com" if user_id == OWNER_ID else f"{user_id}@example.com"
        profile = {"id": user_id, "email": email, "name": user_id, "created": "2026-01-01T10:00:00+00:00"}
        profile |= {"role": "owner" if user_id == OWNER_ID else "user", "lang": "sv", "status": "active"}
        store.put({"pk": f"U#{user_id}", "sk": "PROFILE"} | profile)
        return new_client().sign_in_as(user_id)

    return sign_in


@pytest.fixture
def anna(sign_in):
    return sign_in("anna")


@pytest.fixture
def key(anna) -> str:
    return anna.post("/api/waiting/key").json["key"]


@pytest.fixture
def pay(new_client):
    """The phone: no cookies and no Origin, only the key."""

    def pay(key: str, sent: dict = COFFEE):
        headers = {"x-kolla-key": key, "origin": ""}
        text = f"{sent['title']}\n{sent['text']}"
        return new_client().request("POST", f"/api/waiting?from={sent['from']}", headers=headers, text=text)

    return pay


def waits(browser) -> list[dict]:
    return browser.get("/api/state").json["waiting"]


def test_a_payment_waits_for_that_person_and_nobody_else(anna, key, pay, sign_in, clock):
    bo = sign_in("bo")
    answer = pay(key)
    assert (answer.status, answer.json, answer.raw["cookies"]) == (200, {}, [])
    (item,) = waits(anna)
    assert item.items() >= COFFEE.items()
    assert item.keys() == {"id", "from", "title", "text", "date", "at"}
    assert item["at"] == int(clock.now)
    assert waits(bo) == []

    bo.delete(f"/api/waiting/{item['id']}")
    bo.post("/api/purchases", BOUGHT | {"id": item["id"]})
    assert waits(anna) == [item]


def test_the_phone_sends_bytes_as_a_file(anna, key):
    body = 'Kafé "Åäö"\n25,00 kr'.encode()
    event = {
        "rawPath": "/api/waiting",
        "queryStringParameters": {"from": "tap"},
        "headers": {"x-kolla-key": key},
        "requestContext": {"http": {"method": "POST"}},
        "body": base64.b64encode(body).decode(),
        "isBase64Encoded": True,
    }
    assert handler(event)["statusCode"] == 200
    assert waits(anna)[0]["title"] == 'Kafé "Åäö"'


def test_a_payment_without_a_shop_keeps_its_amount(anna, key, pay):
    pay(key, COFFEE | {"title": ""})
    assert (waits(anna)[0]["title"], waits(anna)[0]["text"]) == ("", "25,00 kr")


def test_bytes_that_are_no_text_do_not_stop_a_payment(anna, key):
    event = {
        "rawPath": "/api/waiting",
        "queryStringParameters": {"from": "tap"},
        "headers": {"x-kolla-key": key},
        "requestContext": {"http": {"method": "POST"}},
        "body": base64.b64encode(b"Caf\xe9\n25 kr").decode(),
        "isBase64Encoded": True,
    }
    assert handler(event)["statusCode"] == 200
    assert waits(anna)[0]["text"] == "25 kr"


def test_the_key_opens_nothing_else(key, store, new_client):
    phone, sent = new_client(), {"headers": {"x-kolla-key": key}}
    before = store.query("U#anna")
    refused = [
        phone.get("/api/state", **sent),
        phone.get("/api/people", **sent),
        phone.post("/api/purchases", BOUGHT, **sent),
        phone.post("/api/waiting/key", **sent),
        phone.delete("/api/waiting/key", **sent),
        phone.delete("/api/waiting/0123456789abcdef", **sent),
        phone.put("/api/waiting/0123456789abcdef", BACK, **sent),
        phone.delete("/api/me", **sent),
    ]
    assert [answer.status for answer in refused] == [401] * len(refused)
    assert store.query("U#anna") == before


def test_only_the_key_opens_the_way_in(anna, key, pay, sign_in, store):
    sign_in("bo")
    secret = key.split(".")[1]
    assert anna.post("/api/waiting", COFFEE).json == {"error": "no_key"}  # signed in, but without a key
    for wrong in (
        f"kolla_bo.{secret}",
        f"kolla_nobody.{secret}",
        f"kolla_anna.{'x' * 43}",
        f"kolla_anna.{hash_token(secret)[:43]}",
        f"kolla_anna.{secret}\n",
        f"Bearer {key}",
        "kolla_anna",
    ):
        answer = pay(wrong)
        assert (answer.status, answer.json) == (401, {"error": "bad_key"}), wrong
    assert store.query("U#anna", "WAIT#") == store.query("U#bo", "WAIT") == []


def test_other_calls_still_need_the_origin(anna, key):
    other_site = {"headers": {"origin": "https://evil.example", "x-kolla-key": key}}
    for answer in (
        anna.post("/api/waiting/key", **other_site),
        anna.delete("/api/waiting/key", **other_site),
        anna.delete("/api/waiting/0123456789abcdef", **other_site),
        anna.put("/api/waiting/0123456789abcdef", BACK, **other_site),
    ):
        assert (answer.status, answer.json) == (403, {"error": "bad_origin"})


def test_the_phone_is_off_then_new_then_on(anna, pay):
    phone = lambda: anna.get("/api/state").json["phone"]  # noqa: E731
    assert phone() == "off"
    key = anna.post("/api/waiting/key").json["key"]
    assert phone() == "new"
    assert pay(key, {"from": "tap", "title": " ", "text": ""}).json == {}  # a try without a payment
    assert phone() == "on"
    assert waits(anna) == []
    assert anna.delete("/api/waiting/key").status == 204
    assert phone() == "off"
    assert pay(key).status == 401


def test_a_new_key_ends_the_old_one(anna, key, pay):
    new = anna.post("/api/waiting/key").json["key"]
    assert pay(key).status == 401
    assert anna.get("/api/state").json["phone"] == "new"
    assert pay(new).status == 200


def test_a_call_with_the_old_key_does_not_mark_the_new_one_as_used(anna, key, pay, monkeypatch):
    limit = waiting._limit

    def replaced_now(*args):
        monkeypatch.setattr(waiting, "_limit", limit)
        anna.post("/api/waiting/key")

    monkeypatch.setattr(waiting, "_limit", replaced_now)
    pay(key)
    assert anna.get("/api/state").json["phone"] == "new"


def test_signing_out_everywhere_ends_the_key(anna, key, pay, sign_in):
    anna.post("/api/auth/logout-all")
    assert pay(key).status == 401


def test_a_key_made_while_signing_out_everywhere_is_dead(anna, pay, monkeypatch, clock):
    limit = waiting._limit

    def signed_out_now(*args):
        monkeypatch.setattr(waiting, "_limit", limit)
        anna.post("/api/auth/logout-all")
        clock.now += 5

    monkeypatch.setattr(waiting, "_limit", signed_out_now)
    assert pay(anna.post("/api/waiting/key").json["key"]).status == 401


def test_being_turned_off_ends_the_key_for_good(anna, key, pay, sign_in, new_client, clock):
    owner = sign_in(OWNER_ID)
    assert owner.put("/api/people/anna", {"status": "disabled"}).status == 200
    assert pay(key).status == 401
    owner.put("/api/people/anna", {"status": "active"})
    assert pay(key).status == 401
    clock.now += 5
    assert new_client().sign_in_as("anna").get("/api/state").json["phone"] == "off"


def test_a_deleted_account_leaves_nothing(anna, key, pay, store):
    pay(key)
    assert anna.delete("/api/me").status == 204
    assert store.query("U#anna") == []
    assert pay(key).status == 401


@pytest.mark.parametrize("sk", ["WAIT#", "WAITKEY"])
def test_deleting_the_account_at_the_same_moment_leaves_nothing(anna, key, pay, store, monkeypatch, sk):
    put = store.put

    def deleted_first(item, **kw):
        if item["sk"].startswith(sk):
            monkeypatch.setattr(store, "put", put)
            auth.delete_user(store, store.get("U#anna", "PROFILE"))
        return put(item, **kw)

    monkeypatch.setattr(store, "put", deleted_first)
    answer = pay(key) if sk == "WAIT#" else anna.post("/api/waiting/key")
    assert answer.status == 401
    assert store.query("U#anna") == []


def test_only_the_hash_is_saved_and_nothing_personal_is_logged(anna, key, pay, store, capsys):
    pay(key)
    pay(key, COFFEE | {"from": "Hemligt"})
    pay(key + "x")
    secret = key.split(".")[1]
    assert store.get("U#anna", "WAITKEY")["hash"] == hash_token(secret)
    assert secret not in str(store.query("U#anna"))
    assert "hash" not in anna.get("/api/state").raw["body"]
    printed = capsys.readouterr().out
    assert '"route":"/api/waiting"' in printed
    for private in (secret, "anna", "Espresso", "25,00", "Hemligt"):
        assert private not in printed


def test_the_same_payment_twice_within_a_minute_is_one(anna, key, pay, clock):
    pay(key)
    clock.now += 59  # also when the clock has reached the next minute
    pay(key)
    assert len(waits(anna)) == 1
    pay(key, COFFEE | {"text": "30,00 kr"})
    clock.now += 1
    pay(key)
    assert [item["text"] for item in waits(anna)] == ["25,00 kr", "30,00 kr", "25,00 kr"]  # newest first


def test_the_same_payment_twice_at_the_same_moment_is_one(anna, key, pay, store, monkeypatch, clock):
    with monkeypatch.context() as patch:
        patch.setattr(store, "query", lambda *args: [])  # neither call sees the other
        pay(key)
        pay(key)
    assert len(store.query("U#anna", "WAIT#")) == 1


def test_no_more_than_fifty_wait(anna, key, pay):
    for amount in range(50):
        assert pay(key, COFFEE | {"text": f"{amount} kr"}).status == 200
    assert pay(key, COFFEE | {"text": "50 kr"}).json == {"error": "too_many_items"}
    assert pay(key, COFFEE | {"text": "49 kr"}).status == 200  # there already
    assert len(waits(anna)) == 50


def test_sixty_calls_an_hour_and_ten_keys_a_day(anna, key, pay):
    assert [pay(key).status for _ in range(61)] == [200] * 60 + [429]
    assert [anna.post("/api/waiting/key").status for _ in range(10)] == [200] * 9 + [429]


def test_a_payment_waits_for_thirty_days(anna, key, pay, store, clock):
    pay(key)
    clock.now += 30 * 86400 - 1
    assert len(store.query("U#anna", "WAIT#")) == 1
    clock.now += 1
    assert store.query("U#anna", "WAIT#") == []


def test_text_is_cleaned_and_cut_but_not_refused(anna, key, pay):
    title = "  ICA\t \u202eMaxi\x00 \ud800 " + "x" * 200
    assert (
        pay(key, {"from": "bank", "title": title, "text": "Köp\r\n\n 25\xa0kr  \n" + "y" * 9000}).status
        == 200
    )
    (item,) = waits(anna)
    assert item["title"].startswith("ICA Maxi x")
    assert item["text"].startswith("Köp\n25 kr\nyyy")
    assert (len(item["title"]), len(item["text"])) == (120, 400)


@pytest.mark.parametrize("path", ["/api/waiting", "/api/waiting?from=sms"])
def test_a_payment_from_something_else_is_refused(anna, key, new_client, path):
    answer = new_client().request("POST", path, headers={"x-kolla-key": key}, text="Kiosk\n25 kr")
    assert (answer.status, answer.json) == (400, {"error": "bad_from"})
    assert waits(anna) == []


@pytest.mark.parametrize(
    ("title", "text"),
    [
        ("SEB", "Din engångskod är 482913. Gäller köp på 499 kr hos Webhallen"),
        ("Din kod", "482913"),
        ("Bank", "Your one-time code is 482913"),
        ("Bank", "Verification code: 482913"),
        ("Bank", "Your one time code: 482913"),
        ("Bank", "Your code is 482 913"),
        ("Bank", "482913 is your code"),
        ("SEB", "Ange koden 482913 för att godkänna köp på 499 kr hos IKEA"),
        ("SEB", "Koden är 4829"),
        ("SEB", "Inloggningskod: 482913"),
        ("SEB", "Engångslösenord 482913"),
    ],
)
def test_a_code_from_the_bank_is_not_saved(anna, key, pay, title, text):
    assert pay(key, {"from": "bank", "title": title, "text": text}).json == {}
    assert waits(anna) == []


@pytest.mark.parametrize(
    "text",
    [
        "Paid 1299 kr at Dress Code",
        "Dress Code 1299 kr",
        "Köp hos DRESS CODE 4512 STOCKHOLM 299 kr",
        "Rabattkod 1 299 kr",
        "Rabattkod 1299,50 SEK",
        "Köp 1299 kr hos Kodak",
        "Betalat med kod 2026-12-25",
        "Köp hos Kvarterets Kafé 45 kr",
        "Köp hos Balance Yoga 250 kr",
    ],
)
def test_a_payment_that_only_looks_like_a_code_or_a_balance_is_kept_whole(anna, key, pay, text):
    pay(key, {"from": "bank", "title": "Bank", "text": text})
    assert [item["text"] for item in waits(anna)] == [text]


@pytest.mark.parametrize(
    ("text", "saved"),
    [
        ("Köp hos WILLYS OREBRO -312,40 kr. Saldo: 4 210,00 kr", "Köp hos WILLYS OREBRO -312,40 kr. Saldo"),
        ("Paid 99 kr at MyWay SEK Balance: 7 737,42 kr", "Paid 99 kr at MyWay SEK Balance"),
        ("Paid 20 € (212,51 kr) SEK Balance: SEK5,559.43", "Paid 20 € (212,51 kr) SEK Balance"),
        ("Tillgängligt belopp är nu -1 234,50 SEK. Köp 25 kr", "Tillgängligt. Köp 25 kr"),
        ("Disponibelt\n500 kr\nICA 25 kr", "Disponibelt\nICA 25 kr"),
        ("Saldot efter köpet 500:-", "Saldot"),
        ("Köp 25 kr. Saldo: 1 500 kronor", "Köp 25 kr. Saldo"),
        ("Paid 99 kr. Balance after purchase: EUR 1,234.00", "Paid 99 kr. Balance"),
        ("Köp 25 kr. Kvar på kontot: 1 500 kr", "Köp 25 kr. Kvar"),
        ("Paid 99 kr. Available: €500", "Paid 99 kr. Available"),
        ("Saldo på kontot: köp 25 kr", "Saldo på kontot: köp 25 kr"),  # not straight after
        ("NEW BALANCE 899 kr", "NEW BALANCE 899 kr"),  # a shop
    ],
)
def test_the_balance_is_taken_out(anna, key, pay, text, saved):
    pay(key, {"from": "bank", "title": "Bank", "text": text})
    assert waits(anna)[0]["text"] == saved


def test_adding_the_purchase_ends_the_waiting(anna, key, pay):
    pay(key)
    pay(key, COFFEE | {"text": "30,00 kr"})
    first = next(item for item in waits(anna) if item["text"] == "25,00 kr")
    for _ in range(2):  # again when the answer was lost
        assert anna.post("/api/purchases", BOUGHT | {"id": first["id"]}).status == 200
    state = anna.get("/api/state?year=2026").json
    assert [purchase["id"] for purchase in state["purchases"]] == [first["id"]]
    assert [item["text"] for item in state["waiting"]] == ["30,00 kr"]


def test_a_purchase_that_is_refused_keeps_the_waiting(anna, key, pay):
    pay(key)
    (item,) = waits(anna)
    assert anna.post("/api/purchases", BOUGHT | {"id": item["id"], "amount": 0}).status == 400
    assert waits(anna) == [item]


def test_not_mine(anna, key, pay):
    pay(key)
    path = f"/api/waiting/{waits(anna)[0]['id']}"
    assert [anna.delete(path).status for _ in range(2)] == [204, 204]
    assert waits(anna) == []
    assert anna.get("/api/state").json["phone"] == "on"  # the key stays


def test_undo_puts_a_payment_back_as_it_was(anna, key, pay, store, clock):
    pay(key)
    (item,) = waits(anna)
    path, before = f"/api/waiting/{item['id']}", store.query("U#anna", "WAIT#")
    clock.now += 5
    for _ in range(2):  # added, put back, and added again
        anna.post("/api/purchases", BOUGHT | {"id": item["id"]})
        assert waits(anna) == []
        assert [anna.put(path, item).status for _ in range(2)] == [204, 204]
        anna.delete(f"/api/purchases/{item['id']}")
        assert store.query("U#anna", "WAIT#") == before  # also the day it goes away
    anna.delete(path)
    assert anna.put(path, item).status == 204
    assert waits(anna) == [item]


def test_undo_does_not_take_the_amount_for_a_balance(anna, key, pay):
    pay(key, {"from": "bank", "title": "Bank", "text": "Saldo: 900 kr\n25 kr ICA"})
    (item,) = waits(anna)
    anna.put(f"/api/waiting/{item['id']}", item)
    assert waits(anna) == [item]
    assert "25 kr" in item["text"]


def test_only_the_person_puts_a_payment_back(anna, key, pay, sign_in):
    pay(key)
    (item,) = waits(anna)
    bo = sign_in("bo")
    bo.put(f"/api/waiting/{item['id']}", item | {"title": "Kiosk"})
    assert waits(anna) == [item]
    assert [other["title"] for other in waits(bo)] == ["Kiosk"]


@pytest.mark.parametrize(
    ("change", "error"),
    [
        ({"from": "sms"}, "bad_from"),
        ({"title": None}, "bad_text"),
        ({"text": 25}, "bad_text"),
        ({"title": " ", "text": ""}, "bad_text"),
        ({"from": "bank", "text": "Din kod 482913"}, "bad_text"),
        ({"date": "2026-02-30"}, "bad_date"),
        ({"at": None}, "bad_at"),
        ({"at": True}, "bad_at"),
        ({"at": 1.5}, "bad_at"),
        ({"ahead": 1}, "bad_at"),
        ({"ahead": -30 * 86400}, "bad_at"),
    ],
)
def test_what_is_put_back_is_checked(anna, clock, change, error):
    now = int(clock.now)
    sent = BACK | {"at": now + change.get("ahead", 0)} | change
    answer = anna.put("/api/waiting/0123456789abcdef", sent)
    assert (answer.status, answer.json) == (400, {"error": error})
    assert waits(anna) == []


def test_what_is_put_back_has_an_id_of_ours_and_is_cleaned(anna, clock):
    sent = BACK | {
        "at": int(clock.now),
        "title": " ICA\x00  Maxi " + "x" * 200,
        "text": "y" * 900,
        "pk": "U#bo",
    }
    for wrong in ("x", "0123456789ABCDEF", "0123456789abcdef0"):
        assert anna.put(f"/api/waiting/{wrong}", sent).json == {"error": "bad_id"}
    assert anna.put("/api/waiting/0123456789abcdef", sent).status == 204
    (item,) = waits(anna)
    assert item["title"].startswith("ICA Maxi x")
    assert (len(item["title"]), len(item["text"])) == (120, 400)


def test_no_more_than_fifty_wait_after_an_undo(anna, clock):
    sent = BACK | {"at": int(clock.now)}
    answers = [anna.put(f"/api/waiting/{n:016x}", sent).status for n in range(51)]
    assert answers == [204] * 50 + [409]
    assert anna.put(f"/api/waiting/{0:016x}", sent).status == 204  # there already
    assert [anna.put(f"/api/waiting/{0:016x}", sent).status for _ in range(9)] == [204] * 8 + [429]


@pytest.mark.parametrize("filler", [":-", "€", "1 ", "1.", "din kod ", "kod: 123 ", "är konto ", "\u202e"])
def test_a_text_made_to_be_slow_is_put_back_at_once(anna, clock, filler):
    text = "kvar " + filler * (60_000 // len(filler.encode()))
    start = time.perf_counter()
    anna.put("/api/waiting/0123456789abcdef", BACK | {"from": "bank", "at": int(clock.now), "text": text})
    assert time.perf_counter() - start < 1


def test_a_waiting_payment_is_not_in_the_totals(anna, key, pay):
    before = anna.get("/api/state").json["overview"]
    pay(key)
    assert anna.get("/api/state").json["overview"] == before


@pytest.mark.parametrize(
    "filler", [":-", "€", "kr ", "är konto ", "efter köp ", "1 ", "1.", "din kod ", "kod: 123 "]
)
def test_a_text_made_to_be_slow_is_read_at_once(key, pay, filler):
    start = time.perf_counter()
    text = "kvar " + filler * (60_000 // len(filler.encode()))
    assert pay(key, {"from": "bank", "title": "Bank", "text": text}).status == 200
    assert time.perf_counter() - start < 1
