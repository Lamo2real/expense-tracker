"""Copying costs back from a restored table, as docs/DEPLOY.md describes."""

import pytest

import restore
from app.store import USERS, MemoryStore

ME, OTHER = {"pk": "U#1"}, {"pk": "U#2"}


def items(store, pk="U#1"):
    return {item["sk"]: item.get("amount") for item in store.query(pk)}


@pytest.fixture
def tables():
    copy, live = MemoryStore(), MemoryStore()
    for sk, amount in [("REC#a", 1), ("REC#b", 2), ("BUY#2026-01-02#c", 3), ("BUDGETS", 4), ("S#old", 5)]:
        copy.put(ME | {"sk": sk, "amount": amount})
    for sk, amount in [("REC#a", 1), ("REC#b", 99), ("BUY#2026-01-09#c", 3), ("LOAN#new", 6)]:
        live.put(ME | {"sk": sk, "amount": amount})
    return copy, live


def test_only_counts_until_told_to_write(tables):
    copy, live = tables
    before = items(live)
    assert restore.restore(copy, live, ME, set()) == {"same": 1, "changed": 2, "missing": 1}
    assert items(live) == before


def test_missing_leaves_newer_changes_alone(tables):
    copy, live = tables
    before = items(live)
    restore.restore(copy, live, ME, {"missing"})
    assert items(live) == before | {"BUDGETS": 4}


def test_changed_puts_the_old_version_back_without_a_second_copy(tables):
    copy, live = tables
    restore.restore(copy, live, ME, {"missing", "changed"})
    # What was added since stays, and the old session does not come back.
    assert items(live) == {"REC#a": 1, "REC#b": 2, "BUY#2026-01-02#c": 3, "BUDGETS": 4, "LOAN#new": 6}


def test_run_takes_one_person_and_never_brings_back_a_deleted_one(tables, monkeypatch, capsys):
    copy, live = tables
    for user in (ME, OTHER):
        email = f"{user['pk'][2:]}@example.com"
        live.put(user | {"sk": "PROFILE", "gsi1pk": USERS, "gsi1sk": user["pk"], "email": email})
    for pk in ("U#2", "U#gone"):
        copy.put({"pk": pk, "sk": "REC#x", "amount": 7})
    monkeypatch.setattr(restore, "DynamoStore", {"kolla-restore": copy, "kolla": live}.get)
    monkeypatch.setattr("sys.argv", ["restore.py", "--missing"])
    monkeypatch.setenv("AWS_DEFAULT_REGION", "")

    monkeypatch.setattr("builtins.input", lambda _: " 1@Example.com ")
    restore.main()
    assert "BUDGETS" in items(live) and "REC#x" not in items(live, "U#2")
    monkeypatch.setattr("builtins.input", lambda _: "")
    restore.main()
    assert items(live, "U#2")["REC#x"] == 7 and not live.query("U#gone")
    assert "People: 2. missing: 1, changed: 2, same: 2" in capsys.readouterr().out
    monkeypatch.setattr("builtins.input", lambda _: "typo@example.com")
    with pytest.raises(SystemExit):
        restore.main()
