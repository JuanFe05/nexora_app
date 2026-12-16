"""Modelo de persistencia del contexto de facturacion (esquema `billing`).

Reglas de propiedad:
- Columnas de ORIGEN (`id_origen`, datos de SQL Server, `hash_origen`): las escribe la
  sincronizacion con una lista explicita de columnas.
- Columnas de GESTION (`id_estado_gestion`, `fecha_entrega_soportes`, `id_usuario_envia`,
  devoluciones): son de NEXORA y la sincronizacion jamas las sobrescribe.
- `id_usuario_*` son UUID logicos hacia `iam.usuario`: sin FK fisica (otro contexto).
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from nexora.billing.domain.management_status import PENDING_STATUS_ID
from nexora.billing.domain.sync import EntityStatus, SyncEntity, SyncRunType, SyncScope, SyncStatus
from nexora.shared_kernel.persistence import Base

SCHEMA = "billing"
_TS = DateTime(timezone=True)
_MONEY = Numeric(18, 3)


class _Audit:
    created_at: Mapped[datetime] = mapped_column(
        "fecha_creacion", _TS, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        "fecha_actualizacion", _TS, nullable=False, server_default=func.now(), onupdate=func.now()
    )


class _Synced(_Audit):
    synced_at: Mapped[datetime | None] = mapped_column("fecha_sincronizacion", _TS)


class _SyncedHashed(_Synced):
    source_updated_at: Mapped[datetime | None] = mapped_column("fecha_actualizacion_origen", _TS)
    source_hash: Mapped[str | None] = mapped_column("hash_origen", String(64))


def _id(name: str) -> Mapped[UUID]:
    return mapped_column(name, PG_UUID(as_uuid=True), primary_key=True, default=uuid4)


# --------------------------------------------------------------------------- catalogos de origen


class CompanyTypeModel(_Synced, Base):
    __tablename__ = "tipos_empresas"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_tipo_empresa")
    source_id: Mapped[int] = mapped_column("id_origen", BigInteger, nullable=False, unique=True)
    description: Mapped[str] = mapped_column("descripcion", String(200), nullable=False)


class DocumentTypeModel(_Synced, Base):
    __tablename__ = "tipos_documentos"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_tipo_documento")
    code: Mapped[str] = mapped_column(
        "codigo_tipo_documento", String(10), nullable=False, unique=True
    )
    source_id: Mapped[int | None] = mapped_column("id_origen", BigInteger, unique=True)
    description: Mapped[str] = mapped_column("descripcion", String(200), nullable=False)


class SexModel(_Synced, Base):
    __tablename__ = "sexos"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_sexo")
    code: Mapped[str] = mapped_column("codigo_sexo", String(10), nullable=False, unique=True)
    source_id: Mapped[int | None] = mapped_column("id_origen", BigInteger, unique=True)
    description: Mapped[str] = mapped_column("descripcion", String(200), nullable=False)


class SourceStatusModel(_Synced, Base):
    __tablename__ = "estados_origen"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_estado_origen")
    code: Mapped[str] = mapped_column(
        "codigo_estado_origen", String(10), nullable=False, unique=True
    )
    source_id: Mapped[int | None] = mapped_column("id_origen", BigInteger, unique=True)
    name: Mapped[str] = mapped_column("nombre", String(200), nullable=False)


# ---------------------------------------------------------------- catalogos propios de NEXORA


class ManagementStatusModel(_Audit, Base):
    __tablename__ = "estados_gestion"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_estado_gestion")
    code: Mapped[str] = mapped_column("codigo", String(20), nullable=False, unique=True)
    name: Mapped[str] = mapped_column("nombre", String(50), nullable=False)
    description: Mapped[str | None] = mapped_column("descripcion", String(300))
    active: Mapped[bool] = mapped_column(
        "estado", Boolean, nullable=False, server_default=text("true")
    )


class ReturnStatusModel(_Audit, Base):
    __tablename__ = "estados_devoluciones"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_estado_devolucion")
    code: Mapped[str] = mapped_column("codigo", String(30), nullable=False, unique=True)
    name: Mapped[str] = mapped_column("nombre", String(100), nullable=False)
    description: Mapped[str | None] = mapped_column("descripcion", Text)
    active: Mapped[bool] = mapped_column(
        "estado", Boolean, nullable=False, server_default=text("true")
    )


class ReturnReasonModel(_Audit, Base):
    """Motivo de devolucion: catalogo propio y editable, relacionado con ambas devoluciones."""

    __tablename__ = "motivos_devoluciones"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_motivo_devolucion")
    code: Mapped[str] = mapped_column("codigo", String(30), nullable=False, unique=True)
    name: Mapped[str] = mapped_column("nombre", String(200), nullable=False, unique=True)
    description: Mapped[str | None] = mapped_column("descripcion", Text)
    active: Mapped[bool] = mapped_column(
        "estado", Boolean, nullable=False, server_default=text("true")
    )


# ------------------------------------------------------------------------- entidades maestras


class CompanyModel(_SyncedHashed, Base):
    """Empresa. El NIT NO es unico: dos empresas distintas pueden compartirlo."""

    __tablename__ = "empresas"
    __table_args__ = (Index("ix_empresas_nit_empresa", "nit_empresa"), {"schema": SCHEMA})
    id: Mapped[UUID] = _id("id_empresa")
    source_id: Mapped[int] = mapped_column("id_origen", BigInteger, nullable=False, unique=True)
    company_type_id = mapped_column(
        "id_tipo_empresa",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.tipos_empresas.id_tipo_empresa", ondelete="RESTRICT"),
        index=True,
    )
    tax_id: Mapped[str | None] = mapped_column("nit_empresa", String(30))
    name: Mapped[str] = mapped_column("nombre_empresa", String(300), nullable=False)


class PatientModel(_SyncedHashed, Base):
    __tablename__ = "pacientes"
    __table_args__ = (
        UniqueConstraint("id_tipo_documento", "numero_documento", name="uq_pacientes_documento"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_paciente")
    # `tbAfiliados.unco`: hoy las consultas no lo exponen, por eso es NULL-able.
    source_id: Mapped[int | None] = mapped_column("id_origen", BigInteger, unique=True)
    document_type_id = mapped_column(
        "id_tipo_documento",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.tipos_documentos.id_tipo_documento", ondelete="RESTRICT"),
        nullable=False,
    )
    document_number: Mapped[str] = mapped_column("numero_documento", String(30), nullable=False)
    first_name: Mapped[str] = mapped_column("primer_nombre", String(100), nullable=False)
    middle_name: Mapped[str | None] = mapped_column("segundo_nombre", String(100))
    first_surname: Mapped[str] = mapped_column("primer_apellido", String(100), nullable=False)
    second_surname: Mapped[str | None] = mapped_column("segundo_apellido", String(100))
    birth_date: Mapped[date | None] = mapped_column("fecha_nacimiento", Date)
    sex_id = mapped_column(
        "id_sexo",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.sexos.id_sexo", ondelete="RESTRICT"),
        index=True,
    )
    phone: Mapped[str | None] = mapped_column("telefono", String(30))


# ------------------------------------------------------------------------ registros operativos


class _Fact(_SyncedHashed):
    deleted_at: Mapped[datetime | None] = mapped_column("eliminado_origen_en", _TS)


class AdmissionModel(_Fact, Base):
    """Admision. `id_origen` = `tbAdmisiones.unco`; se asume una fila por admision (D1)."""

    __tablename__ = "admisiones"
    __table_args__ = (
        CheckConstraint("valor_total >= 0", name="valor_total_no_negativo"),
        Index("ix_admisiones_numero_factura", "numero_factura"),
        Index("ix_admisiones_fecha_admision", "fecha_admision"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_admision")
    # --- origen
    source_id: Mapped[int] = mapped_column("id_origen", BigInteger, nullable=False, unique=True)
    admission_number: Mapped[str | None] = mapped_column("numero_admision", String(30), unique=True)
    invoice_number: Mapped[str | None] = mapped_column("numero_factura", Text)
    company_id = mapped_column(
        "id_empresa",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.empresas.id_empresa", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    patient_id = mapped_column(
        "id_paciente",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.pacientes.id_paciente", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    admission_date: Mapped[datetime] = mapped_column("fecha_admision", _TS, nullable=False)
    total_value: Mapped[Decimal] = mapped_column("valor_total", _MONEY, nullable=False)
    source_status_id = mapped_column(
        "id_estado_origen",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.estados_origen.id_estado_origen", ondelete="RESTRICT"),
        index=True,
    )
    # --- gestion NEXORA
    management_status_id = mapped_column(
        "id_estado_gestion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.estados_gestion.id_estado_gestion", ondelete="RESTRICT"),
        nullable=False,
        default=PENDING_STATUS_ID,
        server_default=str(PENDING_STATUS_ID),
        index=True,
    )
    supports_delivered_at: Mapped[datetime | None] = mapped_column("fecha_entrega_soportes", _TS)
    sent_by_user_id: Mapped[UUID | None] = mapped_column("id_usuario_envia", PG_UUID(as_uuid=True))


class TransactionModel(_Fact, Base):
    """Transaccion. `id_origen` = `tbTransacciones.unco`."""

    __tablename__ = "transacciones"
    __table_args__ = (
        CheckConstraint("valor_total >= 0", name="valor_total_no_negativo"),
        CheckConstraint("valor_liquidado_paciente >= 0", name="valor_liquidado_no_negativo"),
        Index("ix_transacciones_numero_factura", "numero_factura"),
        Index("ix_transacciones_fecha_transaccion", "fecha_transaccion"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_transaccion")
    source_id: Mapped[int] = mapped_column("id_origen", BigInteger, nullable=False, unique=True)
    transaction_number: Mapped[str | None] = mapped_column(
        "numero_transaccion", String(30), unique=True
    )
    #: Factura agrupada; varias transacciones pueden compartirla (sin UNIQUE).
    invoice_number: Mapped[str | None] = mapped_column("numero_factura", String(50))
    company_id = mapped_column(
        "id_empresa",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.empresas.id_empresa", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    patient_id = mapped_column(
        "id_paciente",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.pacientes.id_paciente", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    transaction_date: Mapped[datetime] = mapped_column("fecha_transaccion", _TS, nullable=False)
    total_value: Mapped[Decimal] = mapped_column("valor_total", _MONEY, nullable=False)
    patient_paid_value: Mapped[Decimal] = mapped_column(
        "valor_liquidado_paciente", _MONEY, nullable=False
    )
    entity_charge_value: Mapped[Decimal] = mapped_column(
        "valor_cargo_entidad",
        _MONEY,
        Computed("valor_total - valor_liquidado_paciente", persisted=True),
    )
    source_status_id = mapped_column(
        "id_estado_origen",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.estados_origen.id_estado_origen", ondelete="RESTRICT"),
        index=True,
    )
    management_status_id = mapped_column(
        "id_estado_gestion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.estados_gestion.id_estado_gestion", ondelete="RESTRICT"),
        nullable=False,
        default=PENDING_STATUS_ID,
        server_default=str(PENDING_STATUS_ID),
        index=True,
    )
    supports_delivered_at: Mapped[datetime | None] = mapped_column("fecha_entrega_soportes", _TS)
    sent_by_user_id: Mapped[UUID | None] = mapped_column("id_usuario_envia", PG_UUID(as_uuid=True))


# ------------------------------------------------------------------------------- devoluciones


class _ReturnBase(_Audit):
    return_number: Mapped[str | None] = mapped_column("numero_devolucion", String(30))
    reason: Mapped[str] = mapped_column("motivo", Text, nullable=False)
    returned_by_user_id: Mapped[UUID | None] = mapped_column(
        "id_usuario_devuelve", PG_UUID(as_uuid=True)
    )
    responsible_user_id: Mapped[UUID | None] = mapped_column(
        "id_usuario_responsable", PG_UUID(as_uuid=True)
    )
    returned_at: Mapped[datetime] = mapped_column("fecha_devolucion", _TS, nullable=False)
    corrected_at: Mapped[datetime | None] = mapped_column("fecha_correccion", _TS)
    resent_at: Mapped[datetime | None] = mapped_column("fecha_reenvio", _TS)
    correction_note: Mapped[str | None] = mapped_column("observacion_correccion", Text)


class AdmissionReturnModel(_ReturnBase, Base):
    __tablename__ = "devoluciones_admisiones"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_devolucion")
    admission_id = mapped_column(
        "id_admision",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.admisiones.id_admision", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    return_status_id = mapped_column(
        "id_estado_devolucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.estados_devoluciones.id_estado_devolucion", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    return_reason_id = mapped_column(
        "id_motivo_devolucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.motivos_devoluciones.id_motivo_devolucion", ondelete="RESTRICT"),
        index=True,
    )


class TransactionReturnModel(_ReturnBase, Base):
    __tablename__ = "devoluciones_transacciones"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_devolucion")
    transaction_id = mapped_column(
        "id_transaccion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.transacciones.id_transaccion", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    return_status_id = mapped_column(
        "id_estado_devolucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.estados_devoluciones.id_estado_devolucion", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    return_reason_id = mapped_column(
        "id_motivo_devolucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.motivos_devoluciones.id_motivo_devolucion", ondelete="RESTRICT"),
        index=True,
    )


# ----------------------------------------------------------------- devoluciones documentales


class ReturnModel(_Audit, Base):
    """Un ciclo de devolucion sobre una admision o transaccion (estado propio de NEXORA)."""

    __tablename__ = "devoluciones"
    __table_args__ = (
        CheckConstraint("tipo_registro IN ('ADMISION','TRANSACCION')", name="tipo_registro"),
        CheckConstraint(
            "estado IN ('PENDIENTE','EN_GESTION','REENVIADA','ACEPTADA','CERRADA')", name="estado"
        ),
        CheckConstraint("ciclo >= 1", name="ciclo"),
        UniqueConstraint("tipo_registro", "id_registro", "ciclo", name="registro_ciclo"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_devolucion")
    record_type: Mapped[str] = mapped_column("tipo_registro", String(15), nullable=False)
    record_id: Mapped[UUID] = mapped_column("id_registro", PG_UUID(as_uuid=True), nullable=False)
    cycle: Mapped[int] = mapped_column("ciclo", SmallInteger, nullable=False, server_default="1")
    previous_id: Mapped[UUID | None] = mapped_column(
        "id_devolucion_anterior",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.devoluciones.id_devolucion", ondelete="RESTRICT"),
    )
    reason_id: Mapped[UUID | None] = mapped_column(
        "id_motivo_devolucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.motivos_devoluciones.id_motivo_devolucion", ondelete="RESTRICT"),
    )
    general_reason: Mapped[str] = mapped_column("motivo_general", Text, nullable=False)
    status: Mapped[str] = mapped_column(
        "estado", String(15), nullable=False, server_default="PENDIENTE"
    )
    created_by: Mapped[UUID] = mapped_column("id_usuario_crea", PG_UUID(as_uuid=True))
    assigned_to: Mapped[UUID] = mapped_column("id_usuario_asignado", PG_UUID(as_uuid=True))
    resent_at: Mapped[datetime | None] = mapped_column("fecha_reenvio", _TS)
    resent_by: Mapped[UUID | None] = mapped_column("id_usuario_reenvia", PG_UUID(as_uuid=True))
    reviewed_at: Mapped[datetime | None] = mapped_column("fecha_revision", _TS)
    reviewed_by: Mapped[UUID | None] = mapped_column("id_usuario_revisa", PG_UUID(as_uuid=True))
    review_result: Mapped[str | None] = mapped_column("resultado_revision", String(20))
    closed_at: Mapped[datetime | None] = mapped_column("fecha_cierre", _TS)
    closed_by: Mapped[UUID | None] = mapped_column("id_usuario_cierra", PG_UUID(as_uuid=True))


class ReturnDocumentModel(_Audit, Base):
    __tablename__ = "devoluciones_documentos"
    __table_args__ = (
        CheckConstraint(
            "estado IN ('PENDIENTE','CORREGIDO','ACEPTADO','RECHAZADO')", name="estado"
        ),
        CheckConstraint("faltante OR id_soporte IS NOT NULL", name="origen"),
        UniqueConstraint("id_devolucion", "tipo_soporte", "id_soporte", name="soporte"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_devolucion_documento")
    return_id: Mapped[UUID] = mapped_column(
        "id_devolucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.devoluciones.id_devolucion", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    support_type: Mapped[str] = mapped_column("tipo_soporte", String(10), nullable=False)
    support_id: Mapped[UUID | None] = mapped_column("id_soporte", PG_UUID(as_uuid=True))
    missing: Mapped[bool] = mapped_column(
        "faltante", Boolean, nullable=False, server_default=text("false")
    )
    reason_id: Mapped[UUID | None] = mapped_column(
        "id_motivo_devolucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.motivos_devoluciones.id_motivo_devolucion", ondelete="RESTRICT"),
    )
    observation: Mapped[str] = mapped_column("observacion", Text, nullable=False)
    status: Mapped[str] = mapped_column(
        "estado", String(10), nullable=False, server_default="PENDIENTE"
    )


class ReturnVersionModel(Base):
    """Cada version de archivo de un documento devuelto. Nunca se elimina ni se sobrescribe."""

    __tablename__ = "devoluciones_versiones"
    __table_args__ = (
        CheckConstraint("origen IN ('ORIGINAL','CORRECCION')", name="origen"),
        CheckConstraint("version >= 1", name="version"),
        UniqueConstraint("id_devolucion_documento", "version", name="version_unica"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_version")
    document_id: Mapped[UUID] = mapped_column(
        "id_devolucion_documento",
        PG_UUID(as_uuid=True),
        ForeignKey(
            f"{SCHEMA}.devoluciones_documentos.id_devolucion_documento", ondelete="RESTRICT"
        ),
        nullable=False,
    )
    version: Mapped[int] = mapped_column("version", SmallInteger, nullable=False)
    origin: Mapped[str] = mapped_column("origen", String(10), nullable=False)
    file_name: Mapped[str] = mapped_column("nombre_archivo", String(255), nullable=False)
    original_name: Mapped[str] = mapped_column("nombre_original", String(255), nullable=False)
    relative_path: Mapped[str] = mapped_column("ruta_relativa", Text, nullable=False)
    size_bytes: Mapped[int] = mapped_column("tamano_bytes", BigInteger, nullable=False)
    sha256: Mapped[str] = mapped_column("hash_sha256", String(64), nullable=False)
    user_id: Mapped[UUID] = mapped_column("id_usuario", PG_UUID(as_uuid=True), nullable=False)
    at: Mapped[datetime] = mapped_column("fecha", _TS, nullable=False, server_default=func.now())


class ReturnEventModel(Base):
    __tablename__ = "devoluciones_eventos"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_evento")
    return_id: Mapped[UUID] = mapped_column(
        "id_devolucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.devoluciones.id_devolucion", ondelete="RESTRICT"),
        nullable=False,
    )
    action: Mapped[str] = mapped_column("accion", String(30), nullable=False)
    detail: Mapped[str | None] = mapped_column("detalle", Text)
    user_id: Mapped[UUID] = mapped_column("id_usuario", PG_UUID(as_uuid=True), nullable=False)
    at: Mapped[datetime] = mapped_column("fecha", _TS, nullable=False, server_default=func.clock_timestamp())


class NotificationModel(Base):
    """Aviso interno de NEXORA dirigido a un usuario; `ruta` lleva al detalle relacionado."""

    __tablename__ = "notificaciones"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_notificacion")
    user_id: Mapped[UUID] = mapped_column("id_usuario", PG_UUID(as_uuid=True), nullable=False)
    kind: Mapped[str] = mapped_column("tipo", String(40), nullable=False)
    title: Mapped[str] = mapped_column("titulo", String(200), nullable=False)
    message: Mapped[str] = mapped_column("mensaje", Text, nullable=False)
    route: Mapped[str | None] = mapped_column("ruta", String(300))
    read: Mapped[bool] = mapped_column(
        "leida", Boolean, nullable=False, server_default=text("false")
    )
    at: Mapped[datetime] = mapped_column("fecha", _TS, nullable=False, server_default=func.clock_timestamp())


# -------------------------------------------------------------------------------- monitoreo


def _allowed_values(column: str, values: Iterable[StrEnum]) -> str:
    return f"{column} IN ({','.join(repr(value.value) for value in values)})"


class _SyncResult:
    deleted_count: Mapped[int] = mapped_column(
        "eliminados", Integer, nullable=False, server_default="0"
    )
    started_at: Mapped[datetime | None] = mapped_column("iniciada_en", _TS)
    finished_at: Mapped[datetime | None] = mapped_column("finalizada_en", _TS)
    read_count: Mapped[int] = mapped_column("leidos", Integer, nullable=False, server_default="0")
    inserted_count: Mapped[int] = mapped_column(
        "insertados", Integer, nullable=False, server_default="0"
    )
    updated_count: Mapped[int] = mapped_column(
        "actualizados", Integer, nullable=False, server_default="0"
    )
    unchanged_count: Mapped[int] = mapped_column(
        "sin_cambios", Integer, nullable=False, server_default="0"
    )
    error_count: Mapped[int] = mapped_column(
        "con_error", Integer, nullable=False, server_default="0"
    )
    error_message: Mapped[str | None] = mapped_column("mensaje_error", Text)


class SyncRunModel(_SyncResult, Base):
    __tablename__ = "ejecuciones_sincronizacion"
    __table_args__ = (
        CheckConstraint(_allowed_values("estado", SyncStatus), name="estado_valido"),
        CheckConstraint(_allowed_values("consulta", SyncScope), name="consulta_valida"),
        CheckConstraint(_allowed_values("tipo_ejecucion", SyncRunType), name="tipo_valido"),
        CheckConstraint(
            "tipo_ejecucion <> 'AUTOMATICA' OR fecha_programada IS NOT NULL",
            name="automatica_fecha",
        ),
        Index("ix_ejecuciones_sincronizacion_solicitada_en", text("solicitada_en DESC")),
        Index(
            "uq_ejecuciones_sincronizacion_activa",
            text("(1)"),
            unique=True,
            postgresql_where=text("estado IN ('PENDING','RUNNING')"),
        ),
        Index(
            "uq_ejecuciones_sincronizacion_automatica_fecha",
            "fecha_programada",
            unique=True,
            postgresql_where=text("tipo_ejecucion = 'AUTOMATICA'"),
        ),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_ejecucion")
    mode: Mapped[str | None] = mapped_column("modo", String(20))
    strategy: Mapped[str | None] = mapped_column("estrategia_deteccion", String(30))
    change_tracking_available: Mapped[bool | None] = mapped_column(
        "cambio_tracking_disponible", Boolean
    )
    query: Mapped[str] = mapped_column("consulta", String(30), nullable=False)
    window_start: Mapped[date | None] = mapped_column("fecha_inicio_ventana", Date)
    window_end: Mapped[date | None] = mapped_column("fecha_fin_ventana", Date)
    status: Mapped[str] = mapped_column("estado", String(10), nullable=False)
    run_type: Mapped[str] = mapped_column(
        "tipo_ejecucion", String(12), nullable=False, server_default=SyncRunType.MANUAL.value
    )
    requested_at: Mapped[datetime] = mapped_column(
        "solicitada_en", _TS, nullable=False, server_default=func.now()
    )
    scheduled_date: Mapped[date | None] = mapped_column("fecha_programada", Date)
    requested_by_user_id: Mapped[UUID | None] = mapped_column(
        "id_usuario_solicita", PG_UUID(as_uuid=True)
    )


class SyncRunDetailModel(_SyncResult, _Audit, Base):
    __tablename__ = "ejecuciones_sincronizacion_detalle"
    __table_args__ = (
        CheckConstraint(_allowed_values("entidad", SyncEntity), name="entidad_valida"),
        CheckConstraint("orden BETWEEN 1 AND 8", name="orden_valido"),
        CheckConstraint(_allowed_values("estado", EntityStatus), name="estado_valido"),
        UniqueConstraint(
            "id_ejecucion",
            "entidad",
            name="uq_ejecuciones_sincronizacion_detalle_ejecucion_entidad",
        ),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_detalle")
    run_id: Mapped[UUID] = mapped_column(
        "id_ejecucion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.ejecuciones_sincronizacion.id_ejecucion", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    entity: Mapped[str] = mapped_column("entidad", String(30), nullable=False)
    order: Mapped[int] = mapped_column("orden", SmallInteger, nullable=False)
    status: Mapped[str] = mapped_column(
        "estado", String(10), nullable=False, server_default=EntityStatus.PENDING.value
    )


class SyncWorkerStateModel(Base):
    __tablename__ = "sincronizacion_worker_estado"
    __table_args__ = (CheckConstraint("id = 1", name="id_unico"), {"schema": SCHEMA})

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    last_heartbeat_at: Mapped[datetime] = mapped_column("ultimo_latido", _TS, nullable=False)
    started_at: Mapped[datetime] = mapped_column("iniciado_en", _TS, nullable=False)
    automatic_enabled: Mapped[bool] = mapped_column(
        "automatica_habilitada", Boolean, nullable=False
    )


# -------------------------------------------------------------------- soportes y almacenamiento

SUPPORT_TYPES = ("LDP", "CRC", "OPF", "HEV", "HUA", "HAM", "PDX", "TAP", "FAT", "OTROS")
_ALLOWED_SUPPORT_TYPES = "tipo_soporte IN " + str(SUPPORT_TYPES)


class _SupportBase(_Audit):
    """Metadatos de un PDF en el NAS. `ruta_relativa` es relativa a la raiz configurada."""

    support_type: Mapped[str] = mapped_column("tipo_soporte", String(10), nullable=False)
    sequence: Mapped[int] = mapped_column(
        "consecutivo", SmallInteger, nullable=False, server_default="1"
    )
    file_name: Mapped[str] = mapped_column("nombre_archivo", String(255), nullable=False)
    original_name: Mapped[str] = mapped_column("nombre_original", String(255), nullable=False)
    relative_path: Mapped[str] = mapped_column("ruta_relativa", Text, nullable=False)
    size_bytes: Mapped[int] = mapped_column("tamano_bytes", BigInteger, nullable=False)
    sha256: Mapped[str] = mapped_column("hash_sha256", String(64), nullable=False)
    sent_by_user_id: Mapped[UUID] = mapped_column("id_usuario_envia", PG_UUID(as_uuid=True))
    sent_at: Mapped[datetime] = mapped_column("fecha_envio", _TS, nullable=False)


class AdmissionSupportModel(_SupportBase, Base):
    __tablename__ = "soportes_admisiones"
    __table_args__ = (
        CheckConstraint(_ALLOWED_SUPPORT_TYPES, name="tipo_valido"),
        CheckConstraint("tamano_bytes > 0", name="tamano_positivo"),
        CheckConstraint("consecutivo >= 1", name="consecutivo_positivo"),
        UniqueConstraint("id_admision", "tipo_soporte", "consecutivo", name="registro_tipo"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_soporte")
    admission_id = mapped_column(
        "id_admision",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.admisiones.id_admision", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )


class TransactionSupportModel(_SupportBase, Base):
    __tablename__ = "soportes_transacciones"
    __table_args__ = (
        CheckConstraint(_ALLOWED_SUPPORT_TYPES, name="tipo_valido"),
        CheckConstraint("tamano_bytes > 0", name="tamano_positivo"),
        CheckConstraint("consecutivo >= 1", name="consecutivo_positivo"),
        UniqueConstraint("id_transaccion", "tipo_soporte", "consecutivo", name="registro_tipo"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_soporte")
    transaction_id = mapped_column(
        "id_transaccion",
        PG_UUID(as_uuid=True),
        ForeignKey(f"{SCHEMA}.transacciones.id_transaccion", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )


class SupportHistoryModel(Base):
    """Auditoria de envios, reemplazos y eliminaciones de soportes."""

    __tablename__ = "historial_envios_soportes"
    __table_args__ = (
        CheckConstraint("tipo_registro IN ('ADMISION','TRANSACCION')", name="tipo_registro"),
        CheckConstraint("accion IN ('ENVIO','REEMPLAZO','ELIMINACION')", name="accion"),
        Index("ix_historial_envios_soportes_registro", "tipo_registro", "id_registro", "fecha"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_historial")
    record_type: Mapped[str] = mapped_column("tipo_registro", String(15), nullable=False)
    record_id: Mapped[UUID] = mapped_column("id_registro", PG_UUID(as_uuid=True), nullable=False)
    action: Mapped[str] = mapped_column("accion", String(15), nullable=False)
    support_type: Mapped[str] = mapped_column("tipo_soporte", String(10), nullable=False)
    file_name: Mapped[str] = mapped_column("nombre_archivo", String(255), nullable=False)
    size_bytes: Mapped[int | None] = mapped_column("tamano_bytes", BigInteger)
    user_id: Mapped[UUID] = mapped_column("id_usuario", PG_UUID(as_uuid=True), nullable=False)
    at: Mapped[datetime] = mapped_column("fecha", _TS, nullable=False, server_default=func.now())


class StorageConfigModel(_Audit, Base):
    __tablename__ = "configuracion_almacenamiento"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_configuracion")
    code: Mapped[str] = mapped_column("clave", String(40), nullable=False, unique=True)
    name: Mapped[str] = mapped_column("nombre", String(120), nullable=False)
    root_path: Mapped[str] = mapped_column("ruta_raiz", Text, nullable=False)
    admissions_folder: Mapped[str] = mapped_column(
        "carpeta_admisiones", String(120), nullable=False, server_default="Admisiones"
    )
    admissions_pattern: Mapped[str] = mapped_column(
        "patron_admisiones",
        String(300),
        nullable=False,
        server_default="{EMPRESA}/Admisiones/{NUMERO_ADMISION}/",
    )
    transactions_folder: Mapped[str] = mapped_column(
        "carpeta_transacciones", String(120), nullable=False, server_default="Transacciones"
    )
    transactions_pattern: Mapped[str] = mapped_column(
        "patron_transacciones",
        String(300),
        nullable=False,
        server_default="{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}/",
    )
    updated_by_user_id: Mapped[UUID | None] = mapped_column(
        "id_usuario_actualiza", PG_UUID(as_uuid=True)
    )


class StorageConfigAuditModel(Base):
    __tablename__ = "configuracion_almacenamiento_auditoria"
    __table_args__ = ({"schema": SCHEMA},)
    id: Mapped[UUID] = _id("id_auditoria")
    code: Mapped[str] = mapped_column("clave", String(40), nullable=False)
    previous_path: Mapped[str | None] = mapped_column("ruta_anterior", Text)
    new_path: Mapped[str] = mapped_column("ruta_nueva", Text, nullable=False)
    user_id: Mapped[UUID] = mapped_column("id_usuario", PG_UUID(as_uuid=True), nullable=False)
    at: Mapped[datetime] = mapped_column("fecha", _TS, nullable=False, server_default=func.now())


class SyncCheckpointModel(Base):
    __tablename__ = "sincronizacion_checkpoint"
    __table_args__ = ({"schema": SCHEMA},)
    entity: Mapped[str] = mapped_column("entidad", String(30), primary_key=True)
    cycle_started_at: Mapped[datetime | None] = mapped_column("ciclo_iniciado_en", _TS)
    cursor: Mapped[date | None] = mapped_column("cursor_fecha", Date)
    covered_until: Mapped[date | None] = mapped_column("cubierta_hasta", Date)
    reconciled_at: Mapped[datetime | None] = mapped_column("ultima_reconciliacion_completa_en", _TS)
    successful_at: Mapped[datetime | None] = mapped_column("ultima_exitosa_en", _TS)
    run_id: Mapped[UUID | None] = mapped_column("ejecucion_id", PG_UUID(as_uuid=True))
    updated_at: Mapped[datetime] = mapped_column(
        "fecha_actualizacion", _TS, nullable=False, server_default=func.now()
    )
