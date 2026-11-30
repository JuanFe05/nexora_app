"""ETL de Facturas Detalladas compartido con Consumo General."""

from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import aclosing

from nexora.statistics.application.general_billing import Row, process_chunks
from nexora.statistics.domain.general_consumption import fila_cumple


async def process_invoice_chunks(chunks: AsyncIterator[list[Row]]) -> AsyncGenerator[Row]:
    async def mapped_chunks() -> AsyncGenerator[list[Row]]:
        async for chunk in chunks:
            yield [raw | {"usrio_mdfca": raw.get("usrio_realiza")} for raw in chunk]

    try:
        async with aclosing(process_chunks(mapped_chunks(), matches=fila_cumple)) as rows:
            async for row in rows:
                yield row
    finally:
        close = getattr(chunks, "aclose", None)
        if close is not None:
            await close()
