import type { RecordKind, SupportTypeCode } from "./support-types";

export type ReturnStatus = "PENDIENTE" | "EN_GESTION" | "REENVIADA" | "ACEPTADA" | "CERRADA";
export type ReturnView = "creadas" | "historial" | "mias" | "gestionadas";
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
  fecha_entrega_soportes: string | null;
  soportes: LookupSupport[];
  tipos_faltantes: SupportTypeCode[];
  bloqueo: string | null;
};

export type ReturnRow = {
  id: string;
  tipo_registro: "ADMISION" | "TRANSACCION";
  id_registro: string;
  ciclo: number;
  estado: ReturnStatus;
  motivo_general: string;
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
  id: string;
  tipo_soporte: SupportTypeCode;
  faltante: boolean;
  motivo: string | null;
  observacion: string;
  estado: DocumentStatus;
  versiones: ReturnVersion[];
};

export type ReturnEvent = { id: string; accion: string; detalle: string | null; fecha: string; usuario: string | null };

export type ReturnDetail = ReturnRow & {
  motivo: string | null;
  id_anterior: string | null;
  resultado_revision: string | null;
  documentos: ReturnDocument[];
  eventos: ReturnEvent[];
};

export type NewReturnDocument = { id_soporte?: string; tipo_soporte?: SupportTypeCode; id_motivo?: string; observacion: string };

export type ReturnFilters = {
  vista: ReturnView;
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
  id: string;
  tipo: string;
  titulo: string;
  mensaje: string;
  ruta: string | null;
  leida: boolean;
  fecha: string;
};
