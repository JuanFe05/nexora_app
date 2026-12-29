import type { ZipEntry } from "./zip";
import { readableJson, splitDocumentByProvider } from "./reconciliation";
import { REGIMES } from "./regimes";
import type { OriginalDocument, ProcessedFile, Regime, ReconciliationDetail } from "./types";

const regimeName = (regime: Regime) => regime.charAt(0).toUpperCase() + regime.slice(1);
const fileSafe = (label: string) => label.trim().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "");

/** File name of an exported JSON: Notificacion_<Regimen>_<SEDE>.json. */
export const notificationFileName = (regime: Regime, label: string) => `Notificacion_${regimeName(regime)}_${fileSafe(label)}.json`;

/** One JSON per regime and codPrestador; the regime files are built from copies and never touch the imported originals. */
export function jsonDownloadEntries(
  files: Partial<Record<Regime, ProcessedFile>>,
  originals: Partial<Record<Regime, OriginalDocument>>,
  detalle: ReconciliationDetail[],
): ZipEntry[] {
  const encoder = new TextEncoder();
  return REGIMES.filter(({ id }) => files[id] && originals[id]).flatMap(({ id }) =>
    splitDocumentByProvider(originals[id]!, id, detalle).map(({ label, document }) => ({
      name: notificationFileName(id, label),
      data: encoder.encode(readableJson(document)),
    })));
}
