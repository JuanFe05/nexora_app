"""Preferencia de apariencia por usuario: persistencia, aislamiento y validacion."""

from httpx import AsyncClient

from tests.integration.conftest import ORIGIN, PASSWORD, Seeder
from tests.integration.test_iam_administration import login

PATH = "/api/v1/profile/preferences"


async def me_theme(client: AsyncClient, headers: dict[str, str]) -> str | None:
    response = await client.get("/api/v1/auth/me", headers=headers)
    assert response.status_code == 200
    return response.json()["usuario"]["tema"]


async def test_theme_defaults_to_none_and_persists_across_logins(client: AsyncClient, seeder: Seeder):
    await seeder.create_user()
    headers = await login(client, "jperez")
    assert await me_theme(client, headers) is None
    response = await client.patch(PATH, json={"tema": "dark"}, headers=headers)
    assert (response.status_code, response.json()) == (200, {"tema": "dark"})
    # Un inicio de sesion nuevo (otro equipo) recupera la ultima preferencia guardada.
    login_response = await client.post(
        "/api/v1/auth/login",
        json={"identificador": "jperez", "contrasena": PASSWORD},
        headers={"origin": ORIGIN},
    )
    assert login_response.json()["usuario"]["tema"] == "dark"
    assert await me_theme(client, await login(client, "jperez")) == "dark"


async def test_theme_is_independent_per_user(client: AsyncClient, seeder: Seeder):
    await seeder.create_user()
    await seeder.create_user(username="other", email="other@example.test")
    first = await login(client, "jperez")
    second = await login(client, "other")
    assert (await client.patch(PATH, json={"tema": "dark"}, headers=first)).status_code == 200
    assert await me_theme(client, second) is None
    assert (await client.patch(PATH, json={"tema": "light"}, headers=second)).status_code == 200
    assert await me_theme(client, first) == "dark"


async def test_invalid_theme_is_rejected_and_keeps_stored_value(client: AsyncClient, seeder: Seeder):
    await seeder.create_user()
    headers = await login(client, "jperez")
    await client.patch(PATH, json={"tema": "dark"}, headers=headers)
    for body in ({"tema": "auto"}, {"tema": None}, {}, {"tema": "light", "extra": 1}):
        assert (await client.patch(PATH, json=body, headers=headers)).status_code == 422
    assert await me_theme(client, headers) == "dark"


async def test_preferences_require_authentication(client: AsyncClient):
    assert (await client.patch(PATH, json={"tema": "dark"})).status_code == 401
