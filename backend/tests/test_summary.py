import smtplib
from datetime import date
from email.message import EmailMessage

import pytest
from conftest import OWNER, Client, bounces, removed

from app import counts, mail, summary
from app.store import db


@pytest.fixture
def january(monkeypatch):
    monkeypatch.setattr(counts, "today", lambda: date(2027, 1, 1))


def person(user_id: str, email: str, **more) -> None:
    db.put(
        {
            "pk": f"U#{user_id}",
            "sk": "PROFILE",
            "gsi1pk": "USERS",
            "gsi1sk": f"2026-01-01#{user_id}",
            "id": user_id,
            "email": email,
            "name": "Kim",
            "role": "user",
            "lang": "sv",
            "status": "active",
            "created": "2026-01-01T00:00:00+00:00",
        }
        | more
    )


def bought(user_id: str, name: str, day: str, amount: int) -> None:
    db.put(
        {
            "pk": f"U#{user_id}",
            "sk": f"BUY#{day[:4]}-{name}",
            "name": name,
            "date": day,
            "amount": amount,
            "category": "food",
        }
    )


def netflix(user_id: str) -> None:
    db.put(
        {
            "pk": f"U#{user_id}",
            "sk": "REC#n",
            "name": "Netflix",
            "category": "subscriptions",
            "start": "2026-03-15",
            "end": None,
            "pauses": [],
            "prices": [{"from": "2026-03", "amount": 12900, "every": 1}],
        }
    )


def run() -> dict:
    answer = Client().post("/api/summaries")
    assert answer.status == 200
    return answer.json


def plain(message) -> str:
    return message.get_body(("plain",)).get_content().replace("\N{NO-BREAK SPACE}", " ")


def test_each_person_gets_only_their_own_month(january, outbox):
    person("a", "a@example.com")
    person("b", "b@example.com", lang="en")
    netflix("a")
    bought("a", "ICA <Maxi>", "2026-12-24", 32569)
    bought("a", "November", "2026-11-30", 100)
    bought("b", "Coop", "2026-12-02", 2500)

    assert run() == {"sent": 2, "failed": 0, "left": 0}

    mails = {str(m["To"]): m for m in outbox}
    first = plain(mails["a@example.com"])
    assert "Totalt: 454,69 kr" in first
    assert "Varje månad: 129 kr\n- Netflix: 129 kr (Abonnemang)" in first
    assert "En gång: 325,69 kr\n- ICA <Maxi>: 325,69 kr (24 december)" in first
    assert "November" not in first and "Coop" not in first
    assert "ICA &lt;Maxi&gt;" in mails["a@example.com"].get_body(("html",)).get_content()
    assert plain(mails["b@example.com"]).startswith("Your December in Kolla")


def test_it_is_sent_once(january, outbox):
    person("a", "a@example.com")
    netflix("a")
    run()
    assert run()["sent"] == 0 and len(outbox) == 1


def test_not_to_those_who_said_no_are_off_or_have_nothing(january, outbox):
    person("no", "no@example.com", summary=False)
    netflix("no")
    person("off", "off@example.com", status="disabled")
    netflix("off")
    person("empty", "empty@example.com")
    assert run() == {"sent": 0, "failed": 0, "left": 0}
    assert not outbox


def test_only_in_the_first_days_of_a_month(monkeypatch, outbox):
    monkeypatch.setattr(counts, "today", lambda: date(2027, 1, 6))
    person("a", "a@example.com")
    netflix("a")
    assert run()["sent"] == 0 and not outbox


def test_the_senders_copy_is_removed_but_never_the_owners_own_mail(january, outbox):
    person("a", "a@example.com")
    netflix("a")
    person("o", OWNER, role="owner")
    netflix("o")
    run()
    assert removed == [m["Message-ID"] for m in outbox if str(m["To"]) == "a@example.com"]


