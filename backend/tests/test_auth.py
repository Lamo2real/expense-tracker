import hashlib
import json
import re
import smtplib
import struct
import time
from concurrent.futures import ThreadPoolExecutor

import cbor2
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url

from app import auth, config, counts, mail
from app.http import ApiError, hash_token
from app.store import USERS

HOST = "kolla.test"
OWNER = "owner@example.com"
ANNA = "anna@example.com"


def add_user(store, status="active", user_id="anna", email=ANNA):
    user = {
        "pk": f"U#{user_id}",
        "sk": "PROFILE",
        "gsi1pk": USERS,
        "gsi1sk": user_id,
        "id": user_id,
        "email": email,
        "name": "Anna",
        "role": "user",
        "lang": "en",
        "status": status,
        "created": "2026-01-01",
    }
    store.put(user)
    store.put({"pk": f"EMAIL#{email}", "sk": "USER", "user_id": user_id})
    return user


def ask_code(client, outbox, email=ANNA):
    assert client.post("/api/auth/code", {"email": email}).status == 204
    return re.search(r"\b\d{6}\b", outbox[-1]["Subject"]).group()


def sign_in(client, outbox, email=ANNA):
    answer = client.post("/api/auth/verify", {"email": email, "code": ask_code(client, outbox, email)})
    assert answer.status == 200
    return answer


def signed_in(client):
    return client.put("/api/me", {}).status == 200


def wrong(code):
    return f"{(int(code) + 1) % 10**6:06}"


def test_new_person_keeps_the_language_of_the_sign_in_page(client, outbox):
    login = {"email": ANNA, "lang": "en"}
    assert client.post("/api/auth/code", login).status == 204
    code = re.search(r"\b\d{6}\b", outbox[-1]["Subject"]).group()
    assert "code" in outbox[-1]["Subject"].lower()
    assert client.post("/api/auth/verify", login | {"code": code}).json["lang"] == "en"


def test_first_code_creates_one_owner(client, new_client, outbox, store):
    first = sign_in(client, outbox, OWNER.upper()).json
    assert (first["role"], first["email"]) == ("owner", OWNER)
    assert sign_in(new_client(), outbox, OWNER).json["id"] == first["id"]
    assert len(store.query_users()) == 1
    assert client.delete("/api/me").status == 403


def test_anyone_can_join_with_a_code(client, new_client, outbox, store):
    new = sign_in(client, outbox).json
    assert (new["role"], new["name"], new["onboarded"]) == ("user", "", False)
    assert signed_in(client)
    assert sign_in(new_client(), outbox).json["id"] == new["id"]
    assert client.get("/api/people").status == 403


def test_two_first_sign_ins_at_once_make_one_user(store):
    with ThreadPoolExecutor(8) as pool:
        ids = {user["id"] for user in pool.map(auth._create_user, [ANNA] * 8)}
    assert len(ids) == len(store.query_users()) == 1


def test_code_uses_up_the_invite(client, new_client, outbox, store):
    token = auth.new_invite(store, add_user(store, "invited"))
    assert sign_in(client, outbox).json["id"] == "anna"
    assert store.get("U#anna", "PROFILE")["status"] == "active"
    assert new_client().post("/api/invite/accept", {"token": token, "name": "Eve"}).status == 400


def test_sign_ups_cannot_use_up_the_mails_of_others(client, outbox, store, monkeypatch):
    add_user(store)
    monkeypatch.setattr(auth, "MAX_MAILS_NEW", 1)
    for email in ("new@example.com", "bo@example.com", ANNA, OWNER):
        assert client.post("/api/auth/code", {"email": email}).status == 204
    assert [message["To"] for message in outbox] == ["new@example.com", ANNA, OWNER]


def ask_from(client, network, email=ANNA):
    return client.post(
        "/api/auth/code", {"email": email}, headers={"x-app-ip": f"198.51.100.{network}"}
    ).status


def test_one_network_gets_few_mails_a_day(client, store):
    asked = []
    for n in range(31):
        store.delete(f"RATE#{hash_token('code-ip#198.51.100.1')}", "RATE")  # an hour later
        asked.append(ask_from(client, 1, f"x{n}@example.com"))
    assert asked == [204] * 30 + [429]


