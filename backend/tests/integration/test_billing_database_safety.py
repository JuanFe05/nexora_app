"""Reject unsafe database targets before integration fixtures can migrate them."""

import pytest

from tests.integration.conftest import _validate_test_database_url


def test_database_guard_rejects_developer_database():
    with pytest.raises(pytest.UsageError, match="database name must end in '_test'"):
        _validate_test_database_url("postgresql+psycopg://localhost:45336/nexora")
    _validate_test_database_url("postgresql+psycopg://localhost:45337/nexora_test")
