"""The owner's list of people: invite, change, disable and delete.

Every answer is a Person: who someone is, never anything about their money.
"""

import secrets
import time
from datetime import UTC, datetime
from typing import Any

from app import auth, config, counts, mail
from app.http import ApiError, Request, route
from app.store import USERS, Item, db


def person_json(user: Item) -> dict[str, Any]:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user["name"],
        "role": user["role"],
        "status": user["status"],
        "created": user["created"][:10],  # the day, not the time
        "invite_expires": user.get("invite_expires") if user["status"] == "invited" else None,
    }


@route("GET", "/api/people", auth="owner")
def list_people(req: Request) -> dict[str, Any]:
    return {"people": [person_json(user) for user in db.query_users()]}


@route("POST", "/api/people", auth="owner")
def add_person(req: Request) -> dict[str, Any]:
    email = auth._email(req)
    name = auth._name(req.json.get("name"))
    lang = req.json.get("lang")
    if lang not in ("sv", "en"):
        raise ApiError(400, "bad_lang")
    return _send_invite(req, _create(email, name, lang))


@route("PUT", "/api/people/:id", auth="owner")
def change_person(req: Request) -> dict[str, Any]:
    person = _person(req)
    name = auth._name(req.json["name"]) if "name" in req.json else person["name"]
    email = auth._email(req) if "email" in req.json else person["email"]
    status = req.json.get("status", person["status"])
    if status != person["status"] and status not in ("active", "disabled"):
        raise ApiError(400, "bad_status")
    # The owner signs in with the configured owner email, and must not be locked out.
    if person["role"] == "owner" and (email != person["email"] or status != person["status"]):
        raise ApiError(403, "forbidden")

    if email != person["email"]:
        person = _change_email(person, email)
    if name != person["name"]:
        person = _update(person, {"name": name})
    paused = {"paused_month": counts.month_of(counts.today())}  # also when turned on again
    if status == "disabled" and person["status"] != "disabled":
        _update(person, {"status": "disabled"} | paused)
        auth.revoke_sessions(db, person["id"])
    elif status == "active" and person["status"] == "disabled":
        # Only someone who never joined can be invited again: the email of an invite can be changed.
        # A person whose deletion was cut short stays off, and can only be deleted again.
        changes = {"status": "active" if person.get("joined", True) else "invited"}
        _update(person, changes | paused, expect={"status": "disabled", "deleting": None})
    return person_json(_person(req))


@route("POST", "/api/people/:id/invite", auth="owner")
def resend_invite(req: Request) -> dict[str, Any]:
    person = _person(req)
    if person["status"] != "invited":
        raise ApiError(409, "not_invited")
    return _send_invite(req, person)


@route("DELETE", "/api/people/:id", auth="owner")
def delete_person(req: Request) -> None:
    person = _person(req)
    if person["role"] == "owner":
        raise ApiError(403, "forbidden")
    _drop_invite(person)
    auth.delete_user(db, person)


def _person(req: Request) -> Item:
    person = db.get(f"U#{req.params['id']}", "PROFILE")
    if not person:
        raise ApiError(404, "not_found")
    return person


def _update(person: Item, changes: Item, *, expect: Item | None = None) -> Item:
    changed = db.update(person["pk"], "PROFILE", changes, expect=expect)
    if changed:
        return changed
    if db.get(person["pk"], "PROFILE"):
        raise ApiError(409, "conflict")
    raise ApiError(404, "not_found")  # deleted a moment ago


def _create(email: str, name: str, lang: str) -> Item:
    """The email link is written first and decides the id, so an email can only ever get one profile.
    A link left without a profile by a crash is completed by the next try."""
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
        "name": name,
        "role": "user",
        "lang": lang,
        "status": "invited",
        "joined": False,  # true for good from the first sign-in
        "created": created,
        "sessions_from": now,  # a reused id must not bring old sessions back to life
    }
    if not db.put(profile, if_absent=True):
        raise ApiError(409, "email_taken")
    return profile


def _change_email(person: Item, email: str) -> Item:
    """Correct the address of someone who has not joined. The email is the sign-in, so for anyone who has
    joined this would hand their expenses to whoever reads the new mailbox.

    Claim the new email, free the old one, then change the profile. After a crash halfway, the old
    address no longer signs in and the same change can be sent again."""
    if person["status"] != "invited" or person.get("joined"):
        raise ApiError(409, "already_joined")
    new_link = {"pk": f"EMAIL#{email}", "sk": "USER", "user_id": person["id"]}
    if not db.put(new_link, if_absent=True):
        existing = db.get(new_link["pk"], "USER")
        if not existing or existing["user_id"] != person["id"]:
            raise ApiError(409, "email_taken")
    old_link = new_link | {"pk": f"EMAIL#{person['email']}"}
    db.delete(old_link["pk"], "USER")
    changes = {"email": email, "invite_expires": None}
    expect = {"email": person["email"], "status": "invited"}
    if changed := db.update(person["pk"], "PROFILE", changes, expect=expect):
        _drop_invite(person)  # it went to the old address
        return changed
    current = db.get(person["pk"], "PROFILE")
    if current and current["email"] == email:
        return current  # the same change was sent twice
    db.delete(new_link["pk"], "USER")
    if current and current["email"] == person["email"]:  # joined or disabled a moment ago
        db.put(old_link, if_absent=True)
    raise ApiError(409, "conflict") if current else ApiError(404, "not_found")


def _send_invite(req: Request, person: Item) -> dict[str, Any]:
    _drop_invite(person)
    token = auth.new_invite(db, person)
    link = f"{'http' if config.DEV else 'https'}://{req.host}/invite#{token}"
    try:
        mail.send_invite(person["email"], person["name"], req.user["name"], link, person["lang"])
    except Exception as error:  # also an address the mail library refuses; the person is already saved
        print(f"invite failed: {type(error).__name__}")
        _update(person, {"invite_expires": None})  # the list then shows that no invite is out
        raise ApiError(502, "mail_failed") from None
    return person_json(db.get(person["pk"], "PROFILE") or person)


def _drop_invite(person: Item) -> None:
    if person.get("invite"):
        db.delete(f"INVITE#{person['invite']}", "INVITE")
