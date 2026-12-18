import type { RecordKind, SupportTypeCode } from "./support-types";

export type ReturnStatus = "PENDIENTE" | "EN_GESTION" | "REENVIADA" | "ACEPTADA" | "CERRADA";
export type ReturnReviewStatus = "PENDIENTE_REVISION" | "APROBADA" | "NO_PROCEDE" | "CANCELADA";
export const RETURN_REVIEW_LABELS: Record<ReturnReviewStatus, string> = { PENDIENTE_REVISION: "Pendiente de revisión", APROBADA: "Aprobada", NO_PROCEDE: "No procede", CANCELADA: "Cancelada" };
export type ReturnView = "por_revisar" | "creadas" | "historial" | "mias" | "gestionadas";
export type ReturnCounts = Partial<Record<ReturnView, number>>;
export type ReturnAdvisor = { id: string; nombre: string };
export type DocumentStatus = "PENDIENTE" | "CORREGIDO" | "ACEPTADO" | "RECHAZADO";

export const RETURN_STATUS_LABELS: Record<ReturnStatus, string> = {
  PENDIENTE: "Pendiente",
  EN_GESTION: "En gestión",
  REENVIADA: "Reenviada",
  ACEPTADA: "Aceptada",
  CERRADA: "Cerrada",
};

export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  PENDIENTE: "Pendiente de corrección",
  CORREGIDO: "Corregido",
  ACEPTADO: "Aceptado",
  RECHAZADO: "Rechazado",
};

export type ReturnReasonLink = { id: string; nombre: string; descripcion?: string | null };
export type ReturnSupport = Omit<LookupSupport, "consecutivo"> & { consecutivo?: number };

export type ReturnReason = { id: string; codigo: string; nombre: string };

export type LookupSupport = {
  id: string;
  tipo_soporte: SupportTypeCode;
  consecutivo: number;
  nombre_archivo: string;
  fecha_envio: string | null;
  usuario_envia: string | null;
  estado: string;
};

export type ReturnLookup = {
  id: string;
  tipo: RecordKind;
  numero: string;
  fecha: string | null;
  numero_factura: string | null;
  empresa: string;
  tipo_documento: string;
  numero_documento: string;
  paciente: string;
  usuario_envia: string | null;
  estado_origen?: string | null;
  fecha_entrega_soportes: string | null;
  soportes: LookupSupport[];
  tipos_faltantes: SupportTypeCode[];
  bloqueo: string | null;
};

export type ReturnRow = {
  estado_revision?: ReturnReviewStatus;
  id_creador?: string;
  cantidad_motivos?: number;
  fecha_decision?: string | null;
  observacion_decision?: string | null;
  id: string;
  tipo_registro: "ADMISION" | "TRANSACCION";
  id_registro: string;
  ciclo: number;
  estado: ReturnStatus;
  motivo_general: string;
  motivos?: ReturnReasonLink[];
  fecha_creacion: string;
  fecha_reenvio: string | null;
  numero: string;
  numero_factura: string | null;
  empresa: string;
  paciente: string;
  numero_documento: string;
  asignado_a: string | null;
  creada_por: string | null;
};

export type ReturnPage = { items: ReturnRow[]; total: number; limit: number; offset: number };

export type ReturnVersion = {
  id: string;
  version: number;
  origen: "ORIGINAL" | "CORRECCION";
  nombre_archivo: string;
  tamano_bytes: number;
  fecha: string;
};

export type ReturnDocument = {
  consecutivo?: number;
  id: string;
  tipo_soporte: SupportTypeCode;
  faltante: boolean;
  motivo?: string | null;
  observacion?: string;
  estado: DocumentStatus;
  versiones: ReturnVersion[];
};

export type ReturnEvent = { id: string; accion: string; detalle: string | null; fecha: string; usuario: string | null };

export type UpdateReturnInput = { motivos?: string[]; observacion?: string; id_asesor?: string };

export type ReturnDetail = ReturnRow & {
  puede_revisar?: boolean;
  bloqueada_para_creador?: boolean;
  almacenamiento_disponible?: boolean;
  soportes_originales?: (ReturnSupport & { id_version?: string; disponible: boolean; ubicacion_actual: string | null })[];
  documentos_devoluciones?: { nombre: string; tamano_bytes: number; ruta_relativa: string }[];
  estado_origen?: string | null;
  limite_bytes?: number;
  id_asignado?: string;
  puede_editar?: boolean;
  puede_reasignar?: boolean;
  observacion?: string;
  soportes?: ReturnSupport[];
  /** Supports that must be uploaded again in this cycle (mandatory ones plus those of the original delivery). */
  soportes_a_cargar?: { tipo_soporte: SupportTypeCode; consecutivo: number }[];
  tipos_faltantes?: SupportTypeCode[];
  motivo: string | null;
  id_anterior: string | null;
  resultado_revision: string | null;
  documentos: ReturnDocument[];
  eventos: ReturnEvent[];
};

export type NewReturnDocument = { id_soporte?: string; tipo_soporte?: SupportTypeCode; id_motivo?: string; observacion: string };

export type ReturnFilters = {
  vista: ReturnView;
  creada_por?: string;
  tipo?: RecordKind | "";
  numero?: string;
  estado?: string;
  asesor?: string;
  empresa?: string;
  desde?: string;
  hasta?: string;
  limit?: number;
  offset?: number;
};

export type AppNotification = {
  datos?: { tipo_registro: "ADMISION" | "TRANSACCION"; numero: string; paciente: string; empresa: string; creada_por: string | null; id_devolucion: string; ciclo: number } | null;
  id: string;
  tipo: string;
  titulo: string;
  mensaje: string;
  ruta: string | null;
  leida: boolean;
  fecha: string;
};
