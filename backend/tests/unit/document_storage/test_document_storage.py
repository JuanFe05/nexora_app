"""Document storage: UNC policy, adapter selection, physical writes and failure reporting."""

import errno

import pytest

from nexora.document_storage.application.service import (
    DocumentStorageConfig,
    DocumentStorageService,
)
from nexora.document_storage.domain.location import (
    InvalidLocationError,
    is_unc,
    parse_location,
    relative_segments,
)
from nexora.document_storage.domain.ports import (
    AccessStatus,
    DocumentExistsError,
    StorageUnavailableError,
)
from nexora.document_storage.infrastructure.filesystem_store import (
    FilesystemDocumentStore,
    report_for,
)
from nexora.document_storage.infrastructure.local_ops import LocalOps

UNC = r"\\192.0.0.5\publica\FELIPE\Prueba Estanteria"
PDF = b"%PDF-1.4\n%%EOF"


def test_unc_is_parsed_textually_and_kept_exactly():
    location = parse_location(UNC)
    assert (location.host, location.share, location.parts) == (
        "192.0.0.5",
        "publica",
        ("FELIPE", "Prueba Estanteria"),
    )
    assert location.text == UNC
    assert location.share_path == r"\\192.0.0.5\publica"
    assert parse_location("//192.0.0.5/publica/FELIPE").text == r"\\192.0.0.5\publica\FELIPE"
    assert is_unc(UNC) and not is_unc("/mnt/x") and not is_unc(r"\\?\C:\x")


@pytest.mark.parametrize(
    "raw",
    [
        "",
        r"\\host",
        r"\\host\share\..\x",
        r"\\host\sh?are",
        "relativa/ruta",
        "C:\\..\\x",
        "a" * 600,
    ],
)
def test_invalid_locations(raw):
    with pytest.raises(InvalidLocationError):
        parse_location(raw)


@pytest.mark.parametrize("raw", ["../x.pdf", "a/../x.pdf", "a\\b.pdf", "", "a/ b.pdf"])
def test_relative_paths_reject_traversal(raw):
    with pytest.raises(InvalidLocationError):
        relative_segments(raw)


def test_unc_without_credentials_on_linux_is_never_served_locally():
    service = DocumentStorageService(DocumentStorageConfig(windows=False), native=object())
    location = service.parse(UNC)
    report = service.check(location)
    assert report.status is AccessStatus.NOT_CONFIGURED and "NEXORA_STORAGE_SMB" in report.message
    with pytest.raises(StorageUnavailableError):
        service.write(location, ("a.pdf",), PDF, overwrite=False)


def test_local_paths_need_a_configured_root_and_host_allowlist(tmp_path):
    service = DocumentStorageService(DocumentStorageConfig(local_roots=(str(tmp_path),)))
    assert service.parse(str(tmp_path / "x")).kind == "local"
    with pytest.raises(InvalidLocationError, match="UNC"):
        service.parse(str(tmp_path.parent))
    restricted = DocumentStorageService(DocumentStorageConfig(allowed_hosts=("192.0.0.5",)))
    assert restricted.parse(UNC)
    with pytest.raises(InvalidLocationError, match="autorizado"):
        restricted.parse(r"\\otro\share")


@pytest.fixture
def service(tmp_path):
    native = FilesystemDocumentStore(LocalOps())
    config = DocumentStorageConfig(local_roots=(str(tmp_path),), windows=False)
    return DocumentStorageService(config, native=native), tmp_path


def test_check_write_read_delete_and_folder_creation(service):
    svc, root = service
    (root / "dest").mkdir()
    location = svc.parse(str(root / "dest"))
    assert svc.check(location).ok
    svc.write(location, ("Empresa", "Admisiones", "1", "HEV_1.pdf"), PDF, overwrite=False)
    assert (root / "dest/Empresa/Admisiones/1/HEV_1.pdf").read_bytes() == PDF
    assert svc.read(location, "Empresa/Admisiones/1/HEV_1.pdf") == PDF
    assert not list((root / "dest").rglob(".nexora-*"))  # no temp leftovers, probe removed
    svc.delete(location, "Empresa/Admisiones/1/HEV_1.pdf")
    assert not (root / "dest/Empresa/Admisiones/1/HEV_1.pdf").exists()
    svc.delete(location, "Empresa/Admisiones/1/HEV_1.pdf")  # missing file is fine


