"""Equivalence and SQL-shape checks for report-local optimizations."""

from datetime import date

import pytest
from tests.unit.statistics.test_incapacities import SearchReader

from nexora.statistics.application.incapacities import IncapacitiesFilter
from nexora.statistics.infrastructure.incapacities_source import SqlServerIncapacitiesSource


@pytest.mark.asyncio
@pytest.mark.parametrize("search, ids", [("", [1, 2, 3]), ("Valle%", [2, 3]), ("missing", [])])
async def test_page_and_stream_equivalence(search: str, ids: list[int]) -> None:
    source = SqlServerIncapacitiesSource(SearchReader())
    filters = IncapacitiesFilter(
        date(2026, 1, 1), date(2026, 1, 31), sedes=(), empresas=(3,), search=search,
    )
    exported = [row async for chunk in source.stream(filters) for row in chunk]
    assert [row["cnsctvo_incpcdds"] for row in exported] == ids
    for offset in range(len(ids) + 2):
        page = await source.page(filters, 1, offset)
        assert page.total == len(ids)
        assert page.items == exported[offset:offset + 1]


class RecordingReader(SearchReader):
    def __init__(self) -> None:
        self.sql: list[str] = []

    async def fetch_all(self, query, params=None):
        self.sql.append(query.sql)
        return await super().fetch_all(query, params)


@pytest.mark.asyncio
async def test_empty_search_page_avoids_search_expressions_and_wildcard_projection() -> None:
    reader = RecordingReader()
    source = SqlServerIncapacitiesSource(reader)
    filters = IncapacitiesFilter(date(2026, 1, 1), date(2026, 1, 31), sedes=(), empresas=())
    page = await source.page(filters, 1, 0)
    assert page.total == 5
    assert "CHARINDEX" not in reader.sql[0]
    assert "SELECT *," not in reader.sql[0]
