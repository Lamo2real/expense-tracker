"""Router, JSON, errors, sessions and cookies for Lambda payload format 2.0.

@route("PUT", "/api/loans/:id")          # auth="user" (default), "owner" or None
def change(req): return {...}            # dict, None (204) or Response
"""

import base64
import gzip
import hashlib
import json
import re
import secrets
import time
import traceback
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app import config
from app.store import db

SESSION_SECONDS = 90 * 86400
MAX_BODY = 64 * 1024
COMPRESS_FROM = 1024  # bytes; less is not worth the work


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
    user: dict[str, Any] = field(default_factory=dict)  # the PROFILE item when signed in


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
    try:
        response = _dispatch(event, method, log)
    except ApiError as error:
        log["error"] = error.code
        response = Response({"error": error.code}, error.status)
    except Exception as error:
        # Type and place only: messages can hold personal or financial data.
        log["error"] = type(error).__name__
        log["trace"] = [f"{f.filename}:{f.lineno}" for f in traceback.extract_tb(error.__traceback__)[-6:]]
        response = Response({"error": "server_error"}, 500)
    log |= {"status": response.status, "ms": round((time.perf_counter() - started) * 1000, 1)}
    print(json.dumps(log, separators=(",", ":")), flush=True)
    return _answer(response, event.get("headers") or {})


def _dispatch(event: dict[str, Any], method: str, log: dict[str, Any]) -> Response:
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
    if method != "GET":
        scheme = "http" if config.DEV else "https"
        if not req.host or headers.get("origin") != f"{scheme}://{req.host}":
            raise ApiError(403, "bad_origin")
        req.json = _body(event)

    renewed = None
    if found.auth:
        renewed = _load_session(req)
        if found.auth == "owner" and req.user["role"] != "owner":
            raise ApiError(403, "forbidden")

    result = found.run(req)
    response = result if isinstance(result, Response) else Response(result, 204 if result is None else 200)
    if renewed and not response.cookies:
        response.cookies.append(renewed)
    return response


def _body(event: dict[str, Any]) -> dict[str, Any]:
    raw = event.get("body") or ""
    if len(raw) > MAX_BODY:
        raise ApiError(413, "too_large")
    if not raw:
        return {}
    try:
        data = json.loads(base64.b64decode(raw) if event.get("isBase64Encoded") else raw)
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


# Sessions: the cookie holds a random token, the table only its hash.


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(user_id: str) -> str:
    """Create a session and return its cookie, for Response(cookies=[...])."""
    token = secrets.token_urlsafe(32)
    db.put(
        {
            "pk": f"S#{hash_token(token)}",
            "sk": "SESSION",
            "user_id": user_id,
            "created": int(time.time()),
            "ttl": int(time.time()) + SESSION_SECONDS,
        }
    )
    return cookie("session", token, SESSION_SECONDS)


def end_session(req: Request) -> str:
    """Delete the current session, if any, and return the cookie that clears it in the browser."""
    if token := req.cookies.get(cookie_name("session")):
        db.delete(f"S#{hash_token(token)}", "SESSION")
    return cookie("session", "", 0)


def _load_session(req: Request) -> str | None:
    """Set req.user, or raise 401. Returns a fresh cookie when the session was extended (once a day)."""
    token = req.cookies.get(cookie_name("session"))
    session = db.get(f"S#{hash_token(token)}", "SESSION") if token else None
    user = db.get(f"U#{session['user_id']}", "PROFILE") if session else None
    # sessions_from (epoch seconds) is set when a user is disabled, so old sessions stay dead if re-enabled.
    if not user or user.get("status") == "disabled" or session["created"] < (user.get("sessions_from") or 0):
        raise ApiError(401, "unauthorized")
    req.user = user
    expires = int(time.time()) + SESSION_SECONDS
    if expires - session["ttl"] < 86400:
        return None
    db.update(session["pk"], "SESSION", {"ttl": expires})
    return cookie("session", token, SESSION_SECONDS)


def cookie_name(name: str) -> str:
    return name if config.DEV else f"__Host-{name}"


def cookie(name: str, value: str, max_age: int) -> str:
    secure = "" if config.DEV else "; Secure"
    return f"{cookie_name(name)}={value}; Path=/; Max-Age={max_age}; HttpOnly; SameSite=Strict{secure}"
