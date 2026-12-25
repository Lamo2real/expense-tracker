"""One DynamoDB table behind a tiny interface, plus an in-memory twin for tests and the local server.

Items are plain dicts with `pk` and `sk`; values are str, int, bool, None, bytes, list or dict (no floats).
An item whose `ttl` (epoch seconds) has passed counts as gone, even before DynamoDB removes it.
Reads by key are strongly consistent: the app reloads its state right after every change, and a disabled
user must be locked out at once. Only the user list (GSI1) is eventually consistent.
"""

import os
import threading
import time
from typing import Any, Protocol

Item = dict[str, Any]

GSI = "gsi1"
USERS = "USERS"  # gsi1pk of every user profile

# What the user list holds: who someone is and when they joined, never anything about their money.
_USER_FIELDS = (
    "pk", "sk", "gsi1pk", "gsi1sk", "id", "email", "name", "role", "status", "created", "invite",
    "invite_expires", "joined", "joined_on", "paused_month", "deleting", "ttl",
)  # fmt: skip


class Store(Protocol):
    def get(self, pk: str, sk: str) -> Item | None: ...

    def get_many(self, keys: list[tuple[str, str]]) -> list[Item | None]:
        """Strongly consistent, in the same order. Raises when DynamoDB does not answer for every key."""

    def put(self, item: Item, *, if_absent: bool = False) -> bool:
        """Write the whole item. With if_absent: False, and no write, when it already exists."""

    def delete(self, pk: str, sk: str) -> None: ...

    def query(self, pk: str, prefix: str = "") -> list[Item]:
        """All items of pk whose sk starts with prefix, sorted by sk."""

    def query_users(self) -> list[Item]:
        """All items with gsi1pk == USERS, sorted by gsi1sk, with only the fields in _USER_FIELDS."""

    def update(self, pk: str, sk: str, changes: Item, *, expect: Item | None = None) -> Item | None:
        """Set attributes on an existing item and return it whole. None, and no write, when the item is
        missing or an attribute differs from `expect` (an expected None also matches a missing attribute)."""

    def take(self, pk: str, sk: str) -> Item | None:
        """Delete the item and return it, atomically: only one caller gets a one-time token."""

    def increment(self, pk: str, sk: str, field: str, *, below: int) -> bool:
        """Add 1 in one atomic step. False, and no write, when the item is missing or has reached `below`."""

    def add(self, pk: str, sk: str, field: str) -> None:
        """Add 1 to a number. Creates the item and the field when missing. A lost answer can rarely count
        twice."""

    def move(self, old: Item, new: Item) -> bool:
        """Delete `old` and write `new` in one step. False, and no write, when `old` is gone already."""

    def delete_all(self, pk: str, *, keep: str | None = None) -> None:
        """Delete every item of pk, except the one whose sk is `keep`. Safe to run again after a failure."""


def _encode(value: Any) -> dict[str, Any]:
    match value:
        case None:
            return {"NULL": True}
        case bool():
            return {"BOOL": value}
        case str():
            return {"S": value}
        case int():
            return {"N": str(value)}
        case bytes():
            return {"B": value}
        case list() | tuple():
            return {"L": [_encode(v) for v in value]}
        case dict():
            return {"M": {k: _encode(v) for k, v in value.items()}}
    raise TypeError(f"cannot store {type(value).__name__}")


def _decode(value: dict[str, Any]) -> Any:
    ((kind, raw),) = value.items()
    match kind:
        case "NULL":
            return None
        case "N":
            return int(raw)
        case "L":
            return [_decode(v) for v in raw]
        case "M":
            return {k: _decode(v) for k, v in raw.items()}
    return raw


def _load(raw: dict[str, Any] | None) -> Item | None:
    """A stored item as a dict, or None when it is missing or expired."""
    if not raw:
        return None
    item = {k: _decode(v) for k, v in raw.items()}
    return item if item.get("ttl") is None or item["ttl"] > time.time() else None


def _load_all(raws: list[dict[str, Any]]) -> list[Item]:
    return [item for raw in raws if (item := _load(raw))]


