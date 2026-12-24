"""A password assigned at creation is temporary: the new user must change it at first login."""

import pytest

from nexora.identity_access.application.use_cases.administration import NewUser, UserAdministration
from tests.support.fakes import (
    FakePasswordHasher,
    FakeSessionRepository,
    FakeTransaction,
    FakeUserRepository,
    FixedClock,
)


class RecordingAdministrationRepository:
    def __init__(self) -> None:
        self.added = []

    async def lock_access_changes(self) -> None:
        return None

    async def add_user(self, user) -> None:
        self.added.append(user)


class CreationWithoutUniquenessQuery(UserAdministration):
    async def _ensure_unique(self, username, email, *, exclude) -> None:
        return None


@pytest.mark.asyncio
async def test_created_user_must_change_the_assigned_password() -> None:
    repository = RecordingAdministrationRepository()
    service = CreationWithoutUniquenessQuery(
        repository=repository,
        users=FakeUserRepository(),
        sessions=FakeSessionRepository(),
        transaction=FakeTransaction(),
        hasher=FakePasswordHasher(),
        clock=FixedClock(),
    )
    await service.create(
        NewUser(
            username="ana",
            email="ana@example.test",
            password="Abc123!x",
            first_name="Ana",
            last_name="Perez",
        )
    )
    (created,) = repository.added
    assert created.password_change_required is True
