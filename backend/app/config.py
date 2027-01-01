"""Settings. Secrets are read from SSM on first use, never at import, so no snapshot holds them."""

import os
import time

# Set only by dev.py: plain http cookies, mail printed instead of sent.
DEV = False

_SECRETS = {
    "owner_email": "OWNER_EMAIL_PARAM",
    "gmail_user": "GMAIL_USER_PARAM",
    "gmail_password": "GMAIL_PASSWORD_PARAM",
    "bank_app": "BANK_APP_PARAM",
    "bank_key": "BANK_KEY_PARAM",
}
_MAX_AGE = 300  # seconds, so a changed parameter is picked up without a deploy

_values: dict[str, str] = {}
_expires = 0.0


def use(**values: str) -> None:
    """Fixed values instead of SSM, for tests and the local server."""
    global _expires
    _values.clear()
    _values.update(values)
    _expires = float("inf")


def owner_email() -> str:
    return _secret("owner_email").strip().lower()


def gmail_user() -> str:
    return _secret("gmail_user")


def gmail_password() -> str:
    return _secret("gmail_password")


def bank_app() -> str:
    return _secret("bank_app")


def bank_key() -> str:
    return _secret("bank_key")


def bank_ready() -> bool:
    """Whether the owner has stored the key to Enable Banking."""
    return "unset" not in (bank_app(), bank_key())


def _secret(key: str) -> str:
    global _expires
    if time.time() >= _expires:
        names = {os.environ[env]: name for name, env in _SECRETS.items()}
        found = _ssm().get_parameters(Names=list(names), WithDecryption=True)["Parameters"]
        _values.clear()
        _values.update({names[p["Name"]]: p["Value"] for p in found})
        _expires = time.time() + _MAX_AGE
    return _values.get(key, "unset")  # what a parameter holds before the owner has set it


def _ssm():
    import boto3
    from botocore.config import Config

    return boto3.client(
        "ssm", config=Config(connect_timeout=1, read_timeout=3, retries={"total_max_attempts": 2})
    )
