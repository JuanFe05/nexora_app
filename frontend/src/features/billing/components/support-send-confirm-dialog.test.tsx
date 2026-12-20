// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { FileImportItem } from "@/components/shared/file-import";
import { formatSize } from "../support-types";
import { SupportSendConfirmDialog } from "./support-send-confirm-dialog";

import { deriveSupportUploadState } from "../support-upload-state";

afterEach(cleanup);
const name = `${"documento-muy-largo".repeat(15)}.pdf`;
const item = (status: FileImportItem["status"] = "selected"): FileImportItem => ({ id: "1", slotId: "OTROS:2", file: new File(["%PDF-1.4"], name), status });
function mount(items = [item()], extra = {}) {
  const onConfirm = vi.fn();
  const onOpenChange = vi.fn();
  render(<SupportSendConfirmDialog open onOpenChange={onOpenChange} onConfirm={onConfirm} sending={false} items={items} gateError={null} {...extra} />);
  return { onConfirm, onOpenChange };
}
it("renders the real document list, validated state, wrapping and equal height actions", async () => {
  const { onConfirm } = mount([item(), { ...item(), id: "2", slotId: "CRC", file: new File(["pdf"], "crc.pdf") }]);
  expect(screen.getByText("Confirmar envío de soportes")).toBeVisible();
  expect(screen.getByText("Verifica los documentos que se enviarán al repositorio.")).toBeVisible();
  expect(screen.getByText("Documentos a enviar (2)")).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("OTROS")).toBeVisible();
  expect(screen.getByText("CRC")).toBeVisible();
  expect(screen.getByText(name)).toHaveClass("break-all");
  expect(within(screen.getAllByRole("listitem")[0]).getByText(formatSize(item().file.size))).toBeVisible();
  expect(screen.getAllByText("Listo para enviar")).toHaveLength(2);
  for (const label of ["Cancelar", "Enviar soportes"]) expect(screen.getByRole("button", { name: label })).toHaveClass("h-12");
  await userEvent.click(screen.getByRole("button", { name: "Enviar soportes" }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
});
it.each(["invalid", "uploading", "failed", "success"] as const)("never labels %s as ready", status => {
  mount([{ ...item(status), message: "Error del documento" }]);
  expect(screen.queryByText("Listo para enviar")).toBeNull();
  if (status === "invalid") {
    expect(screen.getByText("Error del documento")).toHaveClass("text-red-600");
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeDisabled();
  }
});
it("surfaces the existing gate result", () => {
  mount(undefined, { gateError: "Falta adjuntar CRC." });
  expect(screen.getByRole("alert")).toHaveTextContent("Falta adjuntar CRC.");
  expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeDisabled();
});
it("blocks submission and every close action while sending", async () => {
  const { onConfirm, onOpenChange } = mount(undefined, { sending: true });
  expect(screen.getByRole("button", { name: "Enviando…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Cerrar" }));
  await userEvent.keyboard("{Escape}");
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(onConfirm).not.toHaveBeenCalled();
});
it("cancels without sending", async () => {
  const { onConfirm, onOpenChange } = mount();
  await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onConfirm).not.toHaveBeenCalled();
});
 
it("announces required upload as information, never an error", () => {
  const ldp = { ...item("uploading"), slotId: "LDP" };
  const state = deriveSupportUploadState([{ id: "LDP", title: "LDP", required: true }], [ldp], []);
  mount([ldp], { sending: true, uploadState: state });
  const notice = screen.getByRole("status");
  expect(notice).toHaveTextContent("LDP se está cargando. Espera a que finalice.");
  expect(notice.className).not.toMatch(/red|error/);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Cargando…")).toBeVisible();
  expect(screen.getByRole("button", { name: "Enviando…" })).toBeDisabled();
});
