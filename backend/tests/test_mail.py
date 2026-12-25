import smtplib

import pytest

from app import config, mail
from app.http import ApiError

LINK = "https://kolla.example/invite#abc_DEF-123"


@pytest.fixture(autouse=True)
def settings(monkeypatch):
    monkeypatch.setattr(config, "DEV", False)
    for name in ("_values", "_expires"):  # put back what use() changes
        monkeypatch.setattr(config, name, {} if name == "_values" else 0.0)
    config.use(owner_email="owner@example.com", gmail_user="sender@example.com", gmail_password="abcd efgh")


def parts(message):
    return (message.get_body((kind,)).get_content() for kind in ("plain", "html"))


@pytest.mark.parametrize("lang", ["sv", "en"])
def test_invite_has_the_link_in_both_parts(lang):
    text, page = parts(mail.invite_message("a@example.com", "Åsa", "Bo", LINK, lang))
    assert LINK in text
    assert page.count(f'href="{LINK}"') == 3  # button, Outlook button, plain link
    assert "Åsa" in text and "Åsa" in page
    assert "<img" not in page and "$" not in page


@pytest.mark.parametrize("lang", ["sv", "en"])
def test_passkey_note_is_complete(lang):
    text, page = parts(mail._message("passkey", mail._PASSKEY, "a@example.com", lang, {}))
    assert "$" not in text + page
    assert mail._PASSKEY[lang]["headline"] in text


def test_values_are_escaped():
    message = mail.invite_message("a@example.com", "<b>x</b>", '"><script>', LINK + '"><i>', "en")
    _, page = parts(message)
    assert "<script" not in page and "<b>x" not in page and "<i>" not in page


def test_names_cannot_add_headers():
    message = mail.invite_message("a@example.com", "x", "Bo\r\nBcc: evil@example.com\x00", LINK, "sv")
    assert message["Bcc"] is None
    assert message["Subject"] == "Bo Bcc: evil@example.com har bjudit in dig till Kolla"


@pytest.mark.parametrize("to", ["a@example.com, b@example.com", "a@example.com\r\nBcc: b@example.com"])
def test_only_one_plain_address(to):
    with pytest.raises(ValueError):
        mail.code_message(to, "123456", "sv")


def test_code_is_in_subject_and_both_parts():
    message = mail.code_message("a@example.com", "012345", "en")
    text, page = parts(message)
    assert all("012345" in s for s in (message["Subject"], text, page))


def test_sends_over_tls_with_a_timeout(monkeypatch):
    seen = {}

    class Smtp:
        def __init__(self, host, **options):
            seen.update(options, host=host)

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def login(self, user, password):
            seen["login"] = (user, password)

        def send_message(self, message):
            seen["to"] = message["To"]

    monkeypatch.setattr(smtplib, "SMTP_SSL", Smtp)
    mail.send_code("a@example.com", "123456", "sv")
    assert seen["host"] == "smtp.gmail.com" and seen["timeout"] <= 10 and seen["context"].check_hostname
    assert seen["login"] == ("sender@example.com", "abcdefgh") and seen["to"] == "a@example.com"


def test_a_password_with_odd_letters_is_a_clean_error(monkeypatch, capsys):
    class Smtp:
        def __init__(self, *_, **__): ...

        def __enter__(self):
            return self

        def __exit__(self, *_): ...

        def login(self, user, password):
            password.encode("ascii")  # what smtplib does

    monkeypatch.setattr(smtplib, "SMTP_SSL", Smtp)
    config.use(gmail_user="sender@example.com", gmail_password="l\u00f6senord")
    with pytest.raises(ApiError, match="mail_failed"):
        mail.send_code("a@example.com", "123456", "sv")
    assert "mail failed: UnicodeEncodeError" in capsys.readouterr().out


def test_failures_are_counted(monkeypatch):
    seen = []
    monkeypatch.setattr(mail.counts, "problem", seen.append)

    def refuse(*_, **__):
        raise OSError

    monkeypatch.setattr(smtplib, "SMTP_SSL", refuse)
    for user in ("sender@example.com", "unset"):
        config.use(gmail_user=user, gmail_password="x")
        with pytest.raises(ApiError, match="mail_failed"):
            mail.send_code("a@example.com", "123456", "sv")
    assert seen == ["mail", "mail"]


def test_failure_is_a_clean_error_without_the_address(monkeypatch, capsys):
    def refuse(*_, **__):
        raise smtplib.SMTPRecipientsRefused({"a@example.com": (550, b"no")})

    monkeypatch.setattr(smtplib, "SMTP_SSL", refuse)
    with pytest.raises(ApiError, match="mail_failed"):
        mail.send_code("a@example.com", "123456", "sv")
    assert "a@example.com" not in capsys.readouterr().out