def test_strangers_cannot_lock_someone_out(client, new_client, outbox, store):
    add_user(store)
    sign_in(client, outbox)
    code = ask_code(client, outbox)
    assert [ask_from(new_client(), 1) for _ in range(6)][-1] == 429
    assert client.post("/api/auth/code", {"email": ANNA}).status == 204

    for network in range(2, 9):  # many networks use up what all strangers share
        for _ in range(5):
            ask_from(new_client(), network)
    assert ask_from(new_client(), 9) == 429
    assert client.post("/api/auth/verify", {"email": ANNA, "code": ask_code(client, outbox)}).status == 200
    assert client.post("/api/auth/verify", {"email": ANNA, "code": code}).status == 400


def test_the_last_three_codes_work_and_share_their_guesses(client, outbox, store):
    codes = [ask_code(client, outbox) for _ in range(4)]
    me = client.cookies["__Host-code"]
    (kept,) = store.query(f"CODE#{ANNA}")
    assert not auth._use_code(ANNA, codes[0], me)
    assert auth._use_code(ANNA, codes[1], me)

    store.put(kept | {"attempts": 4})
    auth._add_code(ANNA, "111111", me)
    assert store.query(f"CODE#{ANNA}")[0]["attempts"] == 4
    assert not auth._use_code(ANNA, "222222", me)
    assert not auth._use_code(ANNA, "111111", me)
    auth._add_code(ANNA, "333333", me)  # after too many guesses only the new code counts
    assert not auth._use_code(ANNA, "111111", me)
    assert auth._use_code(ANNA, "333333", me)


def test_a_code_works_only_in_the_browser_that_asked(client, new_client, outbox):
    code = ask_code(client, outbox)
    stranger = new_client()
    ask_code(stranger, outbox)
    for browser in (stranger, new_client()):
        for _ in range(6):
            assert browser.post("/api/auth/verify", {"email": ANNA, "code": code}).status == 400
    answer = client.post("/api/auth/verify", {"email": ANNA, "code": code})
    assert answer.status == 200
    assert "__Host-code" not in client.cookies


def test_one_ipv6_line_counts_as_one_network(client, outbox):
    def ask(n, line="2001:db8:0:1"):
        ip = {"x-app-ip": f"{line}{n:02x}::1"}
        return client.post("/api/auth/code", {"email": f"x{n}@example.com"}, headers=ip).status

    assert [ask(n) for n in range(21)] == [204] * 20 + [429]
    assert ask(22, "2001:db8:0:2") == 204


def test_strangers_cannot_use_up_the_mails_of_people_at_home(client, outbox, store, monkeypatch, capsys):
    monkeypatch.setattr(auth, "MAX_MAILS_AWAY", 2)  # the first sign-in is one
    add_user(store)
    add_user(store, user_id="bo", email="bo@example.com")
    sign_in(client, outbox)
    outbox.clear()
    assert ask_from(client, 1, "bo@example.com") == 204
    assert "mail failed" not in capsys.readouterr().out
    assert ask_from(client, 2, "bo@example.com") == 204
    assert "mail failed: no away mails left today" in capsys.readouterr().out
    assert [month["mail"] for month in store.query("STATS", "MONTH#")] == [1]
    ask_code(client, outbox)
    assert [message["To"] for message in outbox] == ["bo@example.com", ANNA]


def test_rate_limits_keep_no_address(client, store):
    client.post("/api/auth/code", {"email": ANNA})
    rates = [pk for pk, _ in store._items if pk.startswith("RATE#")]
    assert rates and all(re.fullmatch(r"RATE#[0-9a-f]{64}", pk) for pk in rates)


def test_many_calls_at_once_are_all_counted():
    def call(_):
        try:
            auth._limit("x", 20, 60)
        except ApiError:
            return False
        return True

    with ThreadPoolExecutor(30) as pool:
        assert sum(pool.map(call, range(30))) == 20


def test_the_setting_decides_who_the_owner_is(client, new_client, outbox, store):
    mail_settings = {"gmail_user": "sender@example.com", "gmail_password": "x"}
    config.use(owner_email=ANNA, **mail_settings)  # a typing mistake
    typo = new_client()
    assert sign_in(typo, outbox).json["role"] == "owner"
    first = sign_in(client, outbox, OWNER).json
    assert first["role"] == "user"

    config.use(owner_email=OWNER, **mail_settings)
    again = sign_in(client, outbox, OWNER).json
    assert (again["id"], again["role"]) == (first["id"], "owner")
    assert client.get("/api/people").status == 200
    assert typo.get("/api/people").status == 403


