import { cn } from "@/utils";

/** Cells and headers never wrap; the table grows with its content and scrolls horizontally. */
const base = "whitespace-nowrap";

const minWidths: Record<string, string> = {
  id_origen: "min-w-28",
  codigo: "min-w-28",
  nit_empresa: "min-w-36",
  nombre_empresa: "min-w-72",
  empresa: "min-w-72",
  tipo_empresa: "min-w-56",
  tipo_documento: "min-w-36",
  numero_documento: "min-w-40",
  primer_nombre: "min-w-40",
  segundo_nombre: "min-w-40",
  primer_apellido: "min-w-40",
  segundo_apellido: "min-w-40",
  paciente: "min-w-64",
  fecha_nacimiento: "min-w-44",
  sexo: "min-w-24",
  telefono: "min-w-36",
  descripcion: "min-w-64",
  nombre: "min-w-48",
  numero_admision: "min-w-44",
  numero_transaccion: "min-w-48",
  numero_factura: "min-w-44",
  fecha_admision: "min-w-56",
  fecha_transaccion: "min-w-56",
  fecha_sincronizacion: "min-w-56",
  fecha_entrega_soportes: "min-w-60",
  usuario_envio_soportes: "min-w-56",
  estado_origen: "min-w-44",
  estado_gestion: "min-w-44",
  valor_total: "min-w-36",
  valor_liquidado_paciente: "min-w-52",
  valor_cargo_entidad: "min-w-48",
};

export function catalogColumnClass(field: string, align?: string) {
  return cn(base, minWidths[field] ?? "min-w-40", align);
}
