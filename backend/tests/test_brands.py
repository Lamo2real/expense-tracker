"""The live company search and its logos. Nothing leaves the machine: the fetch is faked."""

import base64
import json
import time
from http.client import IncompleteRead
from io import BytesIO
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit

import pytest

from app import brands
from app.auth import delete_user
from app.main import handler

ART = "https://is1-ssl.mzstatic.com/image/thumb/Purple/v4/ab/cd/icon.png/"
WEBP = b"RIFF\x10\x00\x00\x00WEBPVP8 rest"


def app_row(number: int, name: str, genre: int = 6003, seller: str = "Somebody AB", art: str = ART) -> dict:
    return {
        "wrapperType": "software", "trackId": number, "trackName": name, "sellerName": seller,
        "primaryGenreId": genre, "artworkUrl100": f"{art}100x100bb.jpg",
    }  # fmt: skip


class Apple:
    """Answers per country, and counts what we ask for."""

    def __init__(self) -> None:
        self.apps: dict[str, list[dict]] = {}
        self.image: bytes | Exception = WEBP
        self.error: Exception | None = None
        self.urls: list[str] = []

    def fetch(self, url: str, limit: int) -> bytes:
        self.urls.append(url)
        parts = urlsplit(url)
        if parts.netloc != "itunes.apple.com":
            if isinstance(self.image, Exception):
                raise self.image
            return self.image
        if self.error:
            raise self.error
        query = {key: values[0] for key, values in parse_qs(parts.query).items()}
        rows = self.apps.get(query["country"], [])
        if parts.path == "/lookup":
            rows = [row for row in rows if str(row["trackId"]) == query["id"]]
        return json.dumps({"results": rows}).encode()


@pytest.fixture
def apple(monkeypatch) -> Apple:
    fake = Apple()
    monkeypatch.setattr(brands, "_fetch", fake.fetch)
    return fake


@pytest.fixture
def signed_in(client, store):
    store.put(
        {
            "pk": "U#u1",
            "sk": "PROFILE",
            "id": "u1",
            "email": "a@example.com",
            "role": "user",
            "status": "active",
        }
    )
    return client.sign_in_as("u1")


def logo(number: str, ip: str = "192.0.2.1") -> dict:
    return handler(
        {
            "rawPath": f"/brand/{number}",
            "headers": {"x-app-host": "kolla.test", "x-app-ip": ip},
            "requestContext": {"http": {"method": "GET"}},
        }
    )


def http_error(code: int) -> HTTPError:
    return HTTPError("https://itunes.apple.com", code, "", {}, BytesIO())


def test_search_needs_sign_in(client, apple):
    assert client.get("/api/brands?q=green sm").status == 401
    assert not apple.urls


def test_search_keeps_only_what_fits_and_shortens_names(signed_in, apple):
    apple.apps["se"] = [
        app_row(1, "Instagram", 6008),
        app_row(2, "Smart Green Smile"),
        app_row(3, "Green SM: Boka eltaxi"),
        app_row(4, "Green SM – Driver"),
        app_row(5, "Green SM Evil", art="https://evil.example/image/thumb/x/"),
    ]
    answer = signed_in.get("/api/brands?q=Green  SM")
    assert answer.json == {
        "brands": [
            {"id": "app:3", "name": "Green SM", "category": "transport"},
            {"id": "app:2", "name": "Smart Green Smile", "category": "transport"},
        ]
    }
    assert "u1" not in "".join(apple.urls) and "example.com" not in "".join(apple.urls)


def test_a_search_is_remembered_also_when_empty(signed_in, apple):
    apple.apps["us"] = [app_row(9, "Only Abroad", 6014)]
    for _ in range(2):
        assert signed_in.get("/api/brands?q=only abroad").json["brands"][0]["category"] == "fun"
    assert len(apple.urls) == 2  # se, then us
    for _ in range(2):
        assert signed_in.get("/api/brands?q=nothing here").json == {"brands": []}
    assert len(apple.urls) == 4


def test_a_search_does_not_tell_what_others_searched_for(signed_in, new_client, apple, store):
    store.put(store.get("U#u1", "PROFILE") | {"pk": "U#u2", "id": "u2"})
    assert signed_in.get("/api/brands?q=secret").status == 200
    other = new_client().sign_in_as("u2")
    asked = len(apple.urls)
    assert other.get("/api/brands?q=secret").status == 200
    assert len(apple.urls) == 2 * asked  # not quicker than a word nobody searched for
    for word in "abcd":
        other.get(f"/api/brands?q=new {word}")
    assert signed_in.get("/api/brands?q=later").status == 200
    assert other.get("/api/brands?q=later").status == other.get("/api/brands?q=never").status == 429
    assert not any("secret" in f"{pk} {sk}" or "later" in f"{pk} {sk}" for pk, sk in store._items)