@pytest.mark.parametrize(
    "email", ["a..b@example.com", ".a@example.com", "a.@example.com", f"{'a' * 65}@b.se"]
)
def test_mistyped_addresses(client, email):
    assert client.post("/api/auth/code", {"email": email}).json == {"error": "bad_email"}


def test_first_dots_and_plus_are_fine(client, outbox):
    ask_code(client, outbox, "a.b+c@mail.example.com")


@pytest.mark.parametrize("password", ["unset", "l\u00f6senord"])
def test_before_mail_is_set_up_everyone_is_told_the_same(client, store, capsys, password):
    add_user(store)
    add_user(store, "disabled", "bo", "bo@example.com")
    for user in ("unset", "sender", ""):
        config.use(owner_email=OWNER, gmail_user=user, gmail_password=password)
        for email in (ANNA, "bo@example.com", "nobody@example.com"):
            answer = client.post("/api/auth/code", {"email": email})
            assert (answer.status, answer.json) == (502, {"error": "mail_failed"})
            assert "mail failed: not configured" in capsys.readouterr().out


def test_a_missing_mail_password_is_told_too(client):
    config.use(owner_email=OWNER, gmail_user="sender@example.com", gmail_password="unset")
    assert client.post("/api/auth/code", {"email": ANNA}).status == 502


def refuse_login(monkeypatch, code):
    def refuse(*_):
        raise smtplib.SMTPAuthenticationError(code, b"no")

    monkeypatch.setattr(config, "DEV", False)
    monkeypatch.setattr(smtplib.SMTP_SSL, "login", refuse)


@pytest.mark.parametrize("code", [534, 535])
def test_when_google_refuses_the_login_everyone_is_told_the_same(client, outbox, store, monkeypatch, code):
    add_user(store)
    add_user(store, "disabled", "bo", "bo@example.com")
    refuse_login(monkeypatch, code)
    # The one who finds out gets the usual answer: a disabled address would not have found out.
    assert client.post("/api/auth/code", {"email": ANNA}).status == 204
    for email in (ANNA, "bo@example.com", "nobody@example.com", OWNER):
        answer = client.post("/api/auth/code", {"email": email})
        assert (answer.status, answer.json) == (502, {"error": "mail_failed"})

    monkeypatch.setattr(smtplib.SMTP_SSL, "login", lambda *_: None)
    store.update("RATE#mail-login", "RATE", {"ttl": int(time.time()) - 1})  # five minutes later
    ask_code(client, outbox)


def test_a_login_that_fails_for_a_moment_stays_silent(client, store, monkeypatch):
    add_user(store)
    refuse_login(monkeypatch, 454)
    for _ in range(2):
        assert client.post("/api/auth/code", {"email": ANNA}).status == 204


@pytest.mark.parametrize("token", ["\ud800", "x" * 42, "x" * 43, {}, None])
def test_odd_invite_tokens(client, token):
    for path in ("peek", "accept"):
        answer = client.post(f"/api/invite/{path}", {"token": token, "name": "A"})
        assert (answer.status, answer.json) == (400, {"error": "invite_invalid"})


def test_joining_wins_over_a_new_invite_at_the_same_moment(store):
    person = add_user(store, "invited")
    store.update("U#anna", "PROFILE", auth._active())
    with pytest.raises(ApiError, match="not_invited"):
        auth.new_invite(store, person)
    assert not store.get("U#anna", "PROFILE").get("invite")
    assert not [pk for pk, _ in store._items if pk.startswith("INVITE#")]


@pytest.mark.parametrize(
    "name",
    [
        "\U0001f469\u200d\U0001f680 Mia",
        "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645",
        "\U0001fae9",
        "\U0001f1f8\U0001f1ea",
    ],
)
def test_names_from_every_keyboard(name):
    assert auth._name(name) == name


@pytest.mark.parametrize(
    "name", ["\u200b", "\u2060 \u200d", "\u3164", "a\x00b", "a\u202eb", "a\u2066b", "\ud800", "\u0301"]
)
def test_names_that_show_nothing_or_turn_text(name):
    with pytest.raises(ApiError, match="bad_name"):
        auth._name(name)


def test_a_link_to_a_profile_with_another_email_gives_no_session(client, outbox, store):
    add_user(store, "invited")
    store.put({"pk": "EMAIL#new@example.com", "sk": "USER", "user_id": "anna"})
    code = ask_code(client, outbox, "new@example.com")
    assert client.post("/api/auth/verify", {"email": "new@example.com", "code": code}).status == 400
    assert store.get("U#anna", "PROFILE")["status"] == "invited"


