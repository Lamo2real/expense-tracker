"""Drives the real Lambda handler with payload 2.0 events, on the memory store, with mail captured."""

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