def test_existing_document_is_not_overwritten_unless_asked(service):
    svc, root = service
    location = svc.parse(str(root))
    svc.write(location, ("a.pdf",), b"old", overwrite=False)
    with pytest.raises(DocumentExistsError):
        svc.write(location, ("a.pdf",), b"new", overwrite=False)
    assert (root / "a.pdf").read_bytes() == b"old"
    svc.write(location, ("a.pdf",), b"new", overwrite=True)
    assert (root / "a.pdf").read_bytes() == b"new"


def test_missing_destination_is_reported_and_not_created(service):
    svc, root = service
    location = svc.parse(str(root / "gone"))
    assert svc.check(location).status is AccessStatus.NOT_FOUND
    with pytest.raises(StorageUnavailableError) as raised:
        svc.write(location, ("a.pdf",), PDF, overwrite=False)
    assert raised.value.report.status is AccessStatus.NOT_FOUND
    assert not (root / "gone").exists()


def test_folder_listing_returns_only_visible_directories(service):
    svc, root = service
    for name in ("b", "A", ".hidden", "$sys"):
        (root / name).mkdir()
    (root / "file.txt").write_text("x")
    assert svc.list_folders(svc.parse(str(root))) == ["A", "b"]


class _Down(LocalOps):
    """Simulates a disconnected server: every filesystem touch fails."""

    def is_dir(self, path: str) -> bool:
        raise ConnectionRefusedError(errno.ECONNREFUSED, "refused")


def test_disconnection_is_reported_and_nothing_is_stored(tmp_path):
    svc = DocumentStorageService(
        DocumentStorageConfig(local_roots=(str(tmp_path),)),
        native=FilesystemDocumentStore(_Down()),
    )
    location = svc.parse(str(tmp_path))
    assert svc.check(location).status is AccessStatus.UNREACHABLE
    with pytest.raises(StorageUnavailableError) as raised:
        svc.write(location, ("a.pdf",), PDF, overwrite=False)
    assert raised.value.report.status is AccessStatus.UNREACHABLE
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize(
    ("exc", "status"),
    [
        (PermissionError(errno.EACCES, "denied"), AccessStatus.PERMISSION_DENIED),
        (FileNotFoundError(errno.ENOENT, "none"), AccessStatus.NOT_FOUND),
        (TimeoutError(), AccessStatus.UNREACHABLE),
        (OSError(errno.EHOSTUNREACH, "no route"), AccessStatus.UNREACHABLE),
        (OSError(errno.ENOSPC, "full"), AccessStatus.ERROR),
    ],
)
def test_error_vocabulary(exc, status):
    assert report_for(exc).status is status


class _FakeSmb:
    """In-memory stand-in for `smbclient` (the real client needs a server)."""

    def __init__(self):
        self.files: dict[str, bytes] = {}
        self.dirs = {r"\\192.0.0.5\publica", r"\\192.0.0.5\publica\FELIPE"}
        self.calls: list[dict] = []

    def _norm(self, path):
        return path.rstrip("\\")

    def stat(self, path, **kw):
        import stat as st
        from types import SimpleNamespace

        from smbprotocol.exceptions import SMBOSError

        self.calls.append(kw)
        path = self._norm(path)
        if path in self.dirs:
            return SimpleNamespace(st_mode=st.S_IFDIR)
        if path in self.files:
            return SimpleNamespace(st_mode=st.S_IFREG)
        raise SMBOSError(0xC0000034, path)  # STATUS_OBJECT_NAME_NOT_FOUND -> ENOENT

    def makedirs(self, path, exist_ok=False, **kw):
        parts = path.split("\\")
        for i in range(5, len(parts) + 1):
            self.dirs.add("\\".join(parts[:i]))

    def open_file(self, path, mode="r", **kw):
        import io

        fake = self

        class _W(io.BytesIO):
            def close(self_inner):
                if "x" in mode:
                    fake.files[path] = self_inner.getvalue()
                super().close()

        if "r" in mode:
            return io.BytesIO(self.files[path])
        return _W()

    def rename(self, src, dst, **kw):
        if dst in self.files:
            raise FileExistsError(dst)
        self.files[dst] = self.files.pop(src)

    def replace(self, src, dst, **kw):
        self.files[dst] = self.files.pop(src)

    def remove(self, path, **kw):
        if path not in self.files:
            raise FileNotFoundError(path)
        del self.files[path]


