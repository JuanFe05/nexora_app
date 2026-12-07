"""Modelo de persistencia del contexto de facturacion (esquema `billing`).

Reglas de propiedad:
- Columnas de ORIGEN (`id_origen`, datos de SQL Server, `hash_origen`): las escribe la
  sincronizacion con una lista explicita de columnas.
- Columnas de GESTION (`id_estado_gestion`, `fecha_entrega_soportes`, `id_usuario_envia`,
  devoluciones): son de NEXORA y la sincronizacion jamas las sobrescribe.
- `id_usuario_*` son UUID logicos hacia `iam.usuario`: sin FK fisica (otro contexto).
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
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
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from nexora.billing.domain.management_status import PENDING_STATUS_ID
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
    __table_args__ = (
        CheckConstraint(
            "codigo IN ('PENDIENTE','ENTREGADO','NO_FACTURABLE','DEVUELTO','ANULADO')",
            name="codigo_valido",
        ),
        {"schema": SCHEMA},
    )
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


class AdmissionModel(_SyncedHashed, Base):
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


class TransactionModel(_SyncedHashed, Base):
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


# -------------------------------------------------------------------------------- monitoreo


class SyncRunModel(Base):
    __tablename__ = "ejecuciones_sincronizacion"
    __table_args__ = (
        CheckConstraint("estado IN ('EN_CURSO','OK','PARCIAL','ERROR')", name="estado_valido"),
        CheckConstraint(
            "consulta IN ('catalogos','empresas_pacientes','admisiones','transacciones')",
            name="consulta_valida",
        ),
        Index("ix_ejecuciones_sincronizacion_consulta_iniciada", "consulta", "iniciada_en"),
        {"schema": SCHEMA},
    )
    id: Mapped[UUID] = _id("id_ejecucion")
    query: Mapped[str] = mapped_column("consulta", String(30), nullable=False)
    window_start: Mapped[date | None] = mapped_column("fecha_inicio_ventana", Date)
    window_end: Mapped[date | None] = mapped_column("fecha_fin_ventana", Date)
    status: Mapped[str] = mapped_column("estado", String(10), nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        "iniciada_en", _TS, nullable=False, server_default=func.now()
    )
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
