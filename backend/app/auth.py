"""Sign-in codes, passkeys, invites and the signed-in user's own profile."""

import hmac
import json
import re
import secrets
import time
import unicodedata
from contextlib import suppress
from datetime import UTC, datetime
from ipaddress import ip_address, ip_network
from typing import Any

from app import config, counts, mail
from app.http import (
    ApiError,
    Request,
    Response,
    cookie,
    cookie_name,
    end_session,
    hash_token,
    route,
    separate_session,
    start_session,
)
from app.store import USERS, DynamoStore, Item, Store, db

CODE_SECONDS = 10 * 60
CODE_ATTEMPTS = 5
CODES_KEPT = 3  # a new code leaves the ones just sent valid
INVITE_SECONDS = 7 * 86400
CHALLENGE_SECONDS = 5 * 60
NETWORK_SECONDS = 90 * 86400
MAX_PASSKEYS = 20
MAX_INCOME = 10**11  # öre

# Mails per day. Gmail allows about 500. New addresses have their own share, so made-up ones cannot use up
# the mails of people with an account. Of those, a part is kept for people who ask from a network they have
# signed in from. The rest is kept for the owner's own sign-in and invites.
MAX_MAILS_NEW = 120
MAX_MAILS_KNOWN = 240
MAX_MAILS_AWAY = 180  # of the known ones, from networks new to that person
MAX_MAILS_PASSKEY = 40

# Disabled people get no mail, and sending takes about a second. Every answer takes at least this long,
# so the time does not tell who is disabled.
_CODE_ANSWER_SECONDS = 2.5 if isinstance(db, DynamoStore) else 0

_ATOM = r"[a-z0-9!#$%&'*+/=?^_`{|}~-]+"
_EMAIL = re.compile(rf"(?=[^@]{{1,64}}@){_ATOM}(\.{_ATOM})*@[a-z0-9-]+(\.[a-z0-9-]+)+")
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")  # secrets.token_urlsafe(32)

# Marks that turn the direction of the text around them, and letters that show nothing at all.
_TURNING = re.compile("[\u202a-\u202e\u2066-\u2069]")
_BLANK = "\u115f\u1160\u2800\u3164\uffa0"


def me_json(user: Item) -> dict[str, Any]:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user["name"],
        "role": user["role"],
        "lang": user["lang"],
        "income": user.get("income"),
        "onboarded": user.get("onboarded", False),
        "has_passkey": user.get("has_passkey", False),
        "counted": user.get("counted", True),
        "summary": user.get("summary", True),
    }


def new_invite(store: Store, person: Item) -> str:
    """Create a one-time invite for a PROFILE item and return its token. Earlier invites stop working.
    409 when the person joined, or got another email, a moment ago."""
    token = secrets.token_urlsafe(32)
    hashed = hash_token(token)
    expires = int(time.time()) + INVITE_SECONDS
    changes = {"invite": hashed, "invite_expires": datetime.fromtimestamp(expires, UTC).isoformat()}
    expect = {"status": "invited", "email": person["email"]}
    if not store.update(f"U#{person['id']}", "PROFILE", changes, expect=expect):
        raise ApiError(409, "not_invited")
    store.put(
        {
            "pk": f"INVITE#{hashed}",
            "sk": "INVITE",
            "user_id": person["id"],
            "email": person["email"],
            "ttl": expires,
        }
    )
    return token


def delete_passkeys(store: Store, user_id: str) -> None:
    for key in store.query(f"U#{user_id}", "KEY#"):
        store.delete(f"CRED#{key['sk'].removeprefix('KEY#')}", "USER")
        store.delete(key["pk"], key["sk"])


def revoke_sessions(store: Store, user_id: str) -> None:
    """Sign the user out everywhere, at once. Includes sessions started within the current second."""
    store.update(f"U#{user_id}", "PROFILE", {"sessions_from": int(time.time()) + 1})


def _end_banks(pk: str) -> None:
    from app import bank  # it needs this file

    try:
        bank.end_all(pk)
    except Exception as error:  # the approvals end by themselves too, and must not stop anyone from leaving
        print(f"banks not ended: {type(error).__name__}")


