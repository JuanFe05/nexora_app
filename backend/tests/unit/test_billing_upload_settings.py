import pytest
from pydantic import ValidationError

from nexora.bootstrap.settings import Settings


def test_support_cap_defaults_to_five_mib():
    assert Settings(_env_file=None).billing_support_max_bytes == 5 * 1024 * 1024


@pytest.mark.parametrize("value", [1, 5 * 1024 * 1024])
def test_support_cap_accepts_valid_configuration(value):
    assert Settings(_env_file=None, billing_support_max_bytes=value).billing_support_max_bytes == value


@pytest.mark.parametrize("value", [0, -1, 5 * 1024 * 1024 + 1, 20 * 1024 * 1024])
def test_support_cap_rejects_invalid_configuration(value):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, billing_support_max_bytes=value)
