import base64
import gzip
import json

import pytest
from botocore.exceptions import ClientError, EndpointConnectionError

from app import http
from app.http import Response

BIG = {"names": ["Hyra på Åsgatan"] * 200}


@pytest.fixture
def ask(client, monkeypatch):
    def ask(body, encodings: str | None):
        monkeypatch.setattr(http, "_dispatch", lambda *args: Response(body, headers=headers))
        headers = {"content-type": "image/png"} if isinstance(body, bytes) else {}
        event = {"rawPath": "/", "requestContext": {"http": {"method": "GET"}}}
        return http.handle(event | {"headers": {"accept-encoding": encodings} if encodings else {}})

    return ask


def test_large_json_is_compressed(ask):
    answer = ask(BIG, "br, gzip")
    assert answer["isBase64Encoded"] is True
    assert answer["headers"]["content-encoding"] == "gzip"
    assert answer["headers"]["vary"] == "accept-encoding"
    packed = base64.b64decode(answer["body"])
    assert json.loads(gzip.decompress(packed)) == BIG
    assert len(packed) < 500


@pytest.mark.parametrize(("body", "encodings"), [(BIG, None), (BIG, "br"), ({"ok": True}, "gzip")])
def test_small_answers_and_other_browsers_get_plain_json(ask, body, encodings):
    answer = ask(body, encodings)
    assert json.loads(answer["body"]) == body
    assert "content-encoding" not in answer["headers"]
    assert "isBase64Encoded" not in answer


def test_pictures_are_left_as_they_are(ask):
    picture = b"\x89PNG" * 1000
    answer = ask(picture, "gzip")
    assert base64.b64decode(answer["body"]) == picture
    assert "content-encoding" not in answer["headers"]


@pytest.mark.parametrize(
    ("error", "counted"),
    [
        (ValueError(), ["errors"]),
        (http.ApiError(404, "not_found"), []),
        (ClientError({"Error": {"Code": "X"}}, "GetItem"), []),
        (EndpointConnectionError(endpoint_url="x"), []),
    ],
)
def test_only_our_own_errors_are_counted(client, monkeypatch, error, counted):
    def broken(*args):
        raise error

    seen = []
    monkeypatch.setattr(http.counts, "problem", seen.append)
    monkeypatch.setattr(http, "_dispatch", broken)
    assert client.get("/").status == (404 if isinstance(error, http.ApiError) else 500)
    assert seen == counted
