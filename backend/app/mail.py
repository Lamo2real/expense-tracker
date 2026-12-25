"""The emails Kolla sends: an invite, a sign-in code, a note about a new passkey and the month's summary.
Sent through Gmail."""

import html
import imaplib
import smtplib
import ssl
import time
from collections.abc import Sequence
from datetime import date, timedelta
from email import message_from_bytes
from email.errors import MessageError
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import localtime, make_msgid
from pathlib import Path
from string import Template

from app import config, counts
from app.http import ApiError
from app.store import db

_HOST = "smtp.gmail.com"
_IMAP_HOST = "imap.gmail.com"
_TIMEOUT = 8  # seconds per network step
_REFUSED = "RATE#mail-login"  # there while Google does not accept the password
_REFUSED_SECONDS = 300

_FOLDER = Path(__file__).with_name("mail_templates")
_TEMPLATES = {p.name: Template(p.read_text("utf-8")) for p in _FOLDER.iterdir()}

_INVITE = {
    "sv": {
        "subject": "{inviter} har bjudit in dig till Kolla",
        "preheader": "Se vad allt kostar, månad för månad.",
        "headline": "Kolla vart pengarna\N{NO-BREAK SPACE}går.",
        "hello": "Hej {name}! ",
        "intro": "{inviter} har bjudit in dig till Kolla, en enkel app för det du\N{NO-BREAK SPACE}betalar.",
        "button": "Kom igång",
        "point1": "Lägg in hyra, räkningar, lån och köp.",
        "point2": "Se vad varje månad kostar.",
        "point3": "Dina siffror är dina. {inviter} ser dem inte i appen.",
        "expiry": "Inbjudan gäller i 7 dagar och kan användas en gång.",
        "fallback": "Fungerar inte knappen? Öppna den här länken:",
    },
    "en": {
        "subject": "{inviter} invited you to Kolla",
        "preheader": "See what everything costs, month by month.",
        "headline": "See where your money\N{NO-BREAK SPACE}goes.",
        "hello": "Hi {name}! ",
        "intro": "{inviter} invited you to Kolla, a simple app for the things you pay\N{NO-BREAK SPACE}for.",
        "button": "Get started",
        "point1": "Add rent, bills, loans and purchases.",
        "point2": "See what each month costs.",
        "point3": "Your numbers are yours. {inviter} can't see them in the app.",
        "expiry": "This invite works once and lasts 7 days.",
        "fallback": "Button not working? Open this link:",
    },
}

_CODE = {
    "sv": {
        "subject": "{code} är din kod till Kolla",
        "preheader": "Koden gäller i 10 minuter.",
        "headline": "Din kod till Kolla",
        "intro": "Skriv koden i Kolla. Den gäller i 10 minuter.",
        "ignore": "Har du inte bett om en kod? Strunta i det här mejlet. Ge aldrig koden till någon annan.",
    },
    "en": {
        "subject": "{code} is your Kolla code",
        "preheader": "The code works for 10 minutes.",
        "headline": "Your Kolla code",
        "intro": "Type the code in Kolla. It works for 10 minutes.",
        "ignore": "Didn't ask for a code? You can ignore this email. Never give the code to anyone else.",
    },
}

_PASSKEY = {
    "sv": {
        "subject": "Ny inloggning tillagd i Kolla",
        "preheader": "Var det du?",
        "headline": "Ny inloggning tillagd",
        "intro": "Nu går det att logga in på ditt konto med ansikte, finger eller skärmlås på en enhet till.",
        "ignore": "Var det inte du? Öppna Kolla, gå till Profil och välj Logga ut överallt.",
    },
    "en": {
        "subject": "New sign-in added to Kolla",
        "preheader": "Was this you?",
        "headline": "New sign-in added",
        "intro": "One more device can now sign in to your account with a face, fingerprint or screen lock.",
        "ignore": "Wasn't it you? Open Kolla, go to Profile and choose Sign out everywhere.",
    },
}

# Decoration in the invite, drawn with table cells so it shows even when images are blocked.
_BARS = "\n".join(
    '<td valign="bottom" style="padding:0 4px; vertical-align:bottom;">'
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
    f'<td height="{h}" bgcolor="#9faa8d" style="height:{h}px; background-color:#9faa8d; '
    'border-radius:6px 6px 0 0; font-size:0; line-height:0;">&nbsp;</td></tr></table></td>'
    for h in (44, 62, 52, 84, 70, 96, 58, 76)
)


