import pytest

from nexora.document_storage.application.service import (
    DocumentStorageConfig,
    DocumentStorageService,
)
from nexora.document_storage.domain.location import InvalidLocationError
from nexora.document_storage.domain.ports import StorageUnavailableError
from nexora.document_storage.infrastructure.filesystem_store import FilesystemDocumentStore
from nexora.document_storage.infrastructure.local_ops import LocalOps
from tests.unit.document_storage.test_document_storage import smb

__all__ = ['smb']


def test_read_only_pdf_listing(tmp_path):
    folder = tmp_path / 'Devoluciones'
    folder.mkdir()
    for name in ('b.pdf', 'A.PDF', '.hidden.pdf', '$system.pdf', 'other.txt'):
        (folder / name).write_bytes(b'pdf')
    (folder / 'directory.pdf').mkdir()
    svc = DocumentStorageService(
        DocumentStorageConfig(local_roots=(str(tmp_path),)),
        native=FilesystemDocumentStore(LocalOps()),
    )
    location = svc.parse(str(tmp_path))
    assert [(f.name, f.size_bytes) for f in svc.list_files(location, ('Devoluciones',))] == [
        ('A.PDF', 3), ('b.pdf', 3)
    ]
    assert svc.list_files(location, ('missing',)) == []
    with pytest.raises(InvalidLocationError):
        svc.list_files(location, ('..',))
    with pytest.raises(StorageUnavailableError):
        svc.list_files(svc.parse(str(tmp_path / 'unavailable')), ())
    assert sorted(p.name for p in tmp_path.iterdir()) == ['Devoluciones']


def test_smb_file_listing_filters_and_caps(smb, monkeypatch):
    from types import SimpleNamespace

    from nexora.document_storage.infrastructure import smb_ops

    svc, fake = smb
    location = svc.parse(r'\\server\share')
    fake.dirs.add(location.text)

    def entry(name, regular=True, hidden=False):
        return SimpleNamespace(
            name=name,
            is_file=lambda **kw: regular,
            stat=lambda **kw: SimpleNamespace(st_size=7, st_file_attributes=2 if hidden else 0),
        )

    entries = [entry(f'{n:04}.pdf') for n in range(510)]
    entries += [entry('.hidden.pdf'), entry('$sys.pdf'), entry('a.txt')]
    entries += [entry('directory.pdf', False), entry('hidden.pdf', hidden=True)]
    calls = []

    def scandir(path, **kw):
        calls.append((path, kw))
        return entries

    monkeypatch.setattr(smb_ops.smbclient, 'scandir', scandir, raising=False)
    files = svc.list_files(location, ('Devoluciones',))
    assert [(f.name, f.size_bytes) for f in files] == [
        (f'{n:04}.pdf', 7) for n in range(500)
    ]
    assert calls[0][0] == location.text + r'\Devoluciones'
    assert calls[0][1]['username'] == r'HOSP\svc'
    with pytest.raises(InvalidLocationError):
        svc.list_files(location, ('a/b',))
    assert fake.files == {}