def test_code_works_once_and_not_after_five_wrong_guesses(client, outbox, store):
    add_user(store)
    code = ask_code(client, outbox)
    assert client.post("/api/auth/verify", {"email": ANNA, "code": code}).status == 200
    assert client.post("/api/auth/verify", {"email": ANNA, "code": code}).json == {"error": "wrong_code"}

    code = ask_code(client, outbox)
    for _ in range(5):
        assert client.post("/api/auth/verify", {"email": ANNA, "code": wrong(code)}).status == 400
    assert client.post("/api/auth/verify", {"email": ANNA, "code": code}).status == 400


def test_old_code_is_dead(client, outbox, store):
    add_user(store)
    code = ask_code(client, outbox)
    (item,) = store.query(f"CODE#{ANNA}")
    store.update(item["pk"], item["sk"], {"ttl": int(time.time()) - 1})
    assert client.post("/api/auth/verify", {"email": ANNA, "code": code}).status == 400


def test_answers_do_not_tell_who_has_an_account(client, outbox, store, monkeypatch):
    add_user(store)
    add_user(store, "disabled", "bo", "bo@example.com")

    def broken(*args):
        raise ApiError(502, "mail_failed")

    monkeypatch.setattr(mail, "send_code", broken)
    seen = []
    for email in (ANNA, "bo@example.com", "nobody@example.com"):
        asked = [client.post("/api/auth/code", {"email": email}).status for _ in range(6)]
        tried = client.post("/api/auth/verify", {"email": email, "code": "000000"})
        seen.append((asked, tried.status, tried.json))
    assert seen[0] == seen[1] == seen[2]
    assert seen[0][0] == [204] * 5 + [429]
    assert len(store.query_users()) == 2


def test_disabled_user_gets_no_code_or_session(client, outbox, store):
    user = add_user(store)
    code = ask_code(client, outbox)
    store.put(user | {"status": "disabled"})
    assert client.post("/api/auth/verify", {"email": ANNA, "code": code}).status == 400
    outbox.clear()
    assert client.post("/api/auth/code", {"email": ANNA}).status == 204
    assert outbox == []


@pytest.mark.parametrize("joined", [True, False])
def test_a_new_owner_who_was_turned_off_can_sign_in(client, outbox, store, joined):
    add_user(store, "disabled")
    store.update("U#anna", "PROFILE", {"joined": joined})
    config.use(owner_email=ANNA, gmail_user="sender@example.com", gmail_password="x")
    assert sign_in(client, outbox).json["role"] == "owner"
    assert client.get("/api/people").status == 200
    assert store.get("U#anna", "PROFILE")["joined"] is True


def test_a_new_owner_whose_deletion_was_cut_short_stays_off(client, outbox, store):
    add_user(store, "disabled")
    store.update("U#anna", "PROFILE", {"deleting": True})
    config.use(owner_email=ANNA, gmail_user="sender@example.com", gmail_password="x")
    code = ask_code(client, outbox)
    assert client.post("/api/auth/verify", {"email": ANNA, "code": code}).status == 400


def test_invite_works_once(client, new_client, store):
    person = add_user(store, "invited")
    old = auth.new_invite(store, person)
    token = auth.new_invite(store, person)
    assert client.post("/api/invite/peek", {"token": old}).json == {"error": "invite_invalid"}
    assert client.post("/api/invite/peek", {"token": token}).json == {
        "name": "Anna",
        "email": ANNA,
        "lang": "en",
    }
    assert client.post("/api/invite/accept", {"token": token, "name": " "}).status == 400

    assert client.post("/api/invite/accept", {"token": token, "name": "Anna  B"}).json["name"] == "Anna B"
    assert signed_in(client)
    assert new_client().post("/api/invite/accept", {"token": token, "name": "Eve"}).status == 400


def test_invite_expires_and_follows_the_email(client, store):
    person = add_user(store, "invited")
    token = auth.new_invite(store, person)
    store.update("U#anna", "PROFILE", {"email": "new@example.com"})
    assert client.post("/api/invite/peek", {"token": token}).status == 400

    token = auth.new_invite(store, person | {"email": "new@example.com"})
    assert client.post("/api/invite/peek", {"token": token}).status == 200
    store.update(f"INVITE#{hashlib.sha256(token.encode()).hexdigest()}", "INVITE", {"ttl": 1})
    assert client.post("/api/invite/accept", {"token": token, "name": "Anna"}).status == 400


