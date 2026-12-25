"""Router, JSON, errors, sessions and cookies for Lambda payload format 2.0.

@route("PUT", "/api/loans/:id")          # auth="user" (default), "owner", "key" or None
def change(req): return {...}            # dict, None (204) or Response
"""

import base64
import gzip
import hashlib
import hmac
import json
import re
import secrets
import time
import traceback
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, NamedTuple

from app import config, counts
from app.store import db

ACCESS_SECONDS = 15 * 60
REFRESH_SECONDS = 30 * 86400  # again at every renewal: only a month away signs someone out
GRACE_SECONDS = 60  # how long a replaced refresh token still works; longer than any request takes
MAX_BODY = 64 * 1024
COMPRESS_FROM = 1024  # bytes; less is not worth the work

_TOKEN = re.compile(r"([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})")
_KEY = re.compile(r"kolla_([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{43})")


class ApiError(Exception):
    def __init__(self, status: int, code: str) -> None:
        super().__init__(code)
        self.status = status
        self.code = code


@dataclass
class Response:
    body: dict[str, Any] | bytes | None = None  # bytes need a content-type in headers
    status: int = 200
    cookies: list[str] = field(default_factory=list)
    headers: dict[str, str] = field(default_factory=dict)


@dataclass
class Request:
    method: str
    path: str
    host: str  # public host, e.g. for links and the passkey relying party
    ip: str  # the viewer; like host, always set by the CloudFront Function
    query: dict[str, str]
    cookies: dict[str, str]
    params: dict[str, str] = field(default_factory=dict)
    json: dict[str, Any] = field(default_factory=dict)
    text: str = ""  # the body of a call with a key: plain text, not JSON
    user: dict[str, Any] = field(default_factory=dict)  # the PROFILE item when signed in
    key: dict[str, Any] = field(default_factory=dict)  # the WAITKEY item when a phone called with its key


Handler = Callable[[Request], dict[str, Any] | Response | None]


@dataclass(frozen=True)
class Route:
    method: str
    path: str
    pattern: re.Pattern[str]
    auth: str | None
    run: Handler


_routes: list[Route] = []


def route(method: str, path: str, auth: str | None = "user") -> Callable[[Handler], Handler]:
    pattern = re.compile(re.sub(r":(\w+)", r"(?P<\1>[A-Za-z0-9_-]{1,64})", path))

    def add(run: Handler) -> Handler:
        _routes.append(Route(method, path, pattern, auth, run))
        _routes.sort(key=lambda r: ":" in r.path)  # fixed paths win over /:id
        return run

    return add


def handle(event: dict[str, Any]) -> dict[str, Any]:
    started = time.perf_counter()
    method = event["requestContext"]["http"]["method"]
    log: dict[str, Any] = {"method": method, "route": None}
    renewed: list[str] = []  # sent with every answer, also an error: the old cookies stop working
    try:
        response = _dispatch(event, method, log, renewed)
    except ApiError as error:
        log["error"] = error.code
        response = Response({"error": error.code}, error.status)
    except Exception as error:
        # Type and place only: messages can hold personal or financial data.
        log["error"] = type(error).__name__
        log["trace"] = [f"{f.filename}:{f.lineno}" for f in traceback.extract_tb(error.__traceback__)[-6:]]
        response = Response({"error": "server_error"}, 500)
        if type(error).__module__.split(".")[0] != "botocore":  # AWS trouble has its own alarms
            counts.problem("errors")
    response.cookies = response.cookies or renewed  # signing out wins over renewal
    log |= {"status": response.status, "ms": round((time.perf_counter() - started) * 1000, 1)}
    print(json.dumps(log, separators=(",", ":")), flush=True)
    return _answer(response, event.get("headers") or {})


