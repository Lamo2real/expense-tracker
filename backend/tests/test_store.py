"""The rules the rest of the app relies on, the exact requests sent to DynamoDB,
and the session and origin checks in front of every endpoint."""

import json
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from botocore.stub import ANY, Stubber

from app import store as store_module
from app.store import USERS, DynamoStore


def test_items_are_copies_and_floats_are_refused(store):
    item = {
        "pk": "U#1",
        "sk": "LOAN#1",
        "rates": [{"from": "2026-01", "bp": 250}],
        "end": None,
        "key": b"\x00",
    }
    store.put(item)
    loaded = store.get("U#1", "LOAN#1")
    assert loaded == item
    loaded["rates"].clear()
    assert store.get("U#1", "LOAN#1") == item
    with pytest.raises(TypeError):
        store.put({"pk": "U#1", "sk": "X", "amount": 1.5})


def test_query_and_delete_all_stay_inside_one_partition(store):
    for pk, sk in [("U#1", "REC#b"), ("U#1", "REC#a"), ("U#1", "PROFILE"), ("U#10", "REC#a")]:
        store.put({"pk": pk, "sk": sk})
    assert [i["sk"] for i in store.query("U#1", "REC#")] == ["REC#a", "REC#b"]
    store.delete_all("U#1")
    assert store.query("U#1") == []
    assert len(store.query("U#10")) == 1


def test_take_works_once_and_never_for_expired(store):
    store.put({"pk": "INVITE#x", "sk": "INVITE", "ttl": int(time.time()) + 60})
    assert store.take("INVITE#x", "INVITE")
    assert store.take("INVITE#x", "INVITE") is None
    store.put({"pk": "INVITE#y", "sk": "INVITE", "ttl": int(time.time()) - 1})
    assert store.get("INVITE#y", "INVITE") is None
    assert store.take("INVITE#y", "INVITE") is None


def test_update_never_creates_and_honours_expect(store):
    assert store.update("CODE#a", "CODE", {"tries": 1}) is None
    assert store.get("CODE#a", "CODE") is None
    store.put({"pk": "CODE#a", "sk": "CODE", "tries": 0})
    assert store.update("CODE#a", "CODE", {"tries": 1}, expect={"tries": 0})["tries"] == 1
    assert store.update("CODE#a", "CODE", {"tries": 1}, expect={"tries": 0}) is None
    assert store.update("CODE#a", "CODE", {"tries": 2}, expect={"other": None})["tries"] == 2


def test_put_if_absent_replaces_only_expired(store):
    assert store.put({"pk": "RATE#a", "sk": "RATE", "ttl": int(time.time()) - 1}, if_absent=True)
    assert store.put({"pk": "RATE#a", "sk": "RATE", "n": 1}, if_absent=True)
    assert not store.put({"pk": "RATE#a", "sk": "RATE", "n": 2}, if_absent=True)
    assert store.get("RATE#a", "RATE")["n"] == 1


def test_increment_stops_at_the_limit_and_never_creates(store):
    assert not store.increment("RATE#a", "RATE", "count", below=2)
    store.put({"pk": "RATE#a", "sk": "RATE", "count": 1, "ttl": int(time.time()) + 60})
    assert [store.increment("RATE#a", "RATE", "count", below=2) for _ in range(2)] == [True, False]
    store.put({"pk": "RATE#a", "sk": "RATE", "count": 1, "ttl": int(time.time()) - 1})
    assert not store.increment("RATE#a", "RATE", "count", below=2)


def test_move_needs_the_old_item(store):
    old, new = {"pk": "U#1", "sk": "BUY#1"}, {"pk": "U#1", "sk": "BUY#2"}
    assert not store.move(old, new)
    assert store.query("U#1") == []
    store.put(old)
    assert store.move(old, new)
    assert store.query("U#1") == [new]


def test_get_many_keeps_the_order_and_leaves_out_expired(store):
    now = int(time.time())
    store.put({"pk": "U#1", "sk": "PROFILE", "n": 1})
    store.put({"pk": "U#1", "sk": "S#old", "ttl": now - 1})
    store.put({"pk": "U#1", "sk": "S#new", "ttl": now + 60})
    found = store.get_many([("U#1", "S#new"), ("U#1", "S#old"), ("U#2", "PROFILE"), ("U#1", "PROFILE")])
    assert [item and item["sk"] for item in found] == ["S#new", None, None, "PROFILE"]