def test_searches_go_away_with_the_account(signed_in, apple, store):
    apple.apps["se"] = [app_row(3, "Green SM")]
    signed_in.get("/api/brands?q=green sm")
    signed_in.get("/api/brands?q=nothing here")
    assert len(store.query("U#u1", "BRANDQ#")) == 2
    assert signed_in.delete("/api/me").status == 204
    assert store.query("U#u1") == []
    assert not any("BRANDQ" in f"{pk} {sk}" for pk, sk in store._items)


def test_a_search_during_the_deletion_of_the_account_leaves_nothing(signed_in, apple, store, monkeypatch):
    def fetch(url: str, limit: int) -> bytes:
        if user := store.get("U#u1", "PROFILE"):
            delete_user(store, user)
        return b'{"results": []}'

    monkeypatch.setattr(brands, "_fetch", fetch)
    store.put({"pk": "EMAIL#a@example.com", "sk": "USER", "user_id": "u1"})
    assert signed_in.get("/api/brands?q=green sm").status == 401
    assert store.query("U#u1") == []


def test_a_typing_mistake_still_finds_the_app(signed_in, apple):
    apple.apps["se"] = [app_row(7, "Netflix", 6016), app_row(8, "Spotify", 6011)]
    assert [b["name"] for b in signed_in.get("/api/brands?q=netflx").json["brands"]] == ["Netflix"]


@pytest.mark.parametrize(
    "query",
    [
        "", "a", "x" * 41, "anna@example.com", "swish 0701234567", "a\x00b",
        "070 123 45 67", "070-123 45 67", "8501 01-1234", "(070) 123.45.67", "+46 70 123 45 67",
    ],
)  # fmt: skip
def test_private_or_odd_text_is_never_sent(signed_in, apple, query):
    assert signed_in.get(f"/api/brands?q={query}").json == {"brands": []}
    assert not apple.urls


def test_each_person_has_a_limit(signed_in, apple):
    for _ in range(30):
        assert signed_in.get("/api/brands?q=same").status == 200
    assert signed_in.get("/api/brands?q=same").status == 429


def test_calls_to_apple_have_a_limit_for_all_together(signed_in, apple):
    assert sum(brands.CALLS.values()) < 20  # what Apple allows
    for number in range(1, 3):  # two countries each
        assert logo(str(number))["statusCode"] == 404
    assert logo("3")["statusCode"] == 429
    assert len(apple.urls) == 4
    assert signed_in.get("/api/brands?q=search still works").status == 200


def test_one_network_gets_few_lookups(apple, monkeypatch):
    monkeypatch.setitem(brands.CALLS, "lookup", 100)
    assert [logo(str(n))["statusCode"] for n in range(1, 12)] == [404] * 10 + [429]
    assert logo("1")["statusCode"] == 404  # remembered
    assert logo("99", "192.0.2.2")["statusCode"] == 404


def test_one_person_cannot_use_up_the_search_of_others(signed_in, apple):
    answers = [signed_in.get(f"/api/brands?q=new {word}").status for word in "abcdef"]
    assert answers == [200] * 5 + [429]
    assert signed_in.get("/api/brands?q=new a").status == 200  # remembered answers cost nothing
    assert len(apple.urls) < brands.CALLS["search"]


@pytest.mark.parametrize("code", [403, 429])
def test_when_apple_says_stop_we_pause(signed_in, apple, store, monkeypatch, code):
    apple.error = http_error(code)
    assert signed_in.get("/api/brands?q=first").status == 503
    apple.error = None
    assert signed_in.get("/api/brands?q=first").status == 503
    assert len(apple.urls) == 1
    later = time.time() + 61
    monkeypatch.setattr(time, "time", lambda: later)
    assert signed_in.get("/api/brands?q=first").status == 200


def test_a_refused_logo_does_not_stop_the_search(signed_in, apple):
    apple.error = http_error(403)
    assert logo("1")["statusCode"] == 503
    apple.error = None
    assert signed_in.get("/api/brands?q=search still works").status == 200


@pytest.mark.parametrize("error", [TimeoutError(), URLError(TimeoutError())])
def test_when_apple_is_slow_we_pause(signed_in, apple, error):
    apple.error = error
    assert signed_in.get("/api/brands?q=first").status == 503
    apple.error = None
    assert signed_in.get("/api/brands?q=first").status == 503
    assert len(apple.urls) == 1


