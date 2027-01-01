import base64
import io
import json
import time
import urllib.error
import urllib.request
from datetime import date
from urllib.parse import parse_qs, urlsplit

import pytest
from conftest import OWNER, Client
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from app import auth, config, counts
from app.store import db

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
PEM = KEY.private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
).decode()


def bought(name: str, amount: str, day: str = "2026-12-20", **more) -> dict:
    return {
        "transaction_amount": {"currency": "SEK", "amount": amount},
        "credit_debit_indicator": "DBIT",
        "status": "BOOK",
        "booking_date": day,
        "remittance_information": [name],
    } | more


class Bank:
    """Enable Banking, as its documentation describes it."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict | None]] = []
        self.rows: list[dict] = []
        self.accounts = [{"uid": "u1", "identification_hash": "h1", "account_id": {"iban": "SE11 2222"}}]
        self.error: tuple[int, str] | None = None
        self.sessions = 0
        self.cannot_close = False

    def urlopen(self, call: urllib.request.Request, timeout: float):
        assert call.full_url.startswith("https://api.enablebanking.com/") and 0 < timeout <= 15
        head, claims, signature = call.get_header("Authorization").removeprefix("Bearer ").split(".")
        raw = base64.urlsafe_b64decode(signature + "==")
        KEY.public_key().verify(raw, f"{head}.{claims}".encode(), padding.PKCS1v15(), hashes.SHA256())
        assert json.loads(base64.urlsafe_b64decode(head + "=="))["kid"] == "app-1"
        url = urlsplit(call.full_url)
        body = json.loads(call.data) if call.data else None
        self.calls.append((call.get_method(), url.path, body or parse_qs(url.query)))
        if self.error and "/transactions" in url.path:
            status, code = self.error
            if code == "WRONG_TRANSACTIONS_PERIOD":
                self.error = None  # the next date is fine
            error = io.BytesIO(json.dumps({"error": code}).encode())
            raise urllib.error.HTTPError(call.full_url, status, "", {}, error)
        return io.BytesIO(json.dumps(self._answer(call.get_method(), url.path, body, url.query)).encode())

    def _answer(self, method: str, path: str, body: dict | None, query: str) -> dict:
        if path == "/aspsps":
            return {"aspsps": [{"name": "SEB", "maximum_consent_validity": 7776000}, {"name": "ICA Banken"}]}
        if path == "/auth":
            self.valid_until = body["access"]["valid_until"]
            return {"url": "https://bank.example/approve", "authorization_id": "a"}
        if path == "/sessions":
            self.sessions += 1
            session = {"session_id": f"s{self.sessions}", "accounts": self.accounts}
            return session | {"access": {"valid_until": self.valid_until}}
        if method == "DELETE":
            if self.cannot_close:
                raise TimeoutError
            return {"message": "OK"}
        if "continuation_key" in query:
            return {"transactions": self.rows[2:], "continuation_key": None}
        return {"transactions": self.rows[:2], "continuation_key": "k" if len(self.rows) > 2 else None}


@pytest.fixture
def bank(monkeypatch) -> Bank:
    fake = Bank()
    monkeypatch.setattr(urllib.request, "urlopen", fake.urlopen)
    monkeypatch.setattr(counts, "today", lambda: date(2026, 12, 24))
    monkeypatch.setattr("app.bank.today", lambda: date(2026, 12, 24))
    config.use(
        owner_email=OWNER, gmail_user="s@example.com", gmail_password="x", bank_app="app-1", bank_key=PEM
    )
    return fake


@pytest.fixture
def owner(bank) -> Client:
    return Client().sign_in_as(auth._create_user(OWNER)["id"])


def approve(owner: Client, bank: Bank, name: str = "SEB") -> str:
    assert owner.post("/api/banks/connect", {"bank": name}).json == {"url": "https://bank.example/approve"}
    return next(body for _, path, body in reversed(bank.calls) if path == "/auth")["state"]


def link(owner: Client, bank: Bank, name: str = "SEB") -> None:
    state = approve(owner, bank, name)
    assert owner.post("/api/banks/finish", {"code": "c", "state": state}).json == {"bank": name}


def rested() -> None:
    """Six hours later."""
    bank = saved_bank()
    db.update(bank["pk"], bank["sk"], {"synced": bank["synced"] - 7 * 3600})


def saved_bank() -> dict:
    owner = db.get(f"EMAIL#{OWNER}", "USER")["user_id"]
    return db.query(f"U#{owner}", "BANK#")[0]


def waiting(owner: Client) -> list[tuple]:
    items = owner.get("/api/state").json["waiting"]
    return sorted((w["title"], w["text"], w["date"], w.get("category")) for w in items)


def test_a_bank_is_connected_and_its_purchases_wait_with_a_category(owner, bank):
    assert owner.get("/api/banks").json == {"banks": ["ICA Banken", "SEB"]}
    state = approve(owner, bank)
    asked = next(body for _, path, body in bank.calls if path == "/auth")
    assert asked["redirect_url"] == "https://kolla.test/bank" and asked["psu_type"] == "personal"
    assert asked["aspsp"] == {"name": "SEB", "country": "SE"}
    assert owner.post("/api/banks/finish", {"code": "c", "state": state}).status == 200
    bank.rows = [
        bought("ICA NÄRA KORSEN /26-12-19", "-25.50"),
        bought("", "99", creditor={"name": "Okänd Butik"}, merchant_category_code="5812"),
        bought("Kortköp 261218 CAFÉ", "12.00", transaction_date="2026-12-18"),
    ]
    assert owner.post("/api/banks/sync").json == {"new": 3}
    assert waiting(owner) == [
        ("CAFÉ", "12,00 kr", "2026-12-18", None),
        ("ICA NÄRA KORSEN", "25,50 kr", "2026-12-20", None),
        ("Okänd Butik", "99,00 kr", "2026-12-20", "food"),
    ]
    assert bank.calls[-2][2] == {"date_from": ["2026-12-01"]}
    linked = owner.get("/api/state").json["banks"]
    assert [b["bank"] for b in linked] == ["SEB"]
    assert 89 * 86400 < linked[0]["until"] - time.time() < 90 * 86400  # no longer than this bank allows


def test_only_money_that_left_for_someone_else(owner, bank):
    link(owner, bank)
    bank.rows = [
        bought("Lön", "30000", credit_debit_indicator="CRDT"),
        bought("Inte klart", "10", status="PDNG"),
        bought("Till sparkontot", "500", creditor_account={"iban": "SE112222"}),
        bought("Inget", "0"),
        bought("Trasig", "abc"),
        bought("Paris", "12", transaction_amount={"currency": "EUR", "amount": "12"}),
    ]
    assert owner.post("/api/banks/sync").json == {"new": 1}
    assert waiting(owner) == [("Paris", "12,00 EUR", "2026-12-20", None)]


def test_a_purchase_comes_once_also_after_it_was_added_or_removed(owner, bank):
    link(owner, bank)
    bank.rows = [bought("Kaffe", "39"), bought("Kaffe", "39")]
    assert owner.post("/api/banks/sync").json == {"new": 2}  # two coffees on one day
    first, second = owner.get("/api/state").json["waiting"]
    added = {"id": first["id"], "name": "Kaffe", "category": "food", "amount": 3900, "date": first["date"]}
    assert owner.post("/api/purchases", added).status == 200
    owner.delete(f"/api/waiting/{second['id']}")
    rested()
    assert owner.post("/api/banks/sync").json == {"new": 0}
    assert waiting(owner) == []
    assert owner.put(f"/api/waiting/{second['id']}", second | {"category": "food"}).status == 204  # undo
    assert waiting(owner) == [("Kaffe", "39,00 kr", "2026-12-20", "food")]


def test_a_bank_is_not_asked_again_within_six_hours(owner, bank):
    link(owner, bank)
    owner.post("/api/banks/sync")
    asked = len(bank.calls)
    assert owner.post("/api/banks/sync").json == {"new": 0} and len(bank.calls) == asked


def test_the_state_works_once_and_only_for_the_one_who_asked(owner, bank):
    state = approve(owner, bank)
    someone = auth._create_user("b@example.com")
    db.update(someone["pk"], "PROFILE", {"role": "owner", "email": OWNER})
    other = Client().sign_in_as(someone["id"])
    assert other.post("/api/banks/finish", {"code": "c", "state": state}).json == {"error": "bad_state"}
    assert owner.post("/api/banks/finish", {"code": "c", "state": state}).status == 200
    assert owner.post("/api/banks/finish", {"code": "c", "state": state}).json == {"error": "bad_state"}


def test_accounts_that_are_not_linked_at_enable_banking(owner, bank):
    bank.accounts = []
    state = approve(owner, bank)
    assert owner.post("/api/banks/finish", {"code": "c", "state": state}).json == {"error": "no_accounts"}
    assert bank.calls[-1][:2] == ("DELETE", "/sessions/s1")


def test_an_approval_that_has_ended_shows_and_can_be_renewed(owner, bank):
    link(owner, bank)
    bank.error = (401, "EXPIRED_SESSION")
    assert owner.post("/api/banks/sync").json == {"new": 0}
    assert owner.get("/api/state").json["banks"][0]["until"] == 0
    bank.error = None
    link(owner, bank)
    assert len(owner.get("/api/state").json["banks"]) == 1


def test_when_the_bank_fails_it_is_asked_again_in_an_hour(owner, bank):
    link(owner, bank)
    bank.error = (500, "ASPSP_ERROR")
    owner.post("/api/banks/sync")
    saved = saved_bank()
    assert 4.9 * 3600 < time.time() - saved["synced"] < 5.1 * 3600 and saved["until"] > time.time()


def test_disconnecting_ends_it_at_the_bank(owner, bank):
    link(owner, bank)
    owner.delete(f"/api/banks/{owner.get('/api/state').json['banks'][0]['id']}")
    assert owner.get("/api/state").json["banks"] == []
    assert bank.calls[-1][:2] == ("DELETE", "/sessions/s1")


def test_no_account_number_and_no_secret_is_saved(owner, bank):
    state = approve(owner, bank)
    assert state not in repr(db._items)
    owner.post("/api/banks/finish", {"code": "c", "state": state})
    assert "SE11" not in repr(db._items)


def test_it_is_off_without_a_key_and_for_everyone_else(owner, bank):
    user = Client().sign_in_as(auth._create_user("b@example.com")["id"])
    assert user.get("/api/banks").status == 403 and "banks" not in user.get("/api/state").json
    config.use(owner_email=OWNER)
    assert "banks" not in owner.get("/api/state").json
    assert owner.get("/api/banks").json == {"error": "bank_off"}


def on(monkeypatch, day: date) -> None:
    monkeypatch.setattr(counts, "today", lambda: day)
    monkeypatch.setattr("app.bank.today", lambda: day)
    rested()


def test_a_purchase_booked_on_a_later_day_is_still_one(owner, bank, monkeypatch):
    link(owner, bank)
    bank.rows = [bought("Kiosk", "100", "2026-12-27")]
    assert owner.post("/api/banks/sync").json == {"new": 1}
    assert waiting(owner) == [("Kiosk", "100,00 kr", "2026-12-24", None)]
    on(monkeypatch, date(2026, 12, 26))
    assert owner.post("/api/banks/sync").json == {"new": 0}


def test_a_reference_that_the_bank_uses_twice(owner, bank):
    link(owner, bank)
    bank.rows = [bought("A", "100", entry_reference="0"), bought("B", "55", entry_reference="0")]
    assert owner.post("/api/banks/sync").json == {"new": 2}


def test_a_transfer_to_an_own_account_under_its_other_number(owner, bank):
    bank.accounts[0]["all_account_ids"] = [{"identification": "5839 8257466", "scheme_name": "BBAN"}]
    link(owner, bank)
    number = {"identification": "58398257466"}
    bank.rows = [
        bought("Spar", "500", creditor_account={"other": number}),
        bought("Spar", "500", creditor_account_additional_identification=[number]),
    ]
    assert owner.post("/api/banks/sync").json == {"new": 0}


def test_a_bank_that_shows_only_ninety_days(owner, bank):
    link(owner, bank)
    bank.rows, bank.error = [bought("ICA", "10")], (422, "WRONG_TRANSACTIONS_PERIOD")
    assert owner.post("/api/banks/sync").json == {"new": 1}
    assert bank.calls[-1][2] == {"date_from": ["2026-09-26"]}


def test_an_approval_that_could_not_be_ended_is_ended_later(owner, bank):
    link(owner, bank)
    link(owner, bank, "ICA Banken")
    bank.cannot_close = True
    linked = {b["bank"]: b["id"] for b in owner.get("/api/state").json["banks"]}
    assert owner.delete(f"/api/banks/{linked['SEB']}").status == 204
    assert [b["bank"] for b in owner.get("/api/state").json["banks"]] == ["ICA Banken"]
    bank.cannot_close = False
    owner.post("/api/banks/sync")
    assert ("DELETE", "/sessions/s1") in [call[:2] for call in bank.calls[-2:]]
    assert not db.query(saved_bank()["pk"], "BANKCLOSE#")


def test_whoever_is_no_longer_the_owner_has_no_bank(owner, bank):
    link(owner, bank)
    pk = saved_bank()["pk"]
    auth._as_owner(auth._create_user("new@example.com"))
    assert bank.calls[-1][:2] == ("DELETE", "/sessions/s1") and not db.query(pk, "BANK#")


def test_kolla_opens_when_the_settings_cannot_be_read(owner, bank, monkeypatch):
    def broken():
        raise OSError

    monkeypatch.setattr(config, "bank_ready", broken)
    answer = owner.get("/api/state")
    assert answer.status == 200 and "banks" not in answer.json