def test_add_creates_the_item_and_loses_no_count(store):
    store.add("STATS", "MONTH#2027-01", "joined")
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda _: store.add("STATS", "MONTH#2027-01", "closed"), range(50)))
    assert store.query("STATS") == [{"pk": "STATS", "sk": "MONTH#2027-01", "joined": 1, "closed": 50}]


def test_the_user_list_holds_no_income(store):
    user = {"pk": "U#1", "sk": "PROFILE", "gsi1pk": USERS, "gsi1sk": "1", "id": "1", "email": "a@example.com"}
    user |= {"name": "A", "role": "user", "status": "active", "joined_on": "2027-01-01", "deleting": True}
    store.put(user | {"income": 4_200_000, "lang": "sv", "counted": False, "sessions_from": 1})
    assert store.query_users() == [user]


@pytest.fixture
def dynamo(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "eu-north-1")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    return DynamoStore("t")


def batch(*keys):
    asked = [{"pk": {"S": pk}, "sk": {"S": sk}} for pk, sk in keys]
    return {"t": {"Keys": asked, "ConsistentRead": True}}


def test_dynamo_get_many_asks_again_for_what_is_left(dynamo, monkeypatch):
    waits = []
    monkeypatch.setattr(store_module.time, "sleep", waits.append)
    a, b, c = ("U#1", "PROFILE"), ("U#1", "S#1"), ("U#1", "S#2")
    raw = {key: {"pk": {"S": key[0]}, "sk": {"S": key[1]}} for key in (a, b, c)}
    expired = raw[c] | {"ttl": {"N": "1"}}
    with Stubber(dynamo._client) as stub:
        first = {"Responses": {"t": [expired, raw[b]]}, "UnprocessedKeys": batch(a)}
        stub.add_response("batch_get_item", first, {"RequestItems": batch(a, b, c)})
        second = {"Responses": {"t": [raw[a]]}, "UnprocessedKeys": {}}
        stub.add_response("batch_get_item", second, {"RequestItems": batch(a)})
        found = dynamo.get_many([a, b, c])
        assert found == [{"pk": "U#1", "sk": "PROFILE"}, {"pk": "U#1", "sk": "S#1"}, None]
        assert waits == [0.05]

        waits.clear()
        for _ in range(6):
            never = {"Responses": {}, "UnprocessedKeys": batch(a)}
            stub.add_response("batch_get_item", never, {"RequestItems": batch(a)})
        with pytest.raises(RuntimeError):
            dynamo.get_many([a])
        assert waits == [0.05, 0.1, 0.2, 0.4, 0.8]
        stub.assert_no_pending_responses()


def test_dynamo_add_and_user_list_requests(dynamo):
    with Stubber(dynamo._client) as stub:
        wanted = {
            "TableName": "t",
            "Key": {"pk": {"S": "STATS"}, "sk": {"S": "MONTH#2027-01"}},
            "UpdateExpression": "ADD #f :one",
            "ExpressionAttributeNames": {"#f": "joined"},
            "ExpressionAttributeValues": {":one": {"N": "1"}},
        }
        stub.add_response("update_item", {}, wanted)
        dynamo.add("STATS", "MONTH#2027-01", "joined")

        fields = [
            "pk", "sk", "gsi1pk", "gsi1sk", "id", "email", "name", "role", "status", "created", "invite",
            "invite_expires", "joined", "joined_on", "paused_month", "deleting", "ttl",
        ]  # fmt: skip
        names = [f"#f{i}" for i in range(len(fields))]
        wanted = {
            "TableName": "t",
            "IndexName": "gsi1",
            "KeyConditionExpression": "gsi1pk = :pk",
            "ProjectionExpression": ", ".join(names),
            "ExpressionAttributeNames": dict(zip(names, fields, strict=True)),
            "ExpressionAttributeValues": {":pk": {"S": USERS}},
        }
        stub.add_response("query", {"Items": []}, wanted)
        assert dynamo.query_users() == []
        stub.assert_no_pending_responses()


