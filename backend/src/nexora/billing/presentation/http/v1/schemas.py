"""Public schemas for billing read operations."""

from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class SyncedItem(BaseModel):
    # Catalog item variants must not silently consume fields from other variants.
    model_config = ConfigDict(extra="forbid")

    id: UUID
    id_origen: int | None
    fecha_sincronizacion: datetime | None


class CompanyItem(SyncedItem):
    id_origen: int
    nit_empresa: str | None
    nombre_empresa: str
    tipo_empresa: str | None


class PatientItem(SyncedItem):
    tipo_documento: str
    numero_documento: str
    primer_nombre: str
    segundo_nombre: str | None
    primer_apellido: str
    segundo_apellido: str | None
    fecha_nacimiento: date | None
    sexo: str | None
    telefono: str | None


class CompanyTypeItem(SyncedItem):
    id_origen: int
    descripcion: str


class CodedDescriptionItem(SyncedItem):
    codigo: str
    descripcion: str


class SourceStatusItem(SyncedItem):
    codigo: str
    nombre: str


class SyncRunItem(BaseModel):
    id: UUID
    consulta: str
    estado: str
    fecha_inicio_ventana: date | None
    fecha_fin_ventana: date | None
    iniciada_en: datetime
    finalizada_en: datetime | None
    leidos: int
    insertados: int
    actualizados: int
    sin_cambios: int
    con_error: int
    mensaje_error: str | None


class PageResponse[T](BaseModel):
    model_config = ConfigDict(from_attributes=True)

    items: list[T]
    total: int
    limit: int
    offset: int


type CatalogItem = (
    CompanyItem | PatientItem | CompanyTypeItem | CodedDescriptionItem | SourceStatusItem
)