def _dispatch(event: dict[str, Any], method: str, log: dict[str, Any], renewed: list[str]) -> Response:
    path = event["rawPath"]
    for found in _routes:
        if found.method == method and (match := found.pattern.fullmatch(path)):
            break
    else:
        raise ApiError(404, "not_found")
    log["route"] = found.path

    headers = event.get("headers") or {}
    req = Request(
        method=method,
        path=path,
        host=headers.get("x-app-host", ""),
        ip=headers.get("x-app-ip", ""),
        query=event.get("queryStringParameters") or {},
        cookies=dict(c.split("=", 1) for c in event.get("cookies") or [] if "=" in c),
        params=match.groupdict(),
    )
    if found.auth == "key":
        _load_key(req, headers.get("x-kolla-key", ""))
        req.text = _text(event)
    elif method != "GET":
        scheme = "http" if config.DEV else "https"
        if not req.host or headers.get("origin") != f"{scheme}://{req.host}":
            raise ApiError(403, "bad_origin")
        req.json = _body(event)

    if found.auth and found.auth != "key":
        renewed += _load_session(req)
        # An earlier owner keeps the role until the new one signs in, but must not keep the owner's pages.
        if found.auth == "owner" and (
            req.user["role"] != "owner" or req.user["email"] != config.owner_email()
        ):
            raise ApiError(403, "forbidden")

    result = found.run(req)
    return result if isinstance(result, Response) else Response(result, 204 if result is None else 200)


def _raw(event: dict[str, Any]) -> bytes:
    raw = event.get("body") or ""
    if len(raw) > MAX_BODY:
        raise ApiError(413, "too_large")
    return base64.b64decode(raw) if event.get("isBase64Encoded") else raw.encode("utf-8", "ignore")


def _text(event: dict[str, Any]) -> str:
    return _raw(event).decode("utf-8", "replace")


def _body(event: dict[str, Any]) -> dict[str, Any]:
    raw = _raw(event)
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except (ValueError, RecursionError):
        raise ApiError(400, "bad_json") from None
    if not isinstance(data, dict):
        raise ApiError(400, "bad_json")
    return data


def _answer(response: Response, asked: dict[str, str]) -> dict[str, Any]:
    answer: dict[str, Any] = {
        "statusCode": response.status,
        "headers": {"cache-control": "no-store"} | response.headers,
        "cookies": response.cookies,
    }
    if isinstance(response.body, bytes):
        answer["body"] = base64.b64encode(response.body).decode()
        answer["isBase64Encoded"] = True
    elif response.body is not None:
        answer["headers"]["content-type"] = "application/json"
        text = json.dumps(response.body, separators=(",", ":"), ensure_ascii=False)
        data = text.encode()
        if len(data) >= COMPRESS_FROM and "gzip" in asked.get("accept-encoding", ""):
            answer["headers"] |= {"content-encoding": "gzip", "vary": "accept-encoding"}
            answer["body"] = base64.b64encode(gzip.compress(data, 6, mtime=0)).decode()
            answer["isBase64Encoded"] = True
        else:
            answer["body"] = text
    return answer


# Sessions: two cookies, each "<user id>.<session id>.<secret>". The table holds only hashes of the secrets.
# The access cookie works for a quarter of an hour. Then the refresh cookie renews both, inside whatever
# request comes next. One that was replaced long ago can only be a copy, and ends the session.


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(user_id: str) -> list[str]:
    """Create a session and return its cookies, for Response(cookies=...)."""
    session_id = secrets.token_urlsafe(16)
    access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    now = int(time.time())
    db.put(
        {
            "pk": f"U#{user_id}",
            "sk": f"S#{session_id}",
            "access": hash_token(access),
            "access_expires": now + ACCESS_SECONDS,
            "refresh": hash_token(refresh),
            "previous": None,
            "rotated_at": now,
            "created": now,
            "ttl": now + REFRESH_SECONDS,
        }
    )
    return _session_cookies(user_id, session_id, access, refresh)


def separate_session(req: Request) -> list[str]:
    """A new session for the same person, beside the one the request names. That one is left as it is.
    Only with the refresh cookie: the access cookie is meant to be worthless after a quarter of an hour."""
    refresh = _token(req, "refresh")
    session = refresh and db.get(f"U#{refresh.user_id}", f"S#{refresh.session_id}")
    # The renewal in this very request may just have replaced it.
    if not session or not (_matches(refresh, session["refresh"]) or _matches(refresh, session["previous"])):
        raise ApiError(409, "not_renewable")
    return start_session(refresh.user_id)


def end_session(req: Request) -> list[str]:
    """Delete the session the request names, if any, and return the cookies that clear it in the browser."""
    if named := _token(req, "refresh") or _token(req, "access"):
        db.delete(f"U#{named.user_id}", f"S#{named.session_id}")
    return [cookie("access", "", 0), cookie("refresh", "", 0)]


class _Token(NamedTuple):
    user_id: str
    session_id: str
    secret: str


