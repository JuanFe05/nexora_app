export const BILLING_ALLOWED_ROLE = "ADMINISTRADOR";

export const billingCatalogs = [
  { slug: "admisiones", title: "Admisiones", searchable: true, dateRange: true, fields: ["id_origen", "numero_admision", "fecha_admision", "numero_factura", "empresa", "tipo_documento", "numero_documento", "paciente", "estado_origen", "estado_gestion", "valor_total"] },
  { slug: "transacciones", title: "Transacciones", searchable: true, dateRange: true, fields: ["id_origen", "numero_transaccion", "fecha_transaccion", "numero_factura", "empresa", "tipo_documento", "numero_documento", "paciente", "estado_origen", "estado_gestion", "valor_total", "valor_liquidado_paciente", "valor_cargo_entidad"] },
  { slug: "empresas", title: "Empresas", searchable: true, fields: ["id_origen", "nit_empresa", "nombre_empresa", "tipo_empresa"] },
  { slug: "pacientes", title: "Pacientes", searchable: true, fields: ["id_origen", "tipo_documento", "numero_documento", "primer_nombre", "segundo_nombre", "primer_apellido", "segundo_apellido", "fecha_nacimiento", "sexo", "telefono"] },
  { slug: "tipos-empresas", title: "Tipos de empresas", searchable: false, fields: ["id_origen", "descripcion"] },
  { slug: "tipos-documentos", title: "Tipos de documentos", searchable: false, fields: ["codigo", "id_origen", "descripcion"] },
  { slug: "sexos", title: "Sexos", searchable: false, fields: ["codigo", "id_origen", "descripcion"] },
  { slug: "estados-origen", title: "Estados de origen", searchable: false, fields: ["codigo", "id_origen", "nombre"] },
] as const;

export type BillingCatalog = (typeof billingCatalogs)[number];

/** Admisiones and Transacciones are always queried by a user-selected date range. */
export const hasDateRange = (catalog: BillingCatalog) => "dateRange" in catalog;

export function billingCatalogPath(slug: BillingCatalog["slug"]) {
  return `/facturacion/catalogos/${slug}`;
}

export const billingSync = {
  title: "Sincronización de Datos",
  path: "/facturacion/sincronizacion",
} as const;
