"""Read-only return folder discovery through the authenticated API."""

import pytest

from tests.integration.test_billing_returns_api import (
    RETURNS,
    admin,
    billing_db,
    create_body,
    nas,
    people,
    world,
)

__all__ = ['admin', 'billing_db', 'nas', 'people', 'world']


def tree(root):
    return {
        str(p.relative_to(root)): p.read_bytes() if p.is_file() else None
        for p in root.rglob('*')
    }


async def test_folder_discovery_and_registration_are_read_only(client, world):
    before = tree(world['nas'])
    created = await client.post(RETURNS, headers=world['aux'], json=create_body(world))
    assert created.status_code == 201
    assert tree(world['nas']) == before
    url = f"{RETURNS}/{created.json()['id']}"
    detail = await client.get(url, headers=world['reviewer'])
    assert detail.status_code == 200
    assert detail.json()['almacenamiento_disponible'] is True
    assert all(s['disponible'] for s in detail.json()['soportes_originales'])
    original_id = detail.json()['soportes_originales'][0]['id']
    original = await client.get(f'{url}/original-files/{original_id}', headers=world['reviewer'])
    assert original.status_code == 200 and original.headers['content-type'] == 'application/pdf'
    source = next(world['nas'].rglob('HEV_79308.pdf'))
    folder = source.parent / 'Devoluciones'
    folder.mkdir()
    source.rename(folder / source.name)  # manual billing operation, not a service operation
    snapshot = tree(world['nas'])
    detail = (await client.get(url, headers=world['reviewer'])).json()
    support = next(s for s in detail['soportes_originales'] if s['tipo_soporte'] == 'HEV')
    assert support['disponible'] is True
    assert support['ubicacion_actual'].endswith('/Devoluciones/HEV_79308.pdf')
    assert detail['documentos_devoluciones'] == [{
        'nombre': source.name, 'tamano_bytes': len((folder / source.name).read_bytes()),
        'ruta_relativa': support['ubicacion_actual'],
    }]
    response = await client.get(f'{url}/folder-files/{source.name}', headers=world['reviewer'])
    assert response.status_code == 200
    assert response.headers['content-type'] == 'application/pdf'
    assert response.headers['content-disposition'].startswith('inline;')
    assert response.content == (folder / source.name).read_bytes()
    denied = await client.get(f'{url}/folder-files/{source.name}', headers=world['adv'])
    assert denied.status_code == 404
    assert tree(world['nas']) == snapshot
    # The PDF no longer exists at either expected location.
    (folder / source.name).rename(folder / 'archived.txt')
    detail = (await client.get(url, headers=world['aux'])).json()
    support = next(s for s in detail['soportes_originales'] if s['tipo_soporte'] == 'HEV')
    assert support['disponible'] is False and support['ubicacion_actual'] is None
    missing = await client.get(f'{url}/folder-files/{source.name}', headers=world['aux'])
    assert missing.status_code == 404


@pytest.mark.parametrize('name', ['../x', 'a/b', '%2e%2e%2fx', 'a%2fb', '..%5cx'])
async def test_folder_traversal_is_rejected(client, world, name):
    created = await client.post(RETURNS, headers=world['aux'], json=create_body(world))
    before = tree(world['nas'])
    response = await client.get(
        f"{RETURNS}/{created.json()['id']}/folder-files/{name}", headers=world['aux']
    )
    assert response.status_code in (404, 422)
    assert tree(world['nas']) == before


async def test_unavailable_root_keeps_detail_available(client, world):
    created = await client.post(RETURNS, headers=world['aux'], json=create_body(world))
    root = world['nas']
    root.rename(root.with_name(root.name + '-offline'))
    response = await client.get(f"{RETURNS}/{created.json()['id']}", headers=world['aux'])
    assert response.status_code == 200
    assert response.json()['almacenamiento_disponible'] is False
    assert all(
        not s['disponible'] and s['ubicacion_actual'] is None
        for s in response.json()['soportes_originales']
    )
