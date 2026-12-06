"""Individual IAM exceptions through HTTP and PostgreSQL (requires the test DB)."""

from uuid import uuid4

import pytest
from httpx import AsyncClient

from tests.integration.test_iam_administration import (
    FORBIDDEN,
    USER,
    login,
    request,
)
from tests.integration.test_iam_administration import (
    admin as admin,
)
from tests.integration.test_iam_administration import (
    clean_custom_permissions as clean_custom_permissions,
)


async def test_upsert_and_effective_permissions(client: AsyncClient, admin: dict[str, str]) -> None:
    user = (await request(client, admin, "POST", "/users", 201, USER)).json()["id"]
    role = (
        await request(
            client, admin, "POST", "/roles", 201, {"codigo": "CUSTOM", "nombre": "Custom"}
        )
    ).json()["id"]
    permissions = []
    for code in ("custom.view", "custom.extra"):
        permission = (
            await request(
                client,
                admin,
                "POST",
                "/permissions",
                201,
                {"codigo": code, "nombre": code, "modulo": "iam_test"},
            )
        ).json()
        permissions.append(permission)
    await request(client, admin, "PUT", f"/roles/{role}/permissions/{permissions[0]['id']}")
    await request(client, admin, "PUT", f"/users/{user}/roles/{role}")
    path = f"/users/{user}"
    assert (await request(client, admin, "GET", f"{path}/permissions")).json() == []
    for kind in ("otorgado", "otorgado", "revocado"):
        result = await request(
            client,
            admin,
            "PUT",
            f"{path}/permissions/{permissions[0]['id']}",
            payload={"tipo": kind},
        )
        assert result.json() == {"permiso": "custom.view", "tipo": kind}
        assert (await request(client, admin, "GET", f"{path}/permissions")).json() == [
            result.json()
        ]
    await request(
        client,
        admin,
        "PUT",
        f"{path}/permissions/{permissions[1]['id']}",
        payload={"tipo": "otorgado"},
    )
    assert (await request(client, admin, "GET", f"{path}/effective-permissions")).json() == {
        "roles": ["CUSTOM"],
        "permisos": ["custom.extra"],
    }
    await request(client, admin, "DELETE", f"{path}/permissions/{permissions[0]['id']}", 204)
    assert (await request(client, admin, "GET", f"{path}/effective-permissions")).json() == {
        "roles": ["CUSTOM"],
        "permisos": ["custom.extra", "custom.view"],
    }
    assert (await request(client, admin, "GET", f"/roles/{role}")).json()["permisos"] == [
        "custom.view"
    ]


async def test_non_admin_delegation_and_rejections(
    client: AsyncClient, admin: dict[str, str]
) -> None:
    user = (await request(client, admin, "POST", "/users", 201, USER)).json()["id"]
    catalog = (await request(client, admin, "GET", "/permissions?limit=100")).json()
    assign = next(p for p in catalog if p["codigo"] == "identity.users.assign_permissions")
    target = next(p for p in catalog if p["codigo"] == "identity.roles.delete")
    path = f"/users/{user}/permissions"
    await request(client, admin, "PUT", f"{path}/{assign['id']}", payload={"tipo": "otorgado"})
    actor = await login(client, USER["nombre_usuario"], USER["contrasena"])
    before = (await request(client, admin, "GET", path)).json()
    result = await request(
        client, actor, "PUT", f"{path}/{target['id']}", 403, {"tipo": "otorgado"}
    )
    assert result.json() == FORBIDDEN
    assert (await request(client, admin, "GET", path)).json() == before
    for pid, payload, status, body in (
        (str(uuid4()), {"tipo": "otorgado"}, 404, {"detail": "Permiso no encontrado"}),
        (
            target["id"],
            {"tipo": "invalid"},
            422,
            {
                "detail": [
                    {
                        "type": "literal_error",
                        "loc": ["body", "tipo"],
                        "msg": "Input should be 'otorgado' or 'revocado'",
                    }
                ]
            },
        ),
    ):
        assert (
            await request(client, admin, "PUT", f"{path}/{pid}", status, payload)
        ).json() == body
        assert (await request(client, admin, "GET", path)).json() == before
    result = await request(
        client, actor, "PUT", f"{path}/{target['id']}", payload={"tipo": "revocado"}
    )
    assert result.json() == {"permiso": target["codigo"], "tipo": "revocado"}


@pytest.mark.parametrize("endpoint", ["permissions", "effective-permissions"])
async def test_missing_user(client: AsyncClient, admin: dict[str, str], endpoint: str) -> None:
    result = await request(client, admin, "GET", f"/users/{uuid4()}/{endpoint}", 404)
    assert result.json() == {"detail": "Usuario no encontrado"}
