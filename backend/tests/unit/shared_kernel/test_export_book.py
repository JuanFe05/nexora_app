import asyncio
import io
import zipfile

from nexora.shared_kernel.export import ExportColumn
from nexora.shared_kernel.export_writers import xlsx_book_stream


async def _rows(rows):
    yield rows


async def _build() -> bytes:
    sections = [
        ("Transacción", [ExportColumn("numFactura", "text")], _rows([{"numFactura": "F1"}])),
        ("Usuarios", [ExportColumn("tipoDocumento", "text"), ExportColumn("numDocumento", "text")],
         _rows([{"tipoDocumento": "CC", "numDocumento": "10"}, {"tipoDocumento": "TI", "numDocumento": "11"}])),
    ]
    buffer = io.BytesIO()
    async for block in xlsx_book_stream(sections):
        buffer.write(block)
    return buffer.getvalue()


def test_workbook_has_one_named_sheet_per_section_with_its_own_headers():
    book = zipfile.ZipFile(io.BytesIO(asyncio.run(_build())))
    workbook = book.read("xl/workbook.xml").decode()
    assert 'name="Transacción"' in workbook and 'name="Usuarios"' in workbook
    assert "Hoja1" not in workbook
    first = book.read("xl/worksheets/sheet1.xml").decode()
    second = book.read("xl/worksheets/sheet2.xml").decode()
    assert ">numFactura<" in first and ">F1<" in first
    assert ">tipoDocumento<" in second and ">numDocumento<" in second and ">11<" in second
