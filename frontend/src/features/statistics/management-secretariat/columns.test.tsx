import { expect, it } from "vitest";
import {
  managementSecretariatColumns,
  managementSecretariatExportColumns,
} from "./columns";
import type { ManagementSecretariatRow } from "./columns";

const expected = [
  ["sede", "Sede"],
  ["emprs", "Empresa"],
  ["nmro_dcto", "No. Transacción / No. Documento / No. Admisión"],
  ["factura", "Factura"],
  ["fcha_dcto", "Fecha Factura"],
  ["lna_prdcto", "Tipo Atención / Servicio"],
  ["admision", "No. Admisión"],
  ["cdgo_prcdmnto", "Código (Interno / CUPS)"],
  ["procedimiento", "Descripción Servicio / Procedimiento"],
  ["cdgo_tpo_dcmnto", "Tipo Id. Paciente"],
  ["cc_afldo", "Número Id. Paciente"],
  ["nombre_completo", "Nombre Paciente"],
  ["fcha_ingrso_pcnte", "F. Ingreso Paciente"],
  ["fcha_egreso", "F. Egreso Paciente"],
  ["prfsnl_salud_ordn", "Nombre Médico Ordena"],
  ["prfsnl_salud_rlza", "Nombre Médico Realiza"],
  ["cdgo_dgnstco", "Cod. Dx"],
  ["dscrpcn_dgnstco", "Descripción DX (CIE10)"],
  ["vlr_srvcs", "Valor Servicios"],
  ["vlr_smnstrs", "Valor Suministros"],
  ["cntdd", "Cantidad"],
  ["vlr_untro", "Valor Unitario"],
  ["cntdd1", "Cantidad * Vlr. Unitario"],
  ["total_cntdd1", "Vlr. Total Servicios / Suministros"],
  ["vlr_copago", "Vlr. Copago & Cuota Moderadora"],
  ["pago_tpo1", "Pago Particular"],
  ["pago_tpo2", "Descuento"],
  ["usrio_mdfca", "Asesor / Facturador"],
  ["nmro_atrzcn_eps", "Autorización"],
  ["mes_dcto", "Nombre Mes"],
] as const;

it("uses the requested Facturas Detalladas columns in canonical screen and export order", () => {
  expect(managementSecretariatColumns.map(({ id, label }) => [id, label])).toEqual(expected);
  expect(managementSecretariatExportColumns.map(({ id }) => id)).toEqual(expected.map(([id]) => id));
});

it("renders the intentionally blank Factura cell without a placeholder", () => {
  const factura = managementSecretariatColumns.find(({ id }) => id === "factura");
  expect(factura?.cell?.({ factura: null } as ManagementSecretariatRow)).toBeNull();
});