def delete_user(store: Store, user: Item) -> bool:
    """Remove a user and everything they saved. The profile goes last: if something fails on the way, the
    person is still in the owner's list, switched off, and can be deleted again. `deleting` also makes a
    save that is under way take its item back. False when another request removed the profile first."""
    pk = f"U#{user['id']}"
    store.update(pk, "PROFILE", {"status": "disabled", "deleting": True})
    delete_passkeys(store, user["id"])
    _end_banks(pk)
    if user.get("invite"):
        store.delete(f"INVITE#{user['invite']}", "INVITE")
    store.delete_all(f"CODE#{user['email']}")
    store.delete_all(pk, keep="PROFILE")
    link = store.get(f"EMAIL#{user['email']}", "USER")
    if link and link["user_id"] == user["id"]:  # on a second run the address can have a new account
        store.delete(link["pk"], "USER")
    return store.take(pk, "PROFILE") is not None


# Sign in with a code


@route("POST", "/api/auth/code", auth=None)
def send_code(req: Request) -> Response:
    started = time.monotonic()
    email = _email(req)
    network = _network(req.ip)
    _limit_networks("code-ip", req.ip, 20, 3600)
    _limit_networks("code-ip-day", req.ip, 30, 86400)
    _limit(f"code#{email}#{network}", 5, 15 * 60)
    _limit(f"code-day#{email}#{network}", 10, 86400)
    mail.check_ready()
    user = _user_by_email(email)
    # Against mail bombing from many networks. It must not lock people out where they have signed in before.
    at_home = user is not None and db.get(*_network_key(user, network)) is not None
    if not at_home:
        _limit(f"code-all#{email}", 30, 86400)

    # A code works only in the browser that asked for it, so nobody can use up the guesses of someone else.
    browser = req.cookies.get(cookie_name("code"), "")
    if not _TOKEN.fullmatch(browser):
        browser = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(10**6):06}"
    _add_code(email, code, browser)
    if not user or user["status"] != "disabled" or email == config.owner_email():
        # The answer is the same for all, even when the mail fails or the day's mails are used up.
        with suppress(ApiError):
            if email != config.owner_email():
                if not user:
                    _limit_mails("new", MAX_MAILS_NEW)
                elif not at_home:
                    _limit_mails("away", MAX_MAILS_AWAY)
                if user:
                    _limit_mails("known", MAX_MAILS_KNOWN)
            mail.send_code(email, code, user["lang"] if user else _lang(req))
    time.sleep(max(0, started + _CODE_ANSWER_SECONDS - time.monotonic()))
    return Response(status=204, cookies=[cookie("code", browser, CODE_SECONDS)])


@route("POST", "/api/auth/verify", auth=None)
def verify_code(req: Request) -> Response:
    email = _email(req)
    code = req.json.get("code")
    if not isinstance(code, str) or not re.fullmatch(r"[0-9]{6}", code):
        raise ApiError(400, "wrong_code")
    _limit_networks("verify-ip", req.ip, 60, 3600)
    if not _use_code(email, code, req.cookies.get(cookie_name("code"), "")):
        raise ApiError(400, "wrong_code")

    user = _user_by_email(email) or _create_user(email, _lang(req))
    if user["status"] == "disabled" and email == config.owner_email():
        user = _turn_on(user)
    joins = user["status"] == "invited"
    if joins:
        # The code proves the same thing as the invite link: the person can read this mailbox.
        user = db.update(user["pk"], "PROFILE", _active(), expect={"status": "invited", "email": email})
    # While the owner corrects an invited address, its link can point to a profile with the other address.
    if not user or user["status"] != "active" or user["email"] != email:
        raise ApiError(400, "wrong_code")
    if email == config.owner_email():
        user = _as_owner(user)
    if joins:
        counts.joined(user)
    response = _signed_in(req, user)
    response.cookies.append(cookie("code", "", 0))
    return response


def _active() -> Item:
    """What changes in the profile when an invited person joins."""
    joined_on = counts.today().isoformat()
    return {
        "status": "active",
        "joined": True,
        "joined_on": joined_on,
        "invite": None,
        "invite_expires": None,
    }


def _turn_on(user: Item) -> Item:
    """The setting can name someone who was turned off before. Nobody else could turn the new owner on."""
    changes = {
        "status": "active" if user.get("joined", True) else "invited",
        "paused_month": counts.month_of(counts.today()),
    }
    return db.update(user["pk"], "PROFILE", changes, expect={"status": "disabled", "deleting": None}) or user


