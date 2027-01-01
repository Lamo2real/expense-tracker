"""Lambda entry point."""

from typing import Any

from app import auth, bank, brands, expenses, people, stats, summary, waiting  # noqa: F401  (importing registers the routes)
from app.http import handle
from app.store import DynamoStore, db


def handler(event: dict[str, Any], context: object = None) -> dict[str, Any]:
    return handle(event)


if isinstance(db, DynamoStore):
    from snapshot_restore_py import register_after_restore, register_before_snapshot

    def warm_up() -> None:
        """Put slow, lazy code in the snapshot: boto3 with one read (its connection is dead after a
        restore), and the passkey library."""
        import webauthn  # noqa: F401

        db.get_many([("WARM", "WARM")])  # the call in front of every request: no right to it stops the deploy

    register_before_snapshot(warm_up)
    register_after_restore(db.close)