def test_dynamo_requests_are_valid(dynamo):
    """botocore checks every request against the service model; the answers here are canned."""
    raw = {"pk": {"S": "U#1"}, "sk": {"S": "REC#1"}, "amount": {"N": "5"}}
    item = {"pk": "U#1", "sk": "REC#1", "amount": 5}
    key = {"pk": raw["pk"], "sk": raw["sk"]}
    with Stubber(dynamo._client) as stub:
        stub.add_response("get_item", {"Item": raw})
        assert dynamo.get("U#1", "REC#1") == item

        stub.add_client_error("put_item", "ConditionalCheckFailedException")
        assert dynamo.put(item, if_absent=True) is False

        stub.add_response("query", {"Items": [raw], "LastEvaluatedKey": key})
        stub.add_response("query", {"Items": [raw]})
        assert dynamo.query("U#1", "REC#") == [item, item]

        stub.add_response("query", {"Items": [raw]})
        assert dynamo.query_users() == [item]

        wanted = {
            "TableName": "t",
            "Key": key,
            "UpdateExpression": "SET #c0 = :c0",
            "ConditionExpression": "attribute_exists(pk) AND (attribute_not_exists(#ttl) OR #ttl > :now)"
            " AND (#e0 = :e0 OR attribute_not_exists(#e0))",
            "ExpressionAttributeNames": {"#ttl": "ttl", "#c0": "amount", "#e0": "end"},
            "ExpressionAttributeValues": {":now": ANY, ":c0": {"N": "5"}, ":e0": {"NULL": True}},
            "ReturnValues": "ALL_NEW",
        }
        stub.add_response("update_item", {"Attributes": raw}, wanted)
        assert dynamo.update("U#1", "REC#1", {"amount": 5}, expect={"end": None}) == item

        stub.add_response("delete_item", {"Attributes": raw})
        assert dynamo.take("U#1", "REC#1") == item

        stub.add_response("query", {"Items": [raw]})
        left = {"t": [{"DeleteRequest": {"Key": key}}]}
        stub.add_response("batch_write_item", {"UnprocessedItems": left})
        stub.add_response("batch_write_item", {"UnprocessedItems": {}})
        dynamo.delete_all("U#1")

        stub.add_response("query", {"Items": [raw]})
        dynamo.delete_all("U#1", keep="REC#1")

        stub.add_response("update_item", {})
        assert dynamo.increment("U#1", "REC#1", "amount", below=9) is True
        stub.add_client_error("update_item", "ConditionalCheckFailedException")
        assert dynamo.increment("U#1", "REC#1", "amount", below=5) is False

        new = item | {"sk": "REC#2"}
        moved = [
            {"Delete": {"TableName": "t", "Key": key, "ConditionExpression": "attribute_exists(pk)"}},
            {"Put": {"TableName": "t", "Item": raw | {"sk": {"S": "REC#2"}}}},
        ]
        stub.add_response("transact_write_items", {}, {"TransactItems": moved})
        assert dynamo.move(item, new) is True
        for code, expected in (("ConditionalCheckFailed", False), ("ThrottlingError", None)):
            reasons = {"CancellationReasons": [{"Code": code}, {"Code": "None"}]}
            stub.add_client_error(
                "transact_write_items", "TransactionCanceledException", modeled_fields=reasons
            )
            if expected is None:
                with pytest.raises(dynamo._cancelled):
                    dynamo.move(item, new)
            else:
                assert dynamo.move(item, new) is expected
        stub.assert_no_pending_responses()


def sign_in(store, client, **profile):
    user = {"pk": "U#1", "sk": "PROFILE", "gsi1pk": USERS, "gsi1sk": "1", "id": "1", "email": "a@example.com"}
    store.put(user | {"name": "A", "role": "user", "lang": "sv", "status": "active"} | profile)
    client.sign_in_as("1")


def test_other_origins_are_refused(client, store):
    sign_in(store, client)
    for origin in ("https://evil.test", "http://kolla.test", "https://kolla.test.evil.test", ""):
        assert client.put("/api/me", {"name": "B"}, headers={"origin": origin}).json == {
            "error": "bad_origin"
        }
    assert client.put("/api/me", {"name": "B"}).status == 200


def test_session_needs_a_cookie_an_active_user_and_a_live_session(client, store):
    assert client.put("/api/me").status == 401
    sign_in(store, client)
    assert client.put("/api/me").status == 200
    store.update("U#1", "PROFILE", {"status": "disabled"})
    assert client.put("/api/me").status == 401
    store.update("U#1", "PROFILE", {"status": "active", "sessions_from": int(time.time()) + 1})
    assert client.put("/api/me").status == 401


def test_owner_routes_refuse_users(client, store):
    sign_in(store, client)
    assert client.get("/api/people").status == 403


def test_errors_never_leak_details(client, store, monkeypatch, capsys):
    def broken(*args):
        raise ValueError("secret 123 kr")

    client.sign_in_as("1")
    monkeypatch.setattr(store, "get_many", broken)
    answer = client.get("/api/people")
    assert (answer.status, answer.json) == (500, {"error": "server_error"})
    assert answer.headers["cache-control"] == "no-store"
    line = capsys.readouterr().out.strip()
    assert "secret" not in line
    assert json.loads(line)["error"] == "ValueError"
