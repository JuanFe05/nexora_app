"""Reuse shared export encoders with all encoding and file IO in worker threads."""

import asyncio
import tempfile
from collections.abc import AsyncIterator, Sequence
from contextlib import aclosing

from nexora.statistics.application.export import ExportColumn
from nexora.statistics.application.general_consumption import _thread
from nexora.statistics.infrastructure.export_writers import (
    Chunks,
    XlsxWriter,
    csv_stream,
)


def _csv(columns: Sequence[ExportColumn], rows: list[dict] | None) -> bytes:
    async def chunks():
        if rows is not None:
            yield rows

    async def encode():
        blocks = [block async for block in csv_stream(columns, chunks())]
        return blocks[0] if rows is None else blocks[1]

    return asyncio.run(encode())


async def csv_snapshot_stream(columns: Sequence[ExportColumn], chunks: Chunks):
    async with aclosing(chunks):
        yield await _thread(_csv, columns, None)
        async for chunk in chunks:
            yield await _thread(_csv, columns, chunk)


async def xlsx_snapshot_stream(
    columns: Sequence[ExportColumn], chunks: Chunks,
) -> AsyncIterator[bytes]:
    target = await _thread(tempfile.TemporaryFile)
    writer = None
    try:
        writer = await _thread(XlsxWriter, target, columns)
        async with aclosing(chunks):
            async for chunk in chunks:
                await _thread(writer.write_rows, chunk)
        await _thread(writer.close)
        writer = None
        await _thread(target.seek, 0)
        while block := await _thread(target.read, 64 * 1024):
            yield block
    finally:
        if writer is not None:
            await _thread(writer.close)
        await _thread(target.close)


WRITERS = {
    "csv": (csv_snapshot_stream, "text/csv; charset=utf-8", "csv"),
    "xlsx": (
        xlsx_snapshot_stream,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "xlsx",
    ),
}