def test_failures_are_not_remembered(signed_in, apple):
    apple.apps["se"] = [app_row(3, "Green SM")]
    apple.error = URLError("down")
    assert signed_in.get("/api/brands?q=green").status == 503
    apple.error = None
    assert signed_in.get("/api/brands?q=green").json["brands"]


def test_logo_is_an_image_that_is_cached_for_good(apple):
    apple.apps["se"] = [app_row(3, "Green SM")]
    answer = logo("3")
    assert answer["statusCode"] == 200
    assert answer["isBase64Encoded"] is True and base64.b64decode(answer["body"]) == WEBP
    assert answer["headers"] == {
        "content-type": "image/webp",
        "cache-control": "public, max-age=31536000, immutable",
    }
    assert answer["cookies"] == []
    assert apple.urls[-1] == f"{ART}144x144bb.webp"
    logo("3")
    assert len(apple.urls) == 3  # one lookup, two pictures


def test_logo_after_a_search_needs_no_lookup(signed_in, apple):
    apple.apps["se"] = [app_row(3, "Green SM")]
    signed_in.get("/api/brands?q=green sm")
    assert logo("3")["statusCode"] == 200
    assert not any("/lookup" in url for url in apple.urls)


def test_unknown_apps_are_remembered_and_never_cached_outside(apple):
    for _ in range(2):
        answer = logo("404")
        assert answer["statusCode"] == 404 and answer["headers"]["cache-control"] == "no-store"
    assert len(apple.urls) == 2


@pytest.mark.parametrize("number", ["0", "012", "abc", "-1", "1234567890123"])
def test_only_app_numbers_are_looked_up(apple, number):
    assert logo(number)["statusCode"] == 404
    assert not apple.urls


def test_only_real_pictures_are_served(apple):
    apple.apps["se"] = [app_row(3, "Green SM")]
    for apple.image in (b"<html>", b"<svg xmlns='x'/>", b"", http_error(404)):
        assert logo("3")["statusCode"] == 404
    for apple.image in (URLError("slow"), IncompleteRead(b"x"), ValueError("cut off")):
        answer = logo("3")
        assert answer["statusCode"] == 503 and answer["headers"]["cache-control"] == "no-store"


def test_a_replaced_icon_is_looked_up_again(apple, store):
    store.put({"pk": "BRAND#3", "sk": "BRAND", "icon": f"{ART}old", "ttl": int(time.time()) + 99})
    apple.apps["se"] = [app_row(3, "Green SM")]
    real = apple.fetch
    apple.image = WEBP

    def fetch(url: str, limit: int) -> bytes:
        if url.endswith("old"):
            raise http_error(404)
        return real(url, limit)

    brands._fetch = fetch  # undone by the apple fixture
    assert logo("3")["statusCode"] == 200


@pytest.mark.parametrize(
    "url",
    [
        "http://itunes.apple.com/search",
        "https://mzstatic.com.evil.example/a",
        "https://evilmzstatic.com/a",
        "https://user@itunes.apple.com/",
        "https://itunes.apple.com:8443/",
        "https://169.254.169.254/",
        "file:///etc/passwd",
    ],
)
def test_other_addresses_are_refused_also_on_redirects(url):
    with pytest.raises(ValueError):
        brands._fetch(url, 10)
    with pytest.raises(ValueError):
        brands._SafeRedirects().redirect_request(None, None, 302, "", {}, url)


class Answer(BytesIO):
    def __init__(self, data: bytes, length: int | None = None) -> None:
        super().__init__(data)
        self.headers = {"Content-Length": length and str(length)}


def test_cut_off_and_slow_answers_are_refused(monkeypatch):
    url = "https://itunes.apple.com/lookup"
    monkeypatch.setattr(brands._opener, "open", lambda request, timeout: Answer(b"x" * 10, 50))
    with pytest.raises(ValueError, match="cut off"):
        brands._fetch(url, 100)
    monkeypatch.setattr(brands._opener, "open", lambda request, timeout: Answer(b"x" * 10, 10))
    assert len(brands._fetch(url, 100)) == 10
    monkeypatch.setattr(brands, "DEADLINE", -1)
    with pytest.raises(TimeoutError):
        brands._fetch(url, 100)


def test_too_much_data_is_refused(monkeypatch):
    monkeypatch.setattr(brands._opener, "open", lambda request, timeout: Answer(b"x" * 11))
    with pytest.raises(ValueError):
        brands._fetch("https://itunes.apple.com/lookup", 10)
    assert len(brands._fetch("https://itunes.apple.com/lookup", 11)) == 11