class DynamoStore:
    def __init__(self, table: str) -> None:
        import boto3
        from botocore.config import Config

        self._table = table
        self._client = boto3.client(
            "dynamodb",
            config=Config(
                connect_timeout=1,
                read_timeout=3,
                retries={"mode": "standard", "total_max_attempts": 3},
                tcp_keepalive=True,
            ),
        )
        self._conflict = self._client.exceptions.ConditionalCheckFailedException
        self._cancelled = self._client.exceptions.TransactionCanceledException

    def close(self) -> None:
        """Drop open connections; the next call reconnects."""
        self._client.close()

    def _where(self, pk: str, sk: str) -> dict[str, Any]:
        return {"TableName": self._table, "Key": {"pk": {"S": pk}, "sk": {"S": sk}}}

    def get(self, pk: str, sk: str) -> Item | None:
        return _load(self._client.get_item(**self._where(pk, sk), ConsistentRead=True).get("Item"))

    def get_many(self, keys: list[tuple[str, str]]) -> list[Item | None]:
        asked = [self._where(*key)["Key"] for key in keys]
        found: dict[tuple[str, str], dict[str, Any]] = {}
        for attempt in range(6):
            if attempt:
                time.sleep(0.05 * 2 ** (attempt - 1))
            answer = self._client.batch_get_item(
                RequestItems={self._table: {"Keys": asked, "ConsistentRead": True}}
            )
            for raw in answer["Responses"].get(self._table, []):
                found[raw["pk"]["S"], raw["sk"]["S"]] = raw
            left = answer["UnprocessedKeys"].get(self._table)
            if not left:
                return [_load(found.get(key)) for key in keys]
            asked = left["Keys"]
        raise RuntimeError("get_many did not finish")  # never None: that would sign people out

    def put(self, item: Item, *, if_absent: bool = False) -> bool:
        args: dict[str, Any] = {"TableName": self._table, "Item": _encode(item)["M"]}
        if if_absent:
            args |= {
                "ConditionExpression": "attribute_not_exists(pk) OR #ttl <= :now",
                "ExpressionAttributeNames": {"#ttl": "ttl"},
                "ExpressionAttributeValues": {":now": _encode(int(time.time()))},
            }
        try:
            self._client.put_item(**args)
        except self._conflict:
            return False
        return True

    def delete(self, pk: str, sk: str) -> None:
        self._client.delete_item(**self._where(pk, sk))

    def query(self, pk: str, prefix: str = "") -> list[Item]:
        return _load_all(self._query(pk, prefix))

    def query_users(self) -> list[Item]:
        names = {f"#f{i}": field for i, field in enumerate(_USER_FIELDS)}
        return _load_all(
            self._pages(
                IndexName=GSI,
                KeyConditionExpression="gsi1pk = :pk",
                ProjectionExpression=", ".join(names),
                ExpressionAttributeNames=names,
                ExpressionAttributeValues={":pk": {"S": USERS}},
            )
        )

    def update(self, pk: str, sk: str, changes: Item, *, expect: Item | None = None) -> Item | None:
        names, values = {"#ttl": "ttl"}, {":now": _encode(int(time.time()))}
        sets, checks = [], ["attribute_exists(pk)", "(attribute_not_exists(#ttl) OR #ttl > :now)"]
        for i, (key, value) in enumerate(changes.items()):
            names[f"#c{i}"], values[f":c{i}"] = key, _encode(value)
            sets.append(f"#c{i} = :c{i}")
        for i, (key, value) in enumerate((expect or {}).items()):
            names[f"#e{i}"], values[f":e{i}"] = key, _encode(value)
            missing_ok = f" OR attribute_not_exists(#e{i})" if value is None else ""
            checks.append(f"(#e{i} = :e{i}{missing_ok})")
        try:
            answer = self._client.update_item(
                **self._where(pk, sk),
                UpdateExpression="SET " + ", ".join(sets),
                ConditionExpression=" AND ".join(checks),
                ExpressionAttributeNames=names,
                ExpressionAttributeValues=values,
                ReturnValues="ALL_NEW",
            )
        except self._conflict:
            return None
        return _load(answer["Attributes"])

    def take(self, pk: str, sk: str) -> Item | None:
        return _load(
            self._client.delete_item(**self._where(pk, sk), ReturnValues="ALL_OLD").get("Attributes")
        )

    def increment(self, pk: str, sk: str, field: str, *, below: int) -> bool:
        try:
            self._client.update_item(
                **self._where(pk, sk),
                UpdateExpression="ADD #f :one",
                ConditionExpression="#f < :below AND #ttl > :now",
                ExpressionAttributeNames={"#f": field, "#ttl": "ttl"},
                ExpressionAttributeValues={
                    ":one": _encode(1),
                    ":below": _encode(below),
                    ":now": _encode(int(time.time())),
                },
            )
        except self._conflict:
            return False
        return True

    def add(self, pk: str, sk: str, field: str) -> None:
        self._client.update_item(
            **self._where(pk, sk),
            UpdateExpression="ADD #f :one",
            ExpressionAttributeNames={"#f": field},
            ExpressionAttributeValues={":one": _encode(1)},
        )

    def move(self, old: Item, new: Item) -> bool:
        delete = self._where(old["pk"], old["sk"]) | {"ConditionExpression": "attribute_exists(pk)"}
        put = {"TableName": self._table, "Item": _encode(new)["M"]}
        try:
            self._client.transact_write_items(TransactItems=[{"Delete": delete}, {"Put": put}])
        except self._cancelled as error:
            codes = {reason.get("Code") for reason in error.response.get("CancellationReasons", [])}
            if codes & {"ConditionalCheckFailed", "TransactionConflict"}:
                return False
            raise
        return True

    def delete_all(self, pk: str, *, keep: str | None = None) -> None:
        found = [{"pk": raw["pk"], "sk": raw["sk"]} for raw in self._query(pk)]
        keys = [key for key in found if key["sk"]["S"] != keep]
        for start in range(0, len(keys), 25):
            batch = [{"DeleteRequest": {"Key": key}} for key in keys[start : start + 25]]
            for attempt in range(6):
                left = self._client.batch_write_item(RequestItems={self._table: batch})["UnprocessedItems"]
                batch = left.get(self._table, [])
                if not batch:
                    break
                time.sleep(0.05 * 2**attempt)
            else:
                raise RuntimeError("delete_all did not finish")

    def _query(self, pk: str, prefix: str = "") -> list[dict[str, Any]]:
        condition, values = "pk = :pk", {":pk": {"S": pk}}
        if prefix:
            condition += " AND begins_with(sk, :prefix)"
            values[":prefix"] = {"S": prefix}
        return self._pages(
            KeyConditionExpression=condition, ExpressionAttributeValues=values, ConsistentRead=True
        )

    def _pages(self, **args: Any) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        while True:
            page = self._client.query(TableName=self._table, **args)
            items += page["Items"]
            if "LastEvaluatedKey" not in page:
                return items
            args["ExclusiveStartKey"] = page["LastEvaluatedKey"]