def test_logout_and_revoke_end_sessions(client, new_client, outbox, store):
    add_user(store)
    other = new_client()
    sign_in(client, outbox)
    sign_in(other, outbox)
    kept = dict(client.cookies)
    assert client.post("/api/auth/logout").status == 204
    client.cookies = kept
    assert not signed_in(client)
    assert signed_in(other)
    auth.revoke_sessions(store, "anna")
    assert not signed_in(other)


def test_me_changes_only_allowed_fields(client, outbox, store):
    add_user(store)
    sign_in(client, outbox)
    me = client.put("/api/me", {"income": 3_000_000, "lang": "sv", "role": "owner", "id": "x"}).json
    assert (me["income"], me["lang"], me["role"], me["id"]) == (3_000_000, "sv", "user", "anna")
    for bad in (
        {"income": -1},
        {"income": True},
        {"income": 1.5},
        {"lang": "de"},
        {"name": ""},
        {"onboarded": 1},
    ):
        assert client.put("/api/me", bad).status == 400


def test_a_person_can_choose_not_to_be_counted(client, outbox, store):
    add_user(store)
    assert sign_in(client, outbox).json["counted"] is True
    assert client.put("/api/me", {"counted": False}).json["counted"] is False
    for bad in (0, None, "no"):
        assert client.put("/api/me", {"counted": bad}).json == {"error": "bad_counted"}
    assert store.get("U#anna", "PROFILE")["counted"] is False


def test_the_day_someone_joins_is_kept_but_never_shown(client, new_client, outbox, store):
    today = counts.today().isoformat()
    new = sign_in(client, outbox, "bo@example.com").json
    add_user(store, "invited")
    invited = sign_in(new_client(), outbox).json
    token = auth.new_invite(store, add_user(store, "invited", "eve", "eve@example.com"))
    eve = new_client().post("/api/invite/accept", {"token": token, "name": "Eve"}).json
    for answer in (new, invited, eve):
        assert store.get(f"U#{answer['id']}", "PROFILE")["joined_on"] == today
        assert "joined_on" not in answer
    assert sum(month.get("joined", 0) for month in store.query("STATS", "MONTH#")) == 3


def test_networks_are_remembered_for_ninety_days(client, outbox, store):
    add_user(store)
    sign_in(client, outbox)
    (network,) = store.query("U#anna", "NET#")
    assert abs(network["ttl"] - time.time() - 90 * 86400) < 5