def test_nothing_goes_to_others_while_the_copy_cannot_be_removed(january, outbox, monkeypatch):
    person("a", "a@example.com")
    netflix("a")
    person("o", OWNER, role="owner")
    netflix("o")
    enter = mail.Outbox.__enter__

    def without_imap(self):
        enter(self)
        self.can_remove = False
        return self

    monkeypatch.setattr(mail.Outbox, "__enter__", without_imap)
    assert run() == {"sent": 1, "failed": 1, "left": 0}
    assert [str(m["To"]) for m in outbox] == [OWNER]
    assert db.get("SUMMARIES#2026-12", "DONE") is None


def test_one_that_fails_is_tried_again(january, outbox, monkeypatch):
    person("a", "a@example.com")
    netflix("a")

    def broken(*args):
        raise OSError

    with monkeypatch.context() as m:
        m.setattr(summary, "message", broken)
        assert run()["failed"] == 1
    db.delete("SUMMARIES#LOCK", "RATE")  # it runs out by itself
    assert run()["sent"] == 1


def later(monkeypatch, day: date) -> None:
    monkeypatch.setattr(counts, "today", lambda: day)
    for pk in ("SUMMARIES#LOCK", "SUMMARIES#SWEPT"):
        db.delete(pk, "RATE")


def test_a_report_that_it_did_not_arrive_is_deleted_later(january, outbox, monkeypatch):
    person("a", "a@example.com")
    netflix("a")
    run()
    report = EmailMessage()
    report["Message-ID"] = "<report@example.com>"
    report["From"] = "mailer-daemon@example.com"
    report.set_content(f"Not delivered. Message-ID: {outbox[0]['Message-ID']}")
    reply = EmailMessage()
    reply["Message-ID"] = "<reply@example.com>"
    reply["From"] = "a@example.com"
    reply["In-Reply-To"] = outbox[0]["Message-ID"]
    bounces.extend([report, reply])
    later(monkeypatch, date(2027, 1, 9))
    run()
    assert "<report@example.com>" in removed and "<reply@example.com>" not in removed


def test_a_copy_that_could_not_be_deleted_is_deleted_by_a_later_run(january, outbox, monkeypatch):
    person("a", "a@example.com")
    netflix("a")
    with monkeypatch.context() as m:
        m.setattr(mail.Outbox, "remove", lambda self, *ids: set())
        m.setattr(summary.time, "sleep", lambda seconds: None)
        assert run() == {"sent": 1, "failed": 1, "left": 0}
    assert not removed
    later(monkeypatch, date(2027, 1, 2))
    assert run() == {"sent": 0, "failed": 0, "left": 0}
    assert removed == [outbox[0]["Message-ID"]]


def test_no_more_goes_to_others_while_copies_stay(january, outbox, monkeypatch):
    for n in range(5):
        person(f"p{n}", f"p{n}@example.com")
        netflix(f"p{n}")
    monkeypatch.setattr(mail.Outbox, "remove", lambda self, *ids: set())
    monkeypatch.setattr(summary.time, "sleep", lambda seconds: None)
    assert run()["sent"] == 3
    later(monkeypatch, date(2027, 1, 2))
    assert run()["sent"] == 0 and len(outbox) == 3


def test_a_yearly_cost_says_so(january, outbox):
    person("a", "a@example.com")
    db.put(
        {
            "pk": "U#a",
            "sk": "REC#y",
            "name": "Försäkring",
            "category": "insurance",
            "start": "2025-12-01",
            "end": None,
            "pauses": [],
            "prices": [{"from": "2025-12", "amount": 240000, "every": 12}],
        }
    )
    run()
    assert "Försäkring: 2 400 kr (Försäkring · en gång om året)" in plain(outbox[0])


def test_a_refused_mail_leaves_nothing_to_look_for(january, outbox, monkeypatch):
    person("a", "a@example.com")
    netflix("a")

    def refused(self, message):
        raise smtplib.SMTPRecipientsRefused({})

    monkeypatch.setattr(mail.Outbox, "send", refused)
    assert run() == {"sent": 0, "failed": 1, "left": 0}
    assert not db.query("SUMMARIES#COPIES")


def test_a_call_during_another_run_is_told_to_come_back(january, outbox):
    person("a", "a@example.com")
    netflix("a")
    db.put({"pk": "SUMMARIES#LOCK", "sk": "RATE", "ttl": 9999999999})
    assert run() == {"sent": 0, "failed": 0, "left": 1}