class MemoryStore:
    """Same behaviour as DynamoStore. Items are kept encoded, so callers never share objects with it."""

    def __init__(self) -> None:
        self._items: dict[tuple[str, str], dict[str, Any]] = {}
        self._lock = threading.RLock()

    def clear(self) -> None:
        self._items.clear()

    def get(self, pk: str, sk: str) -> Item | None:
        return _load(self._items.get((pk, sk)))

    def get_many(self, keys: list[tuple[str, str]]) -> list[Item | None]:
        with self._lock:
            return [self.get(*key) for key in keys]

    def put(self, item: Item, *, if_absent: bool = False) -> bool:
        key = (item["pk"], item["sk"])
        with self._lock:
            if if_absent and self.get(*key):
                return False
            self._items[key] = _encode(item)["M"]
            return True

    def delete(self, pk: str, sk: str) -> None:
        with self._lock:
            self._items.pop((pk, sk), None)

    def query(self, pk: str, prefix: str = "") -> list[Item]:
        with self._lock:
            return _load_all(
                [
                    raw
                    for key, raw in sorted(self._items.items())
                    if key[0] == pk and key[1].startswith(prefix)
                ]
            )

    def query_users(self) -> list[Item]:
        with self._lock:
            items = _load_all(list(self._items.values()))
        users = sorted((i for i in items if i.get("gsi1pk") == USERS), key=lambda i: i["gsi1sk"])
        return [{field: user[field] for field in _USER_FIELDS if field in user} for user in users]

    def update(self, pk: str, sk: str, changes: Item, *, expect: Item | None = None) -> Item | None:
        with self._lock:
            item = self.get(pk, sk)
            if item is None or any(item.get(k) != v for k, v in (expect or {}).items()):
                return None
            self.put(item | changes)
            return self.get(pk, sk)

    def take(self, pk: str, sk: str) -> Item | None:
        with self._lock:
            return _load(self._items.pop((pk, sk), None))

    def increment(self, pk: str, sk: str, field: str, *, below: int) -> bool:
        with self._lock:
            item = self.get(pk, sk)
            if item is None or item[field] >= below:
                return False
            return self.put(item | {field: item[field] + 1})

    def add(self, pk: str, sk: str, field: str) -> None:
        with self._lock:
            item = self.get(pk, sk) or {"pk": pk, "sk": sk}
            self.put(item | {field: item.get(field, 0) + 1})

    def move(self, old: Item, new: Item) -> bool:
        with self._lock:
            return self.take(old["pk"], old["sk"]) is not None and self.put(new)

    def delete_all(self, pk: str, *, keep: str | None = None) -> None:
        with self._lock:
            for key in [k for k in self._items if k[0] == pk and k[1] != keep]:
                del self._items[key]


# In Lambda a missing TABLE must fail loudly, never fall back to memory.
db: Store = DynamoStore(os.environ["TABLE"]) if "AWS_LAMBDA_FUNCTION_NAME" in os.environ else MemoryStore()
