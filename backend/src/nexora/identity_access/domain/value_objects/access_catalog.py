"""Catalogo de roles de sistema y permisos controlado por el backend (fuente unica).

La siembra de arranque lo materializa en `rol`, `permiso` y `rol_permiso`.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class SystemRole(StrEnum):
    ADMINISTRADOR = "ADMINISTRADOR"
    COOR_ESTADISTICA = "COOR_ESTADISTICA"
    AUX_ESTADISTICA = "AUX_ESTADISTICA"
    COOR_FACTURACION = "COOR_FACTURACION"
    AUX_FACTURACION = "AUX_FACTURACION"
    COOR_ASESORES = "COOR_ASESORES"
    AUX_ASESORES = "AUX_ASESORES"


@dataclass(frozen=True, slots=True)
class RoleSpec:
    code: str
    name: str
    description: str


@dataclass(frozen=True, slots=True)
class PermissionSpec:
    code: str
    name: str
    module: str
    description: str


SYSTEM_ROLES: tuple[RoleSpec, ...] = (
    RoleSpec(SystemRole.ADMINISTRADOR, "Administrador", "Gestion total de identidad y acceso"),
    RoleSpec(
        SystemRole.COOR_ESTADISTICA, "Coordinador de estadistica", "Coordinacion de estadistica"
    ),
    RoleSpec(
        SystemRole.AUX_ESTADISTICA, "Auxiliar de estadistica", "Apoyo operativo de estadistica"
    ),
    RoleSpec(
        SystemRole.COOR_FACTURACION, "Coordinador de facturacion", "Coordinacion de facturacion"
    ),
    RoleSpec(
        SystemRole.AUX_FACTURACION, "Auxiliar de facturacion", "Apoyo operativo de facturacion"
    ),
    RoleSpec(SystemRole.COOR_ASESORES, "Coordinador de asesores", "Coordinacion de asesores"),
    RoleSpec(SystemRole.AUX_ASESORES, "Auxiliar de asesores", "Apoyo operativo de asesores"),
)


def _identity(code: str, name: str) -> PermissionSpec:
    return PermissionSpec(f"identity.{code}", name, "identity", name)


def _statistics(code: str, name: str) -> PermissionSpec:
    return PermissionSpec(f"statistics.{code}", name, "statistics", name)


def _pym(code: str, name: str) -> PermissionSpec:
    return PermissionSpec(f"pym_services.{code}", name, "pym_services", name)


def _facturacion(code: str, name: str) -> PermissionSpec:
    return PermissionSpec(f"facturacion.{code}", name, "facturacion", name)


#: Catalogos de facturacion con permisos propios: (clave del permiso, nombre, editable).
#: La clave es el slug de la API con `_` en lugar de `-`: `facturacion.catalogos.<clave>.ver`.
BILLING_CATALOG_PERMISSIONS: tuple[tuple[str, str, bool], ...] = (
    ("admisiones", "Radicador Admisiones", False),
    ("transacciones", "Radicador Transacciones", False),
    ("empresas", "Empresas", False),
    ("pacientes", "Pacientes", False),
    ("tipos_empresas", "Tipos de empresas", False),
    ("tipos_documentos", "Tipos de documentos", False),
    ("sexos", "Sexos", False),
    ("estados_origen", "Estados de origen", False),
    ("estados_gestion", "Estados de gestion", True),
    ("estados_devoluciones", "Estados de devoluciones", True),
    ("motivos_devoluciones", "Motivos de devoluciones", True),
)


PERMISSION_CATALOG: tuple[PermissionSpec, ...] = (
    _identity("users.view", "Consultar usuarios"),
    _identity("users.create", "Crear usuarios"),
    _identity("users.update", "Editar usuarios"),
    _identity("users.deactivate", "Desactivar usuarios"),
    _identity("users.delete", "Eliminar usuarios"),
    _identity("users.reset_password", "Restablecer contrasenas"),
    _identity("users.assign_roles", "Asignar y revocar roles a usuarios"),
    _identity("users.assign_permissions", "Asignar y revocar permisos a usuarios"),
    _identity("roles.view", "Consultar roles"),
    _identity("roles.create", "Crear roles"),
    _identity("roles.update", "Editar roles"),
    _identity("roles.delete", "Eliminar roles"),
    _identity("roles.assign_permissions", "Asignar y revocar permisos a roles"),
    _identity("permissions.view", "Consultar permisos"),
    _identity("permissions.create", "Crear permisos"),
    _identity("permissions.update", "Editar permisos"),
    _identity("permissions.delete", "Eliminar permisos"),
    _statistics("reports.detailed_invoices.view", "Consultar informe Facturas Detalladas"),
    _statistics("reports.vital_signs.view", "Consultar informe Signos Vitales"),
    _statistics("reports.admissions.view", "Consultar informe Admisiones"),
    _statistics("reports.triage.view", "Consultar informe Triaje"),
    _statistics("resolutions.res_202_2021.view", "Consultar Resolución 202 de 2021"),
    _statistics("resolutions.res_373_2026.view", "Consultar Resolución 373 de 2026"),
    _statistics("resolutions.res_1552_2013.view", "Consultar Resolución 1552 de 2013"),
    _statistics("resolutions.res_256_2016.view", "Consultar Resolución 256 de 2016"),
    _statistics("resolutions.res_2175_2015.view", "Consultar Resolución 2175 de 2015"),
    _statistics("circulars.circular_06_2018.view", "Consultar Circular 06 de 2018"),
    _statistics("circulars.circular_21_2026.view", "Consultar Circular 21 de 2026"),
    _statistics("administrative.moderator_fees.view", "Consultar Cuotas Moderadoras"),
    _statistics("administrative.moderator_fees.manage", "Administrar Cuotas Moderadoras"),
    _statistics("administrative.general_consumption.view", "Consultar Consumo General"),
    _statistics("administrative.general_billing.view", "Consultar Facturación General"),
    _statistics("administrative.lab_consumption.view", "Consultar Consumo de Laboratorio"),
    _statistics("administrative.disability_management.view", "Consultar Gestión de Incapacidades"),
    _statistics("administrative.quality_surveys.view", "Consultar Encuestas de Calidad"),
    _statistics("administrative.management_secretariat.view", "Consultar Secretaría Gerencia"),
    _statistics("administrative.sivigila.view", "Consultar Notificación SIVIGILA"),
    _statistics("administrative.sivigila_json.view", "Consultar Notificación SIVIGILA JSON"),
    _pym("reports.bai_nutricion_cyd.view", "Consultar BAI Nutrición CYD"),
    _pym("reports.atencion_gestantes.view", "Consultar Atención Gestantes"),
    _facturacion("soportes.cargar", "Cargar soportes de facturacion"),
    _facturacion("soportes.ver", "Consultar soportes de facturacion"),
    _facturacion("soportes.eliminar", "Eliminar soportes de facturacion"),
    _facturacion("almacenamiento.ver", "Consultar la ruta de almacenamiento de soportes"),
    _facturacion("almacenamiento.gestionar", "Administrar la ruta de almacenamiento de soportes"),
    _facturacion("devoluciones.gestionar", "Gestionar devoluciones"),
    _facturacion("devoluciones.reasignar", "Reasignar devoluciones"),
    _facturacion("devoluciones.crear", "Crear y revisar devoluciones documentales"),
    _facturacion("devoluciones.corregir", "Corregir y reenviar devoluciones asignadas"),
    _facturacion("devoluciones.preauditar", "Consultar la bandeja y el detalle de preauditoria"),
    _facturacion("devoluciones.editar", "Editar motivos y observaciones durante la preauditoria"),
    _facturacion("devoluciones.aprobar", "Aprobar devoluciones en preauditoria"),
    _facturacion("devoluciones.cancelar", "Cancelar devoluciones en preauditoria"),
    _facturacion(
        "devoluciones.trazabilidad", "Consultar la trazabilidad e historial de devoluciones"
    ),
    _facturacion("sync.manual", "Ejecutar sincronizacion manual"),
    *(
        _facturacion(f"catalogos.{key}.ver", f"Consultar {label}")
        for key, label, _editable in BILLING_CATALOG_PERMISSIONS
    ),
    *(
        _facturacion(f"catalogos.{key}.gestionar", f"Administrar {label}")
        for key, label, editable in BILLING_CATALOG_PERMISSIONS
        if editable
    ),
    _facturacion("sincronizacion.ver", "Consultar la sincronizacion de datos de facturacion"),
    _facturacion("sincronizacion.ejecutar", "Solicitar sincronizaciones manuales de facturacion"),
)

#: Permisos que un rol trae por defecto (ademas de ADMINISTRADOR, que recibe todo el catalogo).
#: Las excepciones individuales (p. ej. `facturacion.devoluciones.gestionar` para UN auxiliar)
#: NO se modelan con roles nuevos: se otorgan en `permiso_usuario`.
ROLE_DEFAULT_PERMISSIONS: dict[str, tuple[str, ...]] = {
    SystemRole.COOR_FACTURACION: (
        "facturacion.sync.manual",
        "facturacion.devoluciones.preauditar",
        "facturacion.devoluciones.editar",
        "facturacion.devoluciones.aprobar",
        "facturacion.devoluciones.cancelar",
        "facturacion.devoluciones.trazabilidad",
    ),
    SystemRole.AUX_FACTURACION: (
        "facturacion.devoluciones.crear",
        "facturacion.devoluciones.trazabilidad",
    ),
    SystemRole.COOR_ASESORES: (
        "facturacion.devoluciones.corregir",
        "facturacion.devoluciones.trazabilidad",
    ),
    SystemRole.AUX_ASESORES: ("facturacion.devoluciones.corregir",),
}
