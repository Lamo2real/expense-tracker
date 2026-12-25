"""Drives the real Lambda handler with payload 2.0 events, on the memory store, with mail captured."""

import imaplib
import json
import smtplib
from email.message import EmailMessage
from types import SimpleNamespace

import pytest

from app import config
from app.http import start_session
from app.main import handler
from app.store import db

HOST = "kolla.test"
OWNER = "owner@example.com"


class Client:
    """A browser: keeps cookies and sends the Origin header."""

    def __init__(self) -> None:
        self.cookies: dict[str, str] = {}

    def sign_in_as(self, user_id: str) -> "Client":
        """A new session for a profile that is in the store, without a code."""
        self._keep(start_session(user_id))
        return self

    def _keep(self, cookies: list[str]) -> None:
        for cookie in cookies:
            name, value = cookie.split(";", 1)[0].split("=", 1)
            if value:
                self.cookies[name] = value
            else:
                self.cookies.pop(name, None)

    def request(
        self, method: str, path: str, body: object = None, headers: dict | None = None, text: str = ""
    ):
        path, _, query = path.partition("?")
        event = {
            "version": "2.0",
            "rawPath": path,
            "rawQueryString": query,
            "headers": {
                "x-app-host": HOST,
                "x-app-ip": "192.0.2.1",
                "origin": f"https://{HOST}",
                **(headers or {}),
            },
            "cookies": [f"{k}={v}" for k, v in self.cookies.items()],
            "requestContext": {"http": {"method": method}},
            "isBase64Encoded": False,
        }
        if query:
            event["queryStringParameters"] = dict(part.split("=", 1) for part in query.split("&"))
        if body is not None:
            event["body"] = json.dumps(body)
        elif text:
            event["body"] = text
        answer = handler(event)
        self._keep(answer["cookies"])
        data = json.loads(answer["body"]) if answer.get("body") else None
        return SimpleNamespace(status=answer["statusCode"], json=data, headers=answer["headers"], raw=answer)

    def get(self, path: str, **kw):
        return self.request("GET", path, **kw)

    def post(self, path: str, body: object = None, **kw):
        return self.request("POST", path, {} if body is None else body, **kw)

    def put(self, path: str, body: object = None, **kw):
        return self.request("PUT", path, {} if body is None else body, **kw)

    def delete(self, path: str, **kw):
        return self.request("DELETE", path, **kw)


@pytest.fixture(autouse=True)
def store():
    """The app's own MemoryStore, empty for every test."""
    db.clear()
    config.use(owner_email=OWNER, gmail_user="sender@example.com", gmail_password="not-a-real-password")
    return db


removed: list[str] = []  # the Message-ID of every mail taken out of the sender's mailbox
bounces: list[EmailMessage] = []  # reports in it that a mail did not arrive


@pytest.fixture(autouse=True)
def outbox(monkeypatch) -> list[EmailMessage]:
    """Every mail the app sends. Nothing leaves the machine."""
    sent: list[EmailMessage] = []

    class FakeSmtp:
        def __init__(self, *args, **kwargs) -> None: ...

        def __enter__(self):
            return self

        def __exit__(self, *args) -> None: ...

        def send_message(self, message: EmailMessage, *args, **kwargs) -> None:
            sent.append(message)

        def login(self, *args) -> None: ...

        def starttls(self, *args, **kwargs) -> None: ...

        def quit(self) -> None: ...

        def close(self) -> None: ...

    class FakeImap:
        """Gmail's mailbox over IMAP. A sent mail is in All Mail until it is moved to Trash."""

        def __init__(self, *args, **kwargs) -> None:
            self.folder = ""

        def login(self, *args) -> None: ...

        def logout(self) -> None: ...

        def list(self):
            uses = ("All", "Junk", "Trash")
            return "OK", [f'(\\HasNoChildren \\{use}) "/" "[Gmail]/{use}"'.encode() for use in uses]

        def select(self, folder: str):
            self.folder = folder.strip('"').split("/")[1]
            return "OK", [b""]

        def uid(self, command: str, *args):
            mails = [*sent, *bounces]
            here = [
                n for n in range(len(mails))
                if n not in removed_uids and (self.folder == "Trash") == (n in trashed)
            ]  # fmt: skip
            if command == "SEARCH":
                if args[0] == "HEADER":
                    wanted = args[-1].strip('"')
                    found = [n for n in here if mails[n]["Message-ID"] == wanted]
                else:  # what a mail system sent
                    found = [n for n in here if n >= len(sent) and "mailer-daemon" in mails[n]["From"]]
                return "OK", [" ".join(map(str, found)).encode()]
            if command == "FETCH":
                return "OK", [(b"", bytes(mails[int(args[0])])), b")"]
            for number in map(int, args[0].split(b",")):
                if command == "MOVE":
                    trashed.add(number)
                if command == "EXPUNGE":
                    removed_uids.add(number)
                    removed.append(mails[number]["Message-ID"])
            return "OK", [b""]

    trashed: set[int] = set()
    removed_uids: set[int] = set()
    bounces.clear()
    removed.clear()
    monkeypatch.setattr(imaplib, "IMAP4_SSL", FakeImap)
    monkeypatch.setattr(smtplib, "SMTP", FakeSmtp)
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSmtp)
    return sent


@pytest.fixture
def client() -> Client:
    return Client()


@pytest.fixture
def new_client() -> type[Client]:
    """For tests with more than one browser."""
    return Client
