import { expect, it } from "vitest";
import { deriveSupportUploadState } from "./support-upload-state";
import type { FileImportItem } from "@/components/shared/file-import";
const slots = [{ id: "LDP", title: "LDP", required: true }, { id: "CRC", title: "CRC", required: true }];
const item = (status: FileImportItem["status"], persistedId?: string): FileImportItem => ({ id: "local", slotId: "LDP", file: {} as File, status, persistedId });
it.each(["selected", "uploading", "success", "failed"] as const)("never calls %s missing", status => {
  const state = deriveSupportUploadState(slots, [item(status)], []);
  expect(state.missingRequired.map(s => s.id)).toEqual(["CRC"]);
  expect(state.canDeliver).toBe(false);
});
it("requires a matching backend reference to consider success uploaded", () => {
  expect(deriveSupportUploadState(slots.slice(0, 1), [item("success", "s1")], []).canDeliver).toBe(false);
  const state = deriveSupportUploadState(slots.slice(0, 1), [item("success", "s1")], [{ id: "s1", tipo_soporte: "LDP" }]);
  expect(state.canDeliver).toBe(true);
  expect(state.slots[0].state).toBe("uploaded");
});
it("distinguishes stored, pending, failed and optional slots", () => {
  expect(deriveSupportUploadState(slots, [], [{ id: "s", tipo_soporte: "LDP" }]).slots.map(s => s.state)).toEqual(["stored", "pending"]);
  expect(deriveSupportUploadState(slots.slice(0, 1), [item("failed")], []).failedRequired).toHaveLength(1);
  expect(deriveSupportUploadState([{ id: "HEV", title: "HEV", required: false }], [], []).canDeliver).toBe(true);
});
