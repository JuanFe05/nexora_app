"""Public schemas for billing and synchronization."""

import re
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    StringConstraints,
    ValidationInfo,
    field_validator,
)
from pydantic_core import PydanticCustomError

from nexora.billing.domain.sync import EntityStatus, SyncEntity, SyncRunType, SyncScope, SyncStatus


def _money(value: object) -> object:
    """Serialize NUMERIC values as JSON numbers: int when integral, float otherwise."""
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    return value


Money = Annotated[int | float, BeforeValidator(_money)]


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


class _OperationalItem(SyncedItem):
    id_origen: int
    numero_factura: str | None
    empresa: str
    tipo_documento: str
    numero_documento: str
    paciente: str
    estado_origen: str | None
    estado_gestion: str
    valor_total: Money
    fecha_entrega_soportes: datetime | None
    usuario_envio_soportes: str | None


class AdmissionItem(_OperationalItem):
    numero_admision: str | None
    fecha_admision: datetime


class TransactionItem(_OperationalItem):
    numero_transaccion: str | None
    fecha_transaccion: datetime
    valor_liquidado_paciente: Money
    valor_cargo_entidad: Money | None


class CompanyTypeItem(SyncedItem):
    id_origen: int
    descripcion: str


class CodedDescriptionItem(SyncedItem):
    codigo: str
    descripcion: str


class SourceStatusItem(SyncedItem):
    codigo: str
    nombre: str


class OwnCatalogItem(BaseModel):
    """Catalogo propio de NEXORA (estados y motivos de devolucion): editable, no sincronizado."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    codigo: str
    nombre: str
    descripcion: str | None
    activo: bool
    fecha_actualizacion: datetime


class OwnCatalogWrite(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    codigo: Annotated[str, StringConstraints(min_length=1, max_length=30, to_upper=True)]
    nombre: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    descripcion: Annotated[str | None, StringConstraints(max_length=500)] = None
    activo: bool = True

    @field_validator("descripcion")
    @classmethod
    def blank_description_is_none(cls, value: str | None) -> str | None:
        return value or None


class SyncResult(BaseModel):
    eliminados: int
    iniciada_en: datetime | None
    finalizada_en: datetime | None
    leidos: int
    insertados: int
    actualizados: int
    sin_cambios: int
    con_error: int
    mensaje_error: str | None


class SyncRunItem(SyncResult):
    modo: str | None
    estrategia_deteccion: str | None
    id: UUID
    consulta: SyncScope
    tipo_ejecucion: SyncRunType
    estado: SyncStatus
    fecha_inicio_ventana: date | None
    fecha_fin_ventana: date | None
    solicitada_en: datetime


class SyncEntityDetail(SyncResult):
    entidad: SyncEntity
    orden: int
    estado: EntityStatus


class SyncRunDetail(SyncRunItem):
    detalle: list[SyncEntityDetail]


def _parse_iso_date(value: object) -> date:
    if isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        try:
            return date.fromisoformat(value)
        except ValueError:
            pass
    raise PydanticCustomError("sync_date", "Debe ser una fecha válida en formato AAAA-MM-DD")


IsoDate = Annotated[date, BeforeValidator(_parse_iso_date)]


class ManualSyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    alcance: SyncScope
    fecha_inicial: IsoDate
    fecha_final: IsoDate

    @field_validator("fecha_final")
    @classmethod
    def check_window(cls, end: date, info: ValidationInfo) -> date:
        start = info.data.get("fecha_inicial")
        if start is not None and end < start:
            raise PydanticCustomError(
                "sync_window", "La fecha final no puede ser anterior a la fecha inicial"
            )
        return end


class SyncLastResult(BaseModel):
    nuevos: int
    modificados: int
    sin_cambios: int
    eliminados: int
    errores: int


class SyncScheduleResponse(BaseModel):
    estado: Literal["ACTIVA", "INACTIVA"]
    frecuencia: Literal["DIARIA"]
    hora_programada: str
    zona_horaria: str
    proxima_ejecucion: datetime
    ultimo_latido: datetime | None
    tipo_sincronizacion: Literal["INICIAL", "INCREMENTAL", "RECONCILIACION"]
    estrategia_deteccion: Literal["RECONCILIACION_HASH", "CHANGE_TRACKING"]
    cambio_tracking_disponible: bool | None
    intervalo_reconciliacion_horas: int
    ultima_ejecucion_exitosa: datetime | None
    ultima_reconciliacion_completa: datetime | None
    ultimo_resultado: SyncLastResult | None


class PageResponse[T](BaseModel):
    model_config = ConfigDict(from_attributes=True)

    items: list[T]
    total: int
    limit: int
    offset: int


type CatalogItem = (
    AdmissionItem
    | TransactionItem
    | CompanyItem
    | PatientItem
    | CompanyTypeItem
    | CodedDescriptionItem
    | SourceStatusItem
    | OwnCatalogItem
)