class Authenticator:
    """A passkey device in software."""

    def __init__(self, origin=f"https://{HOST}"):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.id = b"credential-0001"
        self.origin = origin
        self.count = 0

    def _client_data(self, kind, options):
        data = {"type": kind, "challenge": options["challenge"], "origin": self.origin, "crossOrigin": False}
        return json.dumps(data).encode()

    def _auth_data(self, flags):
        self.count += 1
        return hashlib.sha256(HOST.encode()).digest() + struct.pack(">BI", flags, self.count)

    def _answer(self, **response):
        name = bytes_to_base64url(self.id)
        encoded = {key: bytes_to_base64url(value) for key, value in response.items()}
        return {"id": name, "rawId": name, "type": "public-key", "response": encoded}

    def create(self, options):
        point = self.key.public_key().public_numbers()
        cose = cbor2.dumps({1: 2, 3: -7, -1: 1, -2: point.x.to_bytes(32), -3: point.y.to_bytes(32)})
        data = self._auth_data(0x45) + bytes(16) + struct.pack(">H", len(self.id)) + self.id + cose
        attestation = cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": data})
        return self._answer(
            clientDataJSON=self._client_data("webauthn.create", options), attestationObject=attestation
        )

    def get(self, options, user_id="anna", flags=0x05):
        client_data, data = self._client_data("webauthn.get", options), self._auth_data(flags)
        signature = self.key.sign(data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
        return self._answer(
            clientDataJSON=client_data,
            authenticatorData=data,
            signature=signature,
            userHandle=user_id.encode(),
        )


@pytest.fixture
def device(client, outbox, store):
    add_user(store)
    sign_in(client, outbox)
    device = Authenticator()
    options = client.post("/api/passkey/options").json
    assert options["rp"]["id"] == HOST
    assert base64url_to_bytes(options["user"]["id"]) == b"anna"
    assert client.post("/api/passkey/verify", device.create(options)).json["has_passkey"] is True
    return device


def test_passkey_signs_in_once_per_challenge(device, new_client):
    browser = new_client()
    answer = device.get(browser.post("/api/auth/passkey/options").json)
    assert browser.post("/api/auth/passkey/verify", answer).json["id"] == "anna"
    assert signed_in(browser)
    assert new_client().post("/api/auth/passkey/verify", answer).json == {"error": "passkey_failed"}


def test_passkey_refuses_bad_answers(client, device, new_client, store):
    browser = new_client()

    def attempt(**kw):
        answer = device.get(browser.post("/api/auth/passkey/options").json, **kw)
        return browser.post("/api/auth/passkey/verify", answer).status

    assert attempt(flags=0x01) == 400  # no fingerprint, face or PIN
    assert attempt(user_id="bo") == 400
    device.origin = "https://evil.test"
    assert attempt() == 400
    device.origin = f"https://{HOST}"
    registration = client.post("/api/passkey/options").json
    assert browser.post("/api/auth/passkey/verify", device.get(registration)).status == 400
    for junk in (
        {},
        {"response": "x"},
        {"response": {"clientDataJSON": "e30"}},
        {"response": {"clientDataJSON": 1}},
    ):
        assert browser.post("/api/auth/passkey/verify", junk).status == 400
    assert attempt() == 200
    store.update("U#anna", "PROFILE", {"status": "disabled"})
    assert attempt() == 400


def test_sign_out_everywhere_ends_sessions_and_passkeys(client, device, new_client, outbox, store):
    assert "Kolla" in outbox[-1]["Subject"] and outbox[-1]["To"] == ANNA  # told about the new passkey
    other = new_client()
    sign_in(other, outbox)
    assert client.post("/api/auth/logout-all").status == 204
    assert client.cookies == {}
    assert not signed_in(other)
    answer = device.get(other.post("/api/auth/passkey/options").json)
    gone = other.post("/api/auth/passkey/verify", answer)
    assert (gone.status, gone.json) == (400, {"error": "passkey_unknown"})
    assert store.query("U#anna", "KEY#") == []
    assert store.get("U#anna", "PROFILE")["has_passkey"] is False


def test_a_passkey_added_while_signing_out_everywhere_is_dead(client, outbox, store, monkeypatch):
    add_user(store)
    sign_in(client, outbox)
    answer = Authenticator().create(client.post("/api/passkey/options").json)
    real = store.put

    def put(item, **options):
        if item["pk"].startswith("CRED#"):
            auth.revoke_sessions(store, "anna")
            auth.delete_passkeys(store, "anna")
        return real(item, **options)

    monkeypatch.setattr(store, "put", put)
    assert client.post("/api/passkey/verify", answer).status == 401
    assert store.query("U#anna", "KEY#") == []
    assert not [pk for pk, _ in store._items if pk.startswith("CRED#")]


def test_passkeys_have_a_limit_also_when_saved(client, outbox, store, monkeypatch):
    add_user(store)
    sign_in(client, outbox)
    options = [client.post("/api/passkey/options").json for _ in range(3)]
    monkeypatch.setattr(auth, "MAX_PASSKEYS", 2)
    monkeypatch.setattr(auth, "MAX_MAILS_PASSKEY", 1)
    outbox.clear()
    seen = []
    for n, option in enumerate(options):
        device = Authenticator()
        device.id = f"credential-{n}".encode()
        seen.append(client.post("/api/passkey/verify", device.create(option)).status)
    assert seen == [200, 200, 400]
    assert len(outbox) == 1  # all people together have a daily share


def test_nobody_can_claim_or_delete_someone_elses_passkey(device, new_client, outbox, store):
    add_user(store, user_id="bo", email="bo@example.com")
    bo = new_client()
    sign_in(bo, outbox, "bo@example.com")
    copy = Authenticator()
    assert bo.post("/api/passkey/verify", copy.create(bo.post("/api/passkey/options").json)).status == 409
    assert bo.delete("/api/me").status == 204
    assert not signed_in(bo)
    assert store.get("EMAIL#bo@example.com", "USER") is None
    assert store.get(f"CRED#{bytes_to_base64url(device.id)}", "USER")["user_id"] == "anna"