def _as_owner(user: Item) -> Item:
    """The setting decides who the owner is, also when it was corrected or changed after they signed up.
    There is only one: whoever was the owner before becomes an ordinary user."""
    for other in db.query_users():
        if other["role"] == "owner" and other["id"] != user["id"]:
            db.update(other["pk"], "PROFILE", {"role": "user"})
            _end_banks(other["pk"])  # only the owner can have them, or end them
    if user["role"] == "owner":
        return user
    return db.update(user["pk"], "PROFILE", {"role": "owner"}) or user


def _code_key(email: str, browser: str) -> tuple[str, str]:
    return f"CODE#{email}", hash_token(browser)


def _add_code(email: str, code: str, browser: str) -> None:
    """Add a code to the ones this browser can still use. They share one attempt counter, which starts again
    only together with a fresh list, so asking for more codes does not give more guesses per code."""
    key = _code_key(email, browser)
    now = int(time.time())
    new = {"hash": hash_token(f"{email}:{code}"), "expires": now + CODE_SECONDS}
    for _ in range(10):
        item = db.get(*key)
        if not item:
            fresh = {"pk": key[0], "sk": key[1], "codes": [new], "attempts": 0, "ttl": new["expires"]}
            if db.put(fresh, if_absent=True):
                return
            continue
        usable = item["attempts"] < CODE_ATTEMPTS
        kept = [c for c in item["codes"] if usable and c["expires"] > now][1 - CODES_KEPT :]
        changes = {
            "codes": [*kept, new],
            "attempts": item["attempts"] if kept else 0,
            "ttl": new["expires"],
        }
        if db.update(*key, changes, expect={"codes": item["codes"], "attempts": item["attempts"]}):
            return
    raise ApiError(429, "too_many")


def _use_code(email: str, code: str, browser: str) -> bool:
    """Count the attempt first, then compare, so parallel guesses cannot pass the limit."""
    key = _code_key(email, browser)
    while (item := db.get(*key)) and item["attempts"] < CODE_ATTEMPTS:
        seen = {"codes": item["codes"], "attempts": item["attempts"]}
        if db.update(*key, {"attempts": item["attempts"] + 1}, expect=seen):
            break
    else:
        return False
    wanted, now = hash_token(f"{email}:{code}"), time.time()
    if not any(hmac.compare_digest(c["hash"], wanted) and c["expires"] > now for c in item["codes"]):
        return False
    taken = db.take(*key)
    return taken is not None and any(c["hash"] == wanted for c in taken["codes"])


def _user_by_email(email: str) -> Item | None:
    link = db.get(f"EMAIL#{email}", "USER")
    return db.get(f"U#{link['user_id']}", "PROFILE") if link else None


def _create_user(email: str, lang: str = "sv") -> Item:
    """Anyone may join. The email link comes first and decides the id, so two sign-ins at once
    make one user."""
    link = {"pk": f"EMAIL#{email}", "sk": "USER", "user_id": secrets.token_hex(8)}
    if not db.put(link, if_absent=True):
        link = db.get(link["pk"], "USER") or link
    user_id = link["user_id"]
    now = int(time.time())
    created = datetime.fromtimestamp(now, UTC).isoformat()
    profile = {
        "pk": f"U#{user_id}",
        "sk": "PROFILE",
        "gsi1pk": USERS,
        "gsi1sk": f"{created}#{user_id}",
        "id": user_id,
        "email": email,
        "name": "",
        "role": "owner" if email == config.owner_email() else "user",
        "lang": lang,
        "status": "active",
        "created": created,
        "joined_on": counts.today().isoformat(),
        "sessions_from": now,  # a reused id must not bring old sessions back to life
    }
    if db.put(profile, if_absent=True):
        counts.joined(profile)
        return profile
    return db.get(profile["pk"], "PROFILE") or profile


def _network_key(user: Item, network: str) -> tuple[str, str]:
    """Where we remember that this person signed in from this network. Hashed: we keep no addresses."""
    return user["pk"], f"NET#{hash_token(f'{user["id"]}:{network}')}"


def _signed_in(req: Request, user: Item) -> Response:
    # The session this browser had ends first: a late cookie of it must not bring the other account back.
    end_session(req)
    pk, sk = _network_key(user, _network(req.ip))
    db.put({"pk": pk, "sk": sk, "ttl": int(time.time()) + NETWORK_SECONDS})
    return Response(me_json(user), cookies=start_session(user["id"]))


@route("POST", "/api/auth/logout", auth=None)
def logout(req: Request) -> Response:
    return Response(status=204, cookies=end_session(req))


