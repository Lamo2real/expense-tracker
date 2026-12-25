"""Companies outside the catalogue, found in the App Store: a name search and the official app icon.

Only the search text or an app number leaves our server, never anything about the person who asks.
A search is remembered with the person who made it, under a hash, and goes away with the account: shared, a
quick answer would tell others that somebody here had searched for that company. Icons are shared by everyone.
"""

import json
import re
import time
import unicodedata
from difflib import SequenceMatcher
from http.client import HTTPException
from typing import Any
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from app.auth import _limit, _limit_networks, _network
from app.expenses import _keep
from app.http import ApiError, Response, hash_token, route
from app.http import Request as ApiRequest
from app.store import Item, db

COUNTRIES = ("se", "us")
MAX_BRANDS = 8
MAX_NAME = 60
TIMEOUT = 3  # seconds per network step
DEADLINE = 4  # seconds until the whole answer must be here
MAX_JSON = 2_000_000
MAX_IMAGE = 200_000
DAY = 86400
KEEP, KEEP_EMPTY = 90 * DAY, DAY  # how long an answer, and "there is nothing", are remembered
KEEP_ICON = 400 * DAY  # longer than CloudFront keeps the picture, so a saved cost needs no new lookup

# Apple allows about 20 calls a minute in all. Logos need no sign-in, so they get the smaller part and can
# never use up the search.
CALLS = {"search": 14, "lookup": 4}  # per minute, for everyone together

_HOST = re.compile(r"itunes\.apple\.com|[a-z0-9-]+\.mzstatic\.com")
_NUMBER = re.compile(r"[1-9][0-9]{0,11}")
_ARTWORK = re.compile(
    r"(https://[a-z0-9-]+\.mzstatic\.com/image/thumb/[\w./~%-]+/)\d+x\d+bb\.(?:jpg|png|webp)"
)

# App Store genre to our category. Everything else is "other".
_CATEGORIES = {
    "subscriptions": (6000, 6002, 6005, 6007, 6008, 6009, 6011, 6016, 6017, 6018, 6021, 6026, 6027),
    "transport": (6003, 6010),
    "food": (6023,),
    "health": (6013, 6020),
    "fun": (6004, 6014),
}
_CATEGORY = {genre: category for category, genres in _CATEGORIES.items() for genre in genres}


@route("GET", "/api/brands")
def search(req: ApiRequest) -> dict[str, Any]:
    query = " ".join(unicodedata.normalize("NFC", req.query.get("q", "")).lower().split())
    # An address or a long number, also one written in groups, is somebody's own text, not a company.
    joined = re.sub(r"(?<=\d)[\s().+/–-]+(?=\d)", "", query)
    if not 2 <= len(query) <= 40 or not query.isprintable() or re.search(r"@|\d{5}", joined):
        return {"brands": []}
    _limit(f"brands#{req.user['id']}", 30, 60)

    key = req.user["pk"], f"BRANDQ#{hash_token(query)}"
    cached = db.get(*key)
    if not cached:
        _limit(f"brands-new#{req.user['id']}", 5, 60)  # one person must not use up what all share
        brands: list[Item] = []
        for country in COUNTRIES:
            found = _ask("search", term=query, country=country, entity="software", limit="20")
            if brands := _relevant(query, found):
                break
        for brand in brands:
            _save(f"BRAND#{brand['id'].removeprefix('app:')}", "BRAND", KEEP_ICON, icon=brand.pop("icon"))
        cached = _save(*key, KEEP if brands else KEEP_EMPTY, brands=brands)
        _keep(req, key[1])
    return {"brands": cached["brands"]}


@route("GET", "/brand/:number", auth=None)
def logo(req: ApiRequest) -> Response:
    number = req.params["number"]
    if not _NUMBER.fullmatch(number):
        raise ApiError(404, "not_found")
    _limit(f"brand-ip#{_network(req.ip)}", 120, 60)

    cached = db.get(f"BRAND#{number}", "BRAND")
    image = _image((cached or _look_up(req, number))["icon"])
    if not image and cached and cached["icon"]:
        image = _image(_look_up(req, number)["icon"])  # the app has a new icon and the old one is gone
    if not image:
        raise ApiError(404, "not_found")
    content_type, data = image
    headers = {"content-type": content_type, "cache-control": "public, max-age=31536000, immutable"}
    return Response(data, headers=headers)


def _save(pk: str, sk: str, seconds: int, **values: Any) -> Item:
    item = {"pk": pk, "sk": sk, "ttl": int(time.time()) + seconds, **values}
    db.put(item)
    return item


