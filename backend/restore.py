"""Copies lost or damaged costs back into `kolla` from `kolla-restore`, a table made by a point-in-time
restore. Run by hand with admin access: see "Lost data" in docs/DEPLOY.md. It says how many items differ,
never what is in them. Sessions, codes, invites and deleted people stay as they are now."""

import argparse
import os
from collections import Counter

from app.store import DynamoStore, Item, Store

PARTS = ("REC#", "LOAN#", "BUY#", "BUDGETS")


def restore(copy: Store, live: Store, person: Item, write: set[str]) -> Counter[str]:
    """Compares one person's items and writes back the kinds in `write`: "missing", "changed" or both."""
    seen: Counter[str] = Counter()
    for part in PARTS:
        # By id: a purchase that got another date has another sk, but is still the same purchase.
        now = {_id(item): item for item in live.query(person["pk"], part)}
        for old in copy.query(person["pk"], part):
            new = now.get(_id(old))
            kind = "missing" if new is None else "same" if new == old else "changed"
            seen[kind] += 1
            if kind not in write:
                continue
            if new and new["sk"] != old["sk"]:
                live.move(new, old)
            else:
                live.put(old, if_absent=new is None)
    return seen


def _id(item: Item) -> str:
    return item["sk"].rsplit("#", 1)[-1]


def main() -> None:
    parser = argparse.ArgumentParser(description="Without options it only counts.")
    parser.add_argument("--missing", action="store_true", help="bring back what is gone from kolla")
    parser.add_argument("--changed", action="store_true", help="put back the old version of what has changed")
    options = parser.parse_args()
    write = {kind for kind in ("missing", "changed") if getattr(options, kind)}

    os.environ["AWS_DEFAULT_REGION"] = "eu-north-1"
    copy, live = DynamoStore("kolla-restore"), DynamoStore("kolla")
    email = input("Email of the person, or Enter for everyone: ").strip().lower()
    people = [p for p in live.query_users() if not p.get("deleting") and email in ("", p["email"])]
    if not people:
        raise SystemExit("Nobody in kolla has that address.")
    seen = sum((restore(copy, live, person, write) for person in people), Counter())
    print(f"People: {len(people)}. " + ", ".join(f"{k}: {seen[k]}" for k in ("missing", "changed", "same")))
    print(f"Written back: {' and '.join(sorted(write)) or 'nothing'}.")


if __name__ == "__main__":
    main()