@route("POST", "/api/auth/separate")
def separate(req: Request) -> Response:
    """iPhones copy the cookies to the app on the home screen. Renewing one copy would end the other,
    so the app gets its own."""
    _limit(f"separate#{req.user['id']}", 10, 86400)
    return Response(status=204, cookies=separate_session(req))


@route("POST", "/api/auth/logout-all")
def logout_everywhere(req: Request) -> Response:
    """For a lost phone or an unwanted passkey: every session and passkey stops working, this one too."""
    revoke_sessions(db, req.user["id"])
    delete_passkeys(db, req.user["id"])
    db.update(req.user["pk"], "PROFILE", {"has_passkey": False})
    return Response(status=204, cookies=end_session(req))


# Invites


@route("POST", "/api/invite/peek", auth=None)
def peek_invite(req: Request) -> dict[str, Any]:
    _, user = _invite(req)
    return {"name": user["name"], "email": user["email"], "lang": user["lang"]}


@route("POST", "/api/invite/accept", auth=None)
def accept_invite(req: Request) -> Response:
    name = _name(req.json.get("name"))
    invite, user = _invite(req)
    # This step works once: it needs the invite's hash in the profile, and removes it.
    expect = {"status": "invited", "invite": user["invite"], "email": invite["email"]}
    user = db.update(user["pk"], "PROFILE", _active() | {"name": name}, expect=expect)
    if not user:
        raise ApiError(400, "invite_invalid")
    db.delete(invite["pk"], "INVITE")
    counts.joined(user)
    return _signed_in(req, user)


def _invite(req: Request) -> tuple[Item, Item]:
    """The invite and its user. Only the newest invite counts, and only for the email it was sent to."""
    token = req.json.get("token")
    if not isinstance(token, str) or not _TOKEN.fullmatch(token):
        raise ApiError(400, "invite_invalid")
    if invite := db.get(f"INVITE#{hash_token(token)}", "INVITE"):
        user = db.get(f"U#{invite['user_id']}", "PROFILE")
        if (
            user
            and user["status"] == "invited"
            and user.get("invite") == invite["pk"].removeprefix("INVITE#")
            and user["email"] == invite["email"]
        ):
            return invite, user
    raise ApiError(400, "invite_invalid")


# Passkeys. webauthn is imported on use: most requests never need it.
# On Lambda, main.py loads it into the snapshot.


@route("POST", "/api/passkey/options")
def add_passkey_options(req: Request) -> dict[str, Any]:
    import webauthn
    from webauthn.helpers import base64url_to_bytes, structs

    user = req.user
    keys = _passkeys_with_room(user)
    options = webauthn.generate_registration_options(
        rp_id=_rp_id(req),
        rp_name="Kolla",
        user_id=user["id"].encode(),
        user_name=user["email"],
        user_display_name=user["name"] or user["email"],
        challenge=_new_challenge(user["id"]),
        authenticator_selection=structs.AuthenticatorSelectionCriteria(
            resident_key=structs.ResidentKeyRequirement.REQUIRED,
            user_verification=structs.UserVerificationRequirement.REQUIRED,
        ),
        exclude_credentials=[
            structs.PublicKeyCredentialDescriptor(id=base64url_to_bytes(key["sk"].removeprefix("KEY#")))
            for key in keys
        ],
    )
    return json.loads(webauthn.options_to_json(options))


def _passkeys_with_room(user: Item) -> list[Item]:
    keys = db.query(user["pk"], "KEY#")
    if len(keys) >= MAX_PASSKEYS:
        raise ApiError(400, "too_many_passkeys")
    return keys


