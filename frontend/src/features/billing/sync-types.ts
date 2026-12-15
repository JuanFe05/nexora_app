export type SyncScope = "COMPLETA" | "ADMISIONES" | "TRANSACCIONES";
export type SyncStatus = "PENDING" | "RUNNING" | "SUCCESS" | "PARTIAL" | "FAILED";
export type SyncEntity = "tipos_empresas" | "tipos_documentos" | "sexos" | "estados_origen" | "empresas" | "pacientes" | "admisiones" | "transacciones";

export type SyncRequest = {
  alcance: SyncScope;
  fecha_inicial: string;
  fecha_final: string;
};

type SyncResults = {
  leidos: number;
  insertados: number;
  actualizados: number;
  sin_cambios: number;
  con_error: number;
  eliminados: number;
  mensaje_error: string | null;
  iniciada_en: string | null;
  finalizada_en: string | null;
};

export type SyncRun = SyncResults & {
  id: string;
  consulta: SyncScope;
  tipo_ejecucion: "MANUAL" | "AUTOMATICA";
  modo: string | null;
  estrategia_deteccion: string | null;
  estado: SyncStatus;
  fecha_inicio_ventana: string;
  fecha_fin_ventana: string;
  solicitada_en: string;
};

export type SyncEntityResult = SyncResults & {
  entidad: SyncEntity;
  orden: number;
  estado: SyncStatus | "SKIPPED";
};

export type SyncRunDetail = SyncRun & { detalle: SyncEntityResult[] };

export type SyncSchedule = {
  estado: "ACTIVA" | "INACTIVA";
  frecuencia: "DIARIA";
  hora_programada: string;
  zona_horaria: string;
  proxima_ejecucion: string | null;
  ultimo_latido: string | null;
  tipo_sincronizacion: "INICIAL" | "INCREMENTAL" | "RECONCILIACION";
  estrategia_deteccion: "RECONCILIACION_HASH" | "CHANGE_TRACKING";
  cambio_tracking_disponible: boolean | null;
  intervalo_reconciliacion_horas: number;
  ultima_ejecucion_exitosa: string | null;
  ultima_reconciliacion_completa: string | null;
  ultimo_resultado: { nuevos: number; modificados: number; sin_cambios: number; eliminados: number; errores: number } | null;
};