def send_invite(to: str, name: str, inviter: str, link: str, lang: str) -> None:
    _send(invite_message(to, name, inviter, link, lang))


def send_code(to: str, code: str, lang: str) -> None:
    _send(code_message(to, code, lang))


def send_passkey_added(to: str, lang: str) -> None:
    _send(_message("passkey", _PASSKEY, to, lang, {}))


def invite_message(to: str, name: str, inviter: str, link: str, lang: str) -> EmailMessage:
    names = {"name": _one_line(name), "inviter": _one_line(inviter) or "Kolla"}
    return _message("invite", _INVITE, to, lang, names | {"link": link})


def code_message(to: str, code: str, lang: str) -> EmailMessage:
    return _message("code", _CODE, to, lang, {"code": code})


def _message(template: str, copy: dict, to: str, lang: str, values: dict[str, str]) -> EmailMessage:
    lang = lang if lang in copy else "sv"
    text = {key: line.format(**values) for key, line in copy[lang].items()} | values
    if values.get("name"):
        text["intro"] = text["hello"] + text["intro"]
    safe = {key: html.escape(value) for key, value in text.items()}
    content = _TEMPLATES[f"{template}.html"].substitute(safe, bars=_BARS)

    page = _TEMPLATES["layout.html"].substitute(safe, lang=lang, content=content)
    return _envelope(to, text["subject"], _TEMPLATES[f"{template}.txt"].substitute(text), page)


def _envelope(to: str, subject: str, text: str, page: str) -> EmailMessage:
    sender = _sender()
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = Address(addr_spec=to)  # raises on anything but one plain address
    message["Date"] = localtime()
    message["Message-ID"] = make_msgid(domain=sender.domain)
    message["Auto-Submitted"] = "auto-generated"
    message.set_content(text)
    message.add_alternative(page, subtype="html")
    return message


def summary_message(to: str, subject: str, lang: str, text: str, values: dict[str, str]) -> EmailMessage:
    """`values` are safe to put in the page as they are: the caller escaped them."""
    content = _TEMPLATES["summary.html"].substitute(values)
    page = _TEMPLATES["layout.html"].substitute(values, lang=lang, content=content)
    return _envelope(to, subject, text, page)