@pytest.fixture
def smb(monkeypatch):
    from nexora.document_storage.infrastructure import smb_ops

    fake = _FakeSmb()
    monkeypatch.setattr(smb_ops, "smbclient", fake)
    config = DocumentStorageConfig(
        smb_username="svc", smb_password="secret", smb_domain="HOSP", windows=False
    )
    store = FilesystemDocumentStore(smb_ops.SmbOps(config.smb_credentials_for, 5))
    return DocumentStorageService(config, smb=store), fake


def test_smb_adapter_writes_to_the_configured_unc_folder_from_linux(smb):
    svc, fake = smb
    location = svc.parse(UNC)
    base = r"\\192.0.0.5\publica\FELIPE\Prueba Estanteria"
    assert svc.check(location).status is AccessStatus.NOT_FOUND
    fake.dirs.add(base)
    assert svc.check(location).ok
    svc.write(location, ("Emp", "Adm", "HEV_1.pdf"), PDF, overwrite=False)
    assert fake.files[base + r"\Emp\Adm\HEV_1.pdf"] == PDF
    assert not [p for p in fake.files if ".nexora-" in p]
    with pytest.raises(DocumentExistsError):
        svc.write(location, ("Emp", "Adm", "HEV_1.pdf"), b"x", overwrite=False)
    assert svc.read(location, "Emp/Adm/HEV_1.pdf") == PDF
    assert fake.calls[0]["username"] == "HOSP\\svc"  # credentials come from infrastructure


def test_smb_unknown_share_status_is_reported_as_missing_share():
    from smbprotocol.exceptions import SMBOSError

    report = report_for(SMBOSError(0xC00000CC, r"\\192.0.0.5\no_existe"))
    assert report.status is AccessStatus.SHARE_NOT_FOUND


@pytest.mark.parametrize(
    ("ntstatus", "status"),
    [
        (0xC000006D, AccessStatus.AUTH_FAILED),  # STATUS_LOGON_FAILURE
        (0xC0000234, AccessStatus.AUTH_FAILED),  # account locked out
        (0xC0000022, AccessStatus.PERMISSION_DENIED),  # STATUS_ACCESS_DENIED
    ],
)
def test_smb_ntstatus_codes_are_not_reported_as_a_generic_error(ntstatus, status):
    from smbprotocol.exceptions import SMBOSError

    assert report_for(SMBOSError(ntstatus, r"\\host\share")).status is status


def test_each_server_uses_its_own_credentials_and_falls_back_to_the_default():
    config = DocumentStorageConfig(
        smb_username="default",
        smb_password="p0",
        smb_credentials={"192.0.0.90": ("pc90", "p90", "ESTADISTICA-3")},
    )
    assert config.smb_credentials_for("192.0.0.90") == ("pc90", "p90", "ESTADISTICA-3")
    assert config.smb_credentials_for("192.0.0.5") == ("default", "p0", None)
    assert DocumentStorageConfig().smb_credentials_for("192.0.0.5") is None
    only_specific = DocumentStorageConfig(smb_credentials={"a": ("u", "p", None)})
    assert only_specific.smb_configured and only_specific.smb_credentials_for("b") is None


def test_unreachable_smb_server_reports_unreachable_instead_of_crashing(smb, monkeypatch):
    # smbprotocol raises a bare ValueError (not OSError) when the connection times out.
    def refuse(path, **kw):
        raise ValueError("Failed to connect to '192.0.0.5:445': timed out")

    svc, fake = smb
    monkeypatch.setattr(fake, "stat", refuse)
    report = svc.check(svc.parse(UNC))
    assert report.status is AccessStatus.UNREACHABLE
    assert "desconectado" in report.message


def test_move_relocates_a_document_and_never_overwrites(service):
    svc, root = service
    location = svc.parse(str(root))
    svc.write(location, ("corr", "HEV_1.pdf"), b"previous", overwrite=False)
    svc.move(location, ("corr", "HEV_1.pdf"), ("corr", "historial", "HEV_1_old.pdf"))
    assert not (root / "corr" / "HEV_1.pdf").exists()
    assert (root / "corr" / "historial" / "HEV_1_old.pdf").read_bytes() == b"previous"
    svc.write(location, ("corr", "HEV_1.pdf"), b"new", overwrite=False)
    with pytest.raises(DocumentExistsError):
        svc.move(location, ("corr", "HEV_1.pdf"), ("corr", "historial", "HEV_1_old.pdf"))
    assert (root / "corr" / "HEV_1.pdf").read_bytes() == b"new"
    assert (root / "corr" / "historial" / "HEV_1_old.pdf").read_bytes() == b"previous"