def _token(req: Request, name: str) -> _Token | None:
    match = _TOKEN.fullmatch(req.cookies.get(cookie_name(name), ""))
    return _Token(*match.groups()) if match else None


def _session_cookies(user_id: str, session_id: str, access: str, refresh: str) -> list[str]:
    return [
        cookie("access", f"{user_id}.{session_id}.{access}", ACCESS_SECONDS),
        cookie("refresh", f"{user_id}.{session_id}.{refresh}", REFRESH_SECONDS),
    ]


def _load_session(req: Request) -> list[str]:
    """Set req.user, or raise 401. Returns new cookies when the session was renewed."""
    access, refresh = _token(req, "access"), _token(req, "refresh")
    named = refresh or access
    if not named:
        raise ApiError(401, "unauthorized")
    if access and access[:2] != named[:2]:
        access = None  # left over from another session
    pk, sk = f"U#{named.user_id}", f"S#{named.session_id}"

    for _ in range(3):  # again when another request renewed the session at the same moment
        user, session = db.get_many([(pk, "PROFILE"), (pk, sk)])
        # sessions_from (epoch seconds) is set when a user is disabled, so old sessions stay dead afterwards.
        if (
            not user
            or not session
            or user.get("status") == "disabled"
            or session["created"] < (user.get("sessions_from") or 0)
        ):
            raise ApiError(401, "unauthorized")
        req.user = user
        now = int(time.time())
        if access and _matches(access, session["access"]) and session["access_expires"] > now:
            return []
        if not refresh:
            raise ApiError(401, "unauthorized")
        if _matches(refresh, session["previous"]):
            if now - session["rotated_at"] <= GRACE_SECONDS:
                return []  # a request sent at the same time already carries the new cookies
            # Otherwise that answer never reached the browser, so renew once more.
        elif not _matches(refresh, session["refresh"]):
            db.delete(pk, sk)
            print("session ended: unknown refresh token")
            raise ApiError(401, "unauthorized")

        new_access, new_refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        changes = {
            "access": hash_token(new_access),
            "access_expires": now + ACCESS_SECONDS,
            "refresh": hash_token(new_refresh),
            "previous": hash_token(refresh.secret),
            "rotated_at": now,
            "ttl": now + REFRESH_SECONDS,
        }
        if db.update(pk, sk, changes, expect={"refresh": session["refresh"]}):
            return _session_cookies(named.user_id, named.session_id, new_access, new_refresh)
    raise RuntimeError("the session could not be renewed")


# The phone's key: "kolla_<user id>.<secret>" in x-kolla-key, because CloudFront puts its own signature in
# Authorization. It opens only routes with auth="key". They need no Origin check: they ignore cookies, and
# another site cannot send this header.


def new_key(user: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """A key to show once, and the item that recognises it. One per person: it replaces the one before."""
    secret = secrets.token_urlsafe(32)
    item = {"pk": f"U#{user['id']}", "sk": "WAITKEY", "hash": hash_token(secret), "used": False}
    return f"kolla_{user['id']}.{secret}", item | {"sessions_from": user.get("sessions_from")}


def key_works(user: dict[str, Any], key: dict[str, Any]) -> bool:
    """Signing out everywhere and being turned off set a new sessions_from, which ends the key for good.
    Also a key that a call already under way saves a moment later."""
    return user["status"] == "active" and key["sessions_from"] == user.get("sessions_from")


def _load_key(req: Request, sent: str) -> None:
    """Set req.user and req.key, or raise 401."""
    if not sent:
        raise ApiError(401, "no_key")
    if match := _KEY.fullmatch(sent):
        user_id, secret = match.groups()
        user, key = db.get_many([(f"U#{user_id}", "PROFILE"), (f"U#{user_id}", "WAITKEY")])
        if user and key and hmac.compare_digest(hash_token(secret), key["hash"]) and key_works(user, key):
            req.user, req.key = user, key
            return
    raise ApiError(401, "bad_key")


def _matches(token: _Token, hashed: str | None) -> bool:
    return hashed is not None and hmac.compare_digest(hash_token(token.secret), hashed)


def cookie_name(name: str) -> str:
    return name if config.DEV else f"__Host-{name}"


def cookie(name: str, value: str, max_age: int) -> str:
    secure = "" if config.DEV else "; Secure"
    return f"{cookie_name(name)}={value}; Path=/; Max-Age={max_age}; HttpOnly; SameSite=Strict{secure}"