@route("POST", "/api/passkey/verify")
def add_passkey(req: Request) -> dict[str, Any]:
    import webauthn
    from webauthn.helpers import bytes_to_base64url
    from webauthn.helpers.exceptions import WebAuthnException

    user = req.user
    challenge = _take_challenge(req, user["id"])
    try:
        verified = webauthn.verify_registration_response(
            credential=req.json,
            expected_challenge=challenge,
            expected_rp_id=_rp_id(req),
            expected_origin=_origin(req),
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError):
        raise ApiError(400, "passkey_failed") from None
    credential_id = bytes_to_base64url(verified.credential_id)
    if len(credential_id) > 1000:  # must fit in a DynamoDB sort key
        raise ApiError(400, "passkey_failed")
    _passkeys_with_room(user)  # again: many options can have been asked for before the first was used
    credential = {
        "pk": f"CRED#{credential_id}",
        "sk": "USER",
        "user_id": user["id"],
        "public_key": verified.credential_public_key,
        "sign_count": verified.sign_count,
    }
    # This check comes first: nobody may list, and so later delete, a credential that belongs to someone else.
    if not db.put(credential, if_absent=True):
        raise ApiError(409, "passkey_exists")
    key = {"pk": user["pk"], "sk": f"KEY#{credential_id}", "created": int(time.time())}
    db.put(key)
    # Written first, then checked: signing out everywhere at this moment either finds the passkey or stops it.
    expect = {"status": "active", "sessions_from": user.get("sessions_from")}
    user = db.update(user["pk"], "PROFILE", {"has_passkey": True}, expect=expect)
    if not user:
        db.delete(credential["pk"], "USER")
        db.delete(key["pk"], key["sk"])
        raise ApiError(401, "unauthorized")
    # The passkey works either way, so a mail that fails does not fail the call.
    with suppress(ApiError):
        _limit(f"passkey-mail#{user['id']}", 3, 86400)
        _limit_mails("passkey", MAX_MAILS_PASSKEY)
        mail.send_passkey_added(user["email"], user["lang"])
    return me_json(user)