class Outbox:
    """One sign-in to Gmail for many mails, and a second one that removes the sender's copies."""

    def __enter__(self) -> "Outbox":
        self._smtp = self._imap = None
        self.can_remove = True
        if config.DEV:
            return self
        user, password = config.gmail_user().strip(), "".join(config.gmail_password().split())
        try:
            self._smtp = smtplib.SMTP_SSL(_HOST, timeout=_TIMEOUT, context=ssl.create_default_context())
            self._smtp.login(user, password)
        except (smtplib.SMTPException, OSError, ValueError) as error:
            _failed(error)
            raise ApiError(502, "mail_failed") from None
        try:
            context = ssl.create_default_context()
            self._imap = imaplib.IMAP4_SSL(_IMAP_HOST, ssl_context=context, timeout=_TIMEOUT)
            self._imap.login(user, password)
            folders = [line.decode() for line in self._imap.list()[1]]
            # Their names follow the account's language, so they are found by what they are for.
            self._all, self._spam, self._trash = (
                next(line.split(' "/" ')[1] for line in folders if use in line)
                for use in ("\\All", "\\Junk", "\\Trash")
            )
        except (imaplib.IMAP4.error, OSError, ValueError, StopIteration) as error:
            print(f"sent copies cannot be removed: {type(error).__name__}")
            counts.problem("mail")
            self.can_remove = False
        return self

    def send(self, message: EmailMessage) -> None:
        if self._smtp is None:
            _send(message)
        else:
            self._smtp.send_message(message)

    def remove(self, copies: list[str], reported: Sequence[str] = ()) -> set[str]:
        """Delete for good the sender's copies of the mails in `copies`, and every report from a mail system
        that names one of them or one of `reported` (it holds the mail). Returns the ids in `copies` that
        were found and deleted. Nothing else is touched."""
        if config.DEV:
            return set(copies)
        if not self.can_remove or not (copies or reported):
            return set()
        removed: set[str] = set()
        try:
            for folder in (self._all, self._spam):
                self._select(folder)
                found = [uid for i in copies for uid in self._copy(i)]
                if reported:
                    found += self._reports([*copies, *reported])
                if found:
                    self._imap_ok("MOVE", b",".join(found), self._trash)
            self._select(self._trash)
            found = []
            for message_id in copies:
                if uids := self._copy(message_id):
                    removed.add(message_id)
                    found += uids
            if reported:
                found += self._reports([*copies, *reported])
            if found:
                self._imap_ok("STORE", b",".join(found), "+FLAGS", "\\Deleted")
                self._imap_ok("EXPUNGE", b",".join(found))
        except (imaplib.IMAP4.error, OSError, ValueError) as error:
            print(f"sent copy not removed: {type(error).__name__}")
            counts.problem("mail")
            self.can_remove = False
            return set()
        return removed

    def _copy(self, message_id: str) -> list[bytes]:
        return self._imap_ok("SEARCH", "HEADER", "Message-ID", f'"{message_id}"')[0].split()

    def _reports(self, message_ids: list[str]) -> list[bytes]:
        """Only mail systems' reports are read: a person's reply also names the mail, and stays."""
        since = date.today() - timedelta(days=15)
        month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][
            since.month - 1
        ]
        senders = ("OR", "FROM", '"mailer-daemon"', "FROM", '"postmaster"')
        uids = self._imap_ok("SEARCH", "SINCE", f"{since.day}-{month}-{since.year}", *senders)[0].split()
        named = [i.encode() for i in message_ids]
        found = []
        for uid in uids[-50:]:
            data = self._imap_ok("FETCH", uid, "(BODY.PEEK[])")
            raw = b"".join(part[1] for part in data if isinstance(part, tuple))
            # Also inside the parts as they read, since a report may carry the mail encoded.
            parts = message_from_bytes(raw).walk()
            text = raw + b"".join(part.get_payload(decode=True) or b"" for part in parts)
            if any(name in text for name in named):
                found.append(uid)
        return found

    def _select(self, folder: str) -> None:
        if self._imap.select(folder)[0] != "OK":
            raise imaplib.IMAP4.error("select")

    def _imap_ok(self, *command: str | bytes) -> list:
        status, data = self._imap.uid(*command)
        if status != "OK":  # imaplib does not raise for a refusal
            raise imaplib.IMAP4.error("refused")
        return data

    def __exit__(self, *failure: object) -> None:
        for close in (self._smtp and self._smtp.quit, self._imap and self._imap.logout):
            try:
                if close:
                    close()
            except (smtplib.SMTPException, imaplib.IMAP4.error, OSError):
                pass


def check_ready() -> None:
    """Raises when no mail can be sent to anyone, so saying so tells nothing about a single address."""
    _sender()
    missing = not config.DEV and config.gmail_password().strip() in ("", "unset")
    if missing or db.get(_REFUSED, "RATE"):
        print(f"mail failed: {'not configured' if missing else 'SMTPAuthenticationError'}")
        counts.problem("mail")
        raise ApiError(502, "mail_failed")


def _sender() -> Address:
    try:
        return Address("Kolla", addr_spec=config.gmail_user().strip())
    except (ValueError, MessageError):  # still "unset", or not an address
        print("mail failed: not configured")
        counts.problem("mail")
        raise ApiError(502, "mail_failed") from None


def _one_line(value: str) -> str:
    """No line breaks or control characters: the value also ends up in a header."""
    return "".join(c for c in " ".join(value.split()) if c.isprintable())[:80]


def _send(message: EmailMessage) -> None:
    if config.DEV:
        text = message.get_body(("plain",)).get_content()
        print(f"\n--- mail to {message['To']}: {message['Subject']}\n{text}---")
        return
    try:
        with smtplib.SMTP_SSL(_HOST, timeout=_TIMEOUT, context=ssl.create_default_context()) as smtp:
            # Google shows app passwords in groups of four; the spaces are not part of it.
            smtp.login(config.gmail_user().strip(), "".join(config.gmail_password().split()))
            smtp.send_message(message)
    except (smtplib.SMTPException, OSError, ValueError) as error:  # ValueError: letters no password has
        _failed(error)
        raise ApiError(502, "mail_failed") from None


def _failed(error: Exception) -> None:
    print(f"mail failed: {type(error).__name__}")  # the error text can hold the address
    counts.problem("mail")
    # The password is wrong or removed, so no mail can go to anyone. A 4xx passes by itself.
    if isinstance(error, smtplib.SMTPAuthenticationError) and error.smtp_code in (534, 535):
        db.put({"pk": _REFUSED, "sk": "RATE", "ttl": int(time.time()) + _REFUSED_SECONDS})
