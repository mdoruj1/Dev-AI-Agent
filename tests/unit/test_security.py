from __future__ import annotations

import pytest

from app.security import (
    create_token,
    decode_token,
    hash_password,
    valid_email,
    verify_password,
)


class FakeUser:
    id = 7
    email = "demo@devteam.ai"


def test_password_hash_roundtrip_and_salting():
    first = hash_password("correct horse battery")
    second = hash_password("correct horse battery")
    assert first != second
    assert first.startswith("pbkdf2_sha256$")
    assert verify_password("correct horse battery", first)
    assert not verify_password("wrong password", first)


def test_short_passwords_are_rejected():
    with pytest.raises(ValueError):
        hash_password("12345")


def test_tampered_hash_is_rejected():
    assert not verify_password("anything", "not-a-valid-hash")
    assert not verify_password("anything", "md5$1$abc$def")


def test_email_validation():
    assert valid_email("user@example.com")
    assert not valid_email("not-an-email")
    assert not valid_email("")


def test_token_roundtrip_contains_subject():
    token = create_token(FakeUser())  # type: ignore[arg-type]
    payload = decode_token(token)
    assert payload is not None
    assert payload["sub"] == "7"
    assert payload["email"] == "demo@devteam.ai"


def test_invalid_token_returns_none():
    assert decode_token("definitely.not.a.jwt") is None