@route("POST", "/api/auth/passkey/options", auth=None)
def passkey_options(req: Request) -> dict[str, Any]:
    import webauthn
    from webauthn.helpers.structs import UserVerificationRequirement

    _limit_networks("passkey-ip", req.ip, 60, 600)
    options = webauthn.generate_authentication_options(
        rp_id=_rp_id(req),
        challenge=_new_challenge(None),
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return json.loads(webauthn.options_to_json(options))


@route("POST", "/api/auth/passkey/verify", auth=None)
def passkey_sign_in(req: Request) -> Response:
    import webauthn
    from webauthn.helpers import bytes_to_base64url
    from webauthn.helpers.exceptions import WebAuthnException

    challenge = _take_challenge(req, None)
    credential_id = req.json.get("id")
    if not isinstance(credential_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,1000}", credential_id):
        raise ApiError(400, "passkey_failed")
    credential = db.get(f"CRED#{credential_id}", "USER")
    if not credential:  # removed by signing out everywhere or deleting the account
        raise ApiError(400, "passkey_unknown")
    user = db.get(f"U#{credential['user_id']}", "PROFILE")
    if not user or user["status"] != "active":
        raise ApiError(400, "passkey_failed")
    if req.json["response"].get("userHandle") not in (None, bytes_to_base64url(user["id"].encode())):
        raise ApiError(400, "passkey_failed")
    try:
        verified = webauthn.verify_authentication_response(
            credential=req.json,
            expected_challenge=challenge,
            expected_rp_id=_rp_id(req),
            expected_origin=_origin(req),
            credential_public_key=credential["public_key"],
            credential_current_sign_count=credential["sign_count"],
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError):
        raise ApiError(400, "passkey_failed") from None
    if verified.new_sign_count != credential["sign_count"]:
        db.update(credential["pk"], "USER", {"sign_count": verified.new_sign_count})
    return _signed_in(req, user)


def _rp_id(req: Request) -> str:
    return req.host.split(":", 1)[0]


def _origin(req: Request) -> str:
    return f"{'http' if config.DEV else 'https'}://{req.host}"


def _new_challenge(user_id: str | None) -> bytes:
    """Remember a one-time challenge. user_id is who may add a passkey with it; None means sign-in."""
    from webauthn.helpers import bytes_to_base64url

    challenge = secrets.token_bytes(32)
    db.put(
        {
            "pk": f"CHAL#{bytes_to_base64url(challenge)}",
            "sk": "CHAL",
            "user_id": user_id,
            "ttl": int(time.time()) + CHALLENGE_SECONDS,
        }
    )
    return challenge


def _take_challenge(req: Request, user_id: str | None) -> bytes:
    """The challenge that the browser signed, if we made it for this use. It works once."""
    from webauthn.helpers import base64url_to_bytes

    try:
        challenge = json.loads(base64url_to_bytes(req.json["response"]["clientDataJSON"]))["challenge"]
        known = re.fullmatch(r"[A-Za-z0-9_-]{43}", challenge)
    except (KeyError, TypeError, ValueError, AttributeError, RecursionError):
        known = None
    item = db.take(f"CHAL#{challenge}", "CHAL") if known else None
    if not item or item["user_id"] != user_id:
        raise ApiError(400, "passkey_failed")
    return base64url_to_bytes(challenge)


# The signed-in user


@route("PUT", "/api/me")
def change_me(req: Request) -> dict[str, Any]:
    changes: Item = {}
    if "name" in req.json:
        changes["name"] = _name(req.json["name"])
    if "lang" in req.json:
        if req.json["lang"] not in ("sv", "en"):
            raise ApiError(400, "bad_lang")
        changes["lang"] = req.json["lang"]
    if "income" in req.json:
        income = req.json["income"]
        if income is not None and (type(income) is not int or not 0 <= income <= MAX_INCOME):
            raise ApiError(400, "bad_income")
        changes["income"] = income
    if "onboarded" in req.json:
        if type(req.json["onboarded"]) is not bool:
            raise ApiError(400, "bad_onboarded")
        changes["onboarded"] = req.json["onboarded"]
    if "counted" in req.json:
        if type(req.json["counted"]) is not bool:
            raise ApiError(400, "bad_counted")
        changes["counted"] = req.json["counted"]
    if "summary" in req.json:
        if type(req.json["summary"]) is not bool:
            raise ApiError(400, "bad_summary")
        changes["summary"] = req.json["summary"]
    if not changes:
        return me_json(req.user)
    user = db.update(req.user["pk"], "PROFILE", changes)
    if not user:
        raise ApiError(401, "unauthorized")  # deleted a moment ago
    return me_json(user)


@route("DELETE", "/api/me")
def delete_me(req: Request) -> Response:
    if req.user["role"] == "owner":
        raise ApiError(403, "forbidden")
    if delete_user(db, req.user):
        counts.closed()
    return Response(status=204, cookies=end_session(req))


# Input and rate limits


def _email(req: Request) -> str:
    email = req.json.get("email")
    email = email.strip().lower() if isinstance(email, str) else ""
    if len(email) > 254 or not _EMAIL.fullmatch(email):
        raise ApiError(400, "bad_email")
    return email


def _lang(req: Request) -> str:
    """The language of the sign-in page, for someone who has no account yet."""
    return "en" if req.json.get("lang") == "en" else "sv"


def _name(value: Any) -> str:
    """The name of a person or a cost: one line that shows something. Joined emoji and Persian need invisible
    joiners, so those are fine; control characters, broken surrogates and turned text are not."""
    name = " ".join(value.split()) if isinstance(value, str) else ""
    kinds = {unicodedata.category(c) for c in name if c not in _BLANK}
    # Cn: an emoji newer than Python's own tables.
    visible = any(kind[0] in "LNPS" or kind == "Cn" for kind in kinds)
    if not visible or len(name) > 80 or kinds & {"Cc", "Cs"} or _TURNING.search(name):
        raise ApiError(400, "bad_name")
    return name


def _network(ip: str) -> str:
    """One home is one IPv4 address, or a whole /64 of IPv6 addresses."""
    try:
        address = ip_address(ip)
    except ValueError:
        return "unknown"
    return str(ip_network((address, 64), strict=False)) if address.version == 6 else ip


def _limit(key: str, most: int, seconds: int) -> None:
    """Allow `most` calls per window of `seconds`, counted without races. Then 429.
    Hashed: keys hold emails and networks, and we keep neither."""
    pk = f"RATE#{hash_token(key)}"
    for _ in range(2):  # the second time for when others start the window at the same moment
        if db.increment(pk, "RATE", "count", below=most):
            return
        new = {"pk": pk, "sk": "RATE", "count": 1, "ttl": int(time.time()) + seconds}
        if db.put(new, if_absent=True):
            return
    raise ApiError(429, "too_many")


def _limit_networks(name: str, ip: str, most: int, seconds: int) -> None:
    """Per network. An IPv6 line often gets 256 networks (a /56), so those are also counted together."""
    network = _network(ip)
    _limit(f"{name}#{network}", most, seconds)
    if ":" in network:
        _limit(f"{name}#{ip_network(network).supernet(new_prefix=56)}", most, seconds)


def _limit_mails(share: str, most: int) -> None:
    try:
        _limit(f"mails-{share}", most, 86400)
    except ApiError:
        print(f"mail failed: no {share} mails left today")  # an alarm looks for "mail failed"
        counts.problem("mail")
        raise
