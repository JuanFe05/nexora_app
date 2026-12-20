import type { FileImportItem } from "@/components/shared/file-import";

export type SupportUploadSlot = { id: string; title: string; required?: boolean; satisfied?: boolean };
export type SupportUploadStatus = "pending" | "selected" | "uploading" | "uploaded" | "failed" | "stored";
/** Local attachment and backend persistence are separate facts. Never infer absence from an active request. */
export function deriveSupportUploadState<T extends SupportUploadSlot>(configuration: readonly T[], items: readonly FileImportItem[], stored: readonly { id: string; tipo_soporte: string }[]) {
  const slots = configuration.map(slot => {
    const local = items.find(item => item.slotId === slot.id);
    const persisted = stored.filter(support => support.tipo_soporte === slot.id.split(":")[0]);
    let state: SupportUploadStatus;
    if (local) {
      state = local.status === "invalid" || local.status === "failed" ? "failed"
        : local.status === "success" ? (local.persistedId && persisted.some(support => support.id === local.persistedId) ? "uploaded" : "uploading")
        : local.status;
    } else state = slot.satisfied || persisted.length > 0 ? "stored" : "pending";
    return { ...slot, state };
  });
  const required = slots.filter(slot => slot.required);
  const missingRequired = required.filter(slot => slot.state === "pending");
  const uploadingRequired = required.filter(slot => slot.state === "uploading");
  const failedRequired = required.filter(slot => slot.state === "failed");
  return { slots, missingRequired, uploadingRequired, failedRequired,
    canConfirm: missingRequired.length === 0 && uploadingRequired.length === 0 && failedRequired.length === 0 && !items.some(item => item.status === "invalid"),
    canDeliver: required.every(slot => slot.state === "uploaded" || slot.state === "stored") && slots.every(slot => slot.state !== "failed" && slot.state !== "uploading" && slot.state !== "selected"),
  };
}
export const uploadFailureMessage = (type: string) => `No se pudo cargar ${type}. Vuelve a adjuntarlo.`;