def _look_up(req: ApiRequest, number: str) -> Item:
    _limit_networks("brand-lookup", req.ip, 10, 3600)
    for country in COUNTRIES:
        for app in _ask("lookup", id=number, country=country):
            if str(app.get("trackId")) == number and (icon := _icon(app)):
                return _save(f"BRAND#{number}", "BRAND", KEEP_ICON, icon=icon)
    return _save(f"BRAND#{number}", "BRAND", KEEP_EMPTY, icon=None)


def _ask(what: str, **params: str) -> list[dict[str, Any]]:
    """Apps from Apple's search or lookup. When Apple refuses or is slow we leave it alone for a while;
    search and lookup each on their own."""
    if db.get(f"RATE#itunes-pause-{what}", "RATE"):
        raise ApiError(503, "try_later")
    _limit(f"itunes-{what}", CALLS[what], 60)
    try:
        data = _fetch(f"https://itunes.apple.com/{what}?{urlencode(params)}", MAX_JSON)
        results = json.loads(data)["results"]
        return [app for app in results if app.get("wrapperType") == "software"]
    except HTTPError as error:
        if error.code in (403, 429):
            _save(f"RATE#itunes-pause-{what}", "RATE", 60)
        raise ApiError(503, "try_later") from None
    except (OSError, HTTPException, ValueError, KeyError, TypeError, AttributeError) as error:
        if isinstance(getattr(error, "reason", error), TimeoutError):
            _save(f"RATE#itunes-pause-{what}", "RATE", 15)
        raise ApiError(503, "try_later") from None


def _image(url: str | None) -> tuple[str, bytes] | None:
    """The type, read from the bytes themselves, and the bytes. None when there is no usable picture."""
    if not url:
        return None
    try:
        data = _fetch(url, MAX_IMAGE)
    except HTTPError as error:
        if error.code in (403, 404, 410):
            return None
        raise ApiError(503, "try_later") from None
    except (OSError, HTTPException, ValueError):
        raise ApiError(503, "try_later") from None
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", data
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", data
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", data
    return None


def _checked(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme != "https" or not _HOST.fullmatch(parts.netloc):
        raise ValueError("address not allowed")
    return url


class _SafeRedirects(HTTPRedirectHandler):
    max_redirections = 3

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, _checked(newurl))


_opener = build_opener(_SafeRedirects)


def _fetch(url: str, limit: int) -> bytes:
    request = Request(_checked(url), headers={"User-Agent": "Mozilla/5.0 (compatible)"})  # noqa: S310
    end, data = time.monotonic() + DEADLINE, b""
    with _opener.open(request, timeout=TIMEOUT) as answer:
        while len(data) <= limit and (piece := answer.read1(65536)):
            data += piece
            if time.monotonic() > end:
                raise TimeoutError
        size = answer.headers["Content-Length"]
    if len(data) > limit:
        raise ValueError("too large")
    if size and int(size) != len(data):
        raise ValueError("cut off")
    return data


def _relevant(query: str, apps: list[dict[str, Any]]) -> list[Item]:
    """Apple fills its answer up with popular apps; keep those that have to do with the query, best first."""
    words = _words(query)
    joined = "".join(words)
    brands: dict[str, Item] = {}
    for app in apps:
        title, number, icon = app.get("trackName"), app.get("trackId"), _icon(app)
        if not isinstance(title, str) or not _NUMBER.fullmatch(str(number)) or not icon:
            continue
        name = _short(title)
        known = _words(f"{title} {app.get('sellerName', '')}")
        whole = "".join(_words(name))
        fits = words and all(any(k.startswith(w) for k in known) for w in words)
        if not fits and joined not in whole and SequenceMatcher(None, joined, whole).ratio() < 0.8:
            continue
        category = _CATEGORY.get(int(app.get("primaryGenreId") or 0), "other")
        brands.setdefault(whole, {"id": f"app:{number}", "name": name, "category": category, "icon": icon})
    ranked = sorted(brands.items(), key=lambda b: (b[0] != joined, not b[0].startswith(joined)))
    return [brand for _, brand in ranked[:MAX_BRANDS]]


def _short(title: str) -> str:
    """ "Green SM: Boka eltaxi" to "Green SM"."""
    clean = " ".join("".join(c if c.isprintable() else " " for c in title).split())
    first = re.split(r"\s*[:|–—•(]\s*|\s+-\s+|,\s", clean, maxsplit=1)[0]
    return (first or clean)[:MAX_NAME].strip()


def _words(text: str) -> list[str]:
    plain = unicodedata.normalize("NFKD", text.lower().replace("ø", "o").replace("æ", "ae"))
    plain = "".join(c for c in plain if not unicodedata.combining(c) and c not in "'’.")
    return re.findall(r"[^\W_]+", plain)


def _icon(app: dict[str, Any]) -> str | None:
    match = _ARTWORK.fullmatch(str(app.get("artworkUrl100", "")))
    return f"{match[1]}144x144bb.webp" if match else None
