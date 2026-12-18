// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { FileImport, type FileImportProps } from "./file-import";
import { SelectedFileCard } from "./selected-file-card";
import { FileImportCard } from "./file-import-card";
import type { FileImportItem, FileImportSlot } from "./types";
import { useFileImport } from "./use-file-import";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const genericFailure = "No se pudo completar el procesamiento del archivo. Puedes intentar nuevamente o seleccionar otro documento.";
function SupportResult({ status = "failed", message, locked = false, onRetry = vi.fn(), onAdd = vi.fn(), onRemove = vi.fn() }: { status?: "failed" | "success"; message?: string; locked?: boolean; onRetry?: (item: FileImportItem) => void; onAdd?: (slotId: string, files: File[]) => void; onRemove?: (id: string) => void }) {
  return <FileImportCard slot={{ id: "HEV", title: "HEV", required: true, accept: [".pdf"] }} items={[item({ slotId: "HEV", file: file("documento-largo.pdf"), status, message })]} locked={locked} onRetry={onRetry} onAdd={onAdd} onRemove={onRemove} />;
}

it("shows one support error in the header, one fallback alert and a wrapping compact action row", async () => {
  const onRetry = vi.fn(), onAdd = vi.fn(), onRemove = vi.fn();
  const view = render(<SupportResult onRetry={onRetry} onAdd={onAdd} onRemove={onRemove} />);
  expect(screen.getAllByText("Error", { exact: true })).toHaveLength(1);
  expect(screen.getByText("Error").closest("header")).not.toBeNull();
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.getByRole("alert")).toHaveTextContent(genericFailure);
  const name = screen.getByText("documento-largo.pdf");
  expect(name).toHaveClass("truncate");
  expect(name).toHaveAttribute("title", "documento-largo.pdf");
  const buttons = ["Reintentar documento-largo.pdf", "Reemplazar archivo de HEV", "Quitar documento-largo.pdf"].map(name => screen.getByRole("button", { name }));
  for (const button of buttons) {
    expect(button.parentElement).toBe(buttons[0].parentElement);
    expect(button).toHaveClass("shrink-0", "whitespace-nowrap");
    expect(button.className).not.toMatch(/(?:^|\s)(?:\S*:)?(?:w-full|w-36|min-w-\S+)/);
  }
  expect(buttons[0].parentElement).toHaveClass("flex", "flex-wrap", "items-center", "gap-2", "min-w-0");
  await userEvent.setup().click(buttons[0]);
  expect(onRetry).toHaveBeenCalledTimes(1);
  const picker = vi.spyOn(HTMLInputElement.prototype, "click");
  await userEvent.setup().click(buttons[1]);
  expect(picker).toHaveBeenCalledTimes(1);
  await userEvent.setup().upload(screen.getByLabelText("Archivo de reemplazo para documento-largo.pdf"), file("nuevo.pdf"));
  expect(onAdd).toHaveBeenCalledWith("HEV", [expect.objectContaining({ name: "nuevo.pdf" })]);
  await userEvent.setup().click(buttons[2]);
  expect(onRemove).toHaveBeenCalledWith("x");
  view.rerender(<SupportResult locked />);
  for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
});

it.each(["Falló el almacenamiento.", "Falló la carga.", "El PDF está incompleto."])("keeps the specific support failure once: %s", message => {
  render(<SupportResult message={message} />);
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(screen.getByRole("alert")).toHaveTextContent(message);
  expect(screen.queryByText(genericFailure)).toBeNull();
});

it("shows one backend-confirmed support success without pending actions or redundant summaries", () => {
  render(<SupportResult status="success" message="Enviado y almacenado correctamente." />);
  expect(screen.getAllByText("Enviado", { exact: true })).toHaveLength(1);
  expect(screen.getByText("Enviado").closest("header")).not.toBeNull();
  expect(screen.getAllByText("Documento almacenado correctamente")).toHaveLength(1);
  expect(screen.queryByText(/Cargado correctamente|Enviado y almacenado correctamente/)).toBeNull();
  expect(screen.queryByRole("button", { name: /Reintentar|Reemplazar/ })).toBeNull();
  expect(screen.getByText("documento-largo.pdf")).toHaveClass("truncate");
  expect(screen.getByText("documento-largo.pdf")).toHaveAttribute("title", "documento-largo.pdf");
  expect(screen.getByRole("region", { name: "HEV" })).toHaveClass("border-green-200", "dark:border-green-500/30");
});

const slots: FileImportSlot[] = [
  { id: "ser", title: "CSV de Ser Laboral", accept: [".csv"], maxBytes: 1024 * 1024 },
  { id: "other", title: "Adicionales", accept: [".pdf", ".csv"], maxFiles: 2 },
];
const file = (name: string, size = 1536) => new File([new Uint8Array(size)], name, { lastModified: 1_700_000_000_000 });

function Harness({ onSubmit = vi.fn(), onRetry, onCancel, initial = [], ...rest }: Partial<FileImportProps> & { initial?: FileImportItem[] }) {
  const state = useFileImport({ slots });
  const items = [...state.items, ...initial];
  return <FileImport slots={slots} items={items} onAdd={(slotId, files) => void state.add(slotId, files)} onRemove={state.remove} onReplace={(id, replacement) => void state.replace(id, replacement)} onSubmit={onSubmit} onRetry={onRetry} onCancel={onCancel} {...rest} />;
}
const item = (patch: Partial<FileImportItem>): FileImportItem => ({ id: "x", slotId: "ser", file: file("a.csv"), status: "selected", ...patch });

it("renders header, independent cards with dashed drop zones and the disabled import action", () => {
  render(<Harness onCancel={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "Importar archivos" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Cerrar" })).toBeVisible();
  expect(screen.getByRole("region", { name: "CSV de Ser Laboral" })).toBeVisible();
  expect(screen.getByRole("region", { name: "Adicionales" })).toBeVisible();
  expect(screen.getAllByText("Sin archivo")).toHaveLength(2);
  expect(screen.getByRole("group", { name: "Zona de carga de CSV de Ser Laboral" }).className).toContain("border-dashed");
  expect(screen.getAllByRole("button", { name: /Seleccionar archivo/ })).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Cancelar" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Importar archivos" })).toBeDisabled();
  expect(screen.getByText("Formato aceptado: CSV · Máximo 1 MB")).toBeVisible();
});

it("replaces the drop zone with an info tile: name, extension, format, size and actions", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file("informe.csv"));
  const card = screen.getByRole("region", { name: "CSV de Ser Laboral" });
  expect(within(card).getByText("informe.csv")).toBeVisible();
  expect(within(card).getByText("csv")).toBeVisible();
  expect(within(card).getByText("Valores separados por comas")).toBeVisible();
  expect(within(card).getByText("1,5 KB")).toBeVisible();
  expect(within(card).getByText("Archivo seleccionado")).toBeVisible();
  expect(within(card).getAllByText("Archivo seleccionado")).toHaveLength(1);
  expect(card.querySelector("[data-file-kind=csv]")).not.toBeNull();
  expect(within(card).queryByRole("group", { name: /Zona de carga/ })).not.toBeInTheDocument();
  for (const name of ["Quitar informe.csv", "Reemplazar archivo de CSV de Ser Laboral"]) expect(within(card).getByRole("button", { name })).toBeEnabled();
  // Only replace and remove remain: no preview nor download.
  expect(within(card).queryByRole("button", { name: /Previsualizar|Descargar/ })).not.toBeInTheDocument();
  expect(within(card).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["Reemplazar archivo de CSV de Ser Laboral", "Quitar informe.csv"]);
  expect(screen.getByRole("button", { name: "Importar archivos" })).toBeEnabled();
  await user.click(within(card).getByRole("button", { name: "Quitar informe.csv" }));
  expect(within(card).getByText("Sin archivo")).toBeVisible();
  expect(screen.getByRole("button", { name: "Importar archivos" })).toBeDisabled();
});

it("accepts dropped files and replaces the previous file of a single slot", async () => {
  render(<Harness />);
  fireEvent.drop(screen.getByRole("group", { name: "Zona de carga de CSV de Ser Laboral" }), { dataTransfer: { files: [file("uno.csv")], types: ["Files"] } });
  expect(await screen.findByText("uno.csv")).toBeVisible();
  const input = screen.getByLabelText("Archivo de CSV de Ser Laboral");
  await userEvent.setup().upload(input, file("dos.csv"));
  expect(await screen.findByText("dos.csv")).toBeVisible();
  expect(screen.queryByText("uno.csv")).not.toBeInTheDocument();
});

it.each([
  ["bad.exe", 100, "El archivo «bad.exe» no es compatible. Selecciona un archivo CSV."],
  ["empty.csv", 0, "El archivo está vacío."],
  ["big.csv", 2 * 1024 * 1024, "El archivo supera el límite de 1 MB."],
])("flags %s with a specific validation error and blocks importing", async (name, size, message) => {
  const user = userEvent.setup({ applyAccept: false });
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file(name, size));
  expect(await screen.findByText(message, { exact: false })).toBeVisible();
  expect(screen.getByText("Error de validación")).toBeVisible();
  expect(screen.getByRole("button", { name: "Importar archivos" })).toBeDisabled();
  expect(screen.getByText("Corrija o quite los archivos con error para poder importar.")).toBeVisible();
});

it("supports several files up to the configured maximum and rejects duplicates", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const input = screen.getByLabelText("Archivo de Adicionales");
  await user.upload(input, [file("a.pdf"), file("b.pdf")]);
  expect(screen.getByText("a.pdf")).toBeVisible();
  expect(screen.getByText("b.pdf")).toBeVisible();
  expect(screen.queryByRole("group", { name: "Zona de carga de Adicionales" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Quitar b.pdf" }));
  await user.upload(screen.getByLabelText("Archivo de Adicionales"), file("a.pdf"));
  expect(await screen.findByText("Este archivo ya está seleccionado.")).toBeVisible();
});

it("rejects the files beyond the maximum", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de Adicionales"), [file("a.pdf"), file("b.pdf"), file("c.pdf")]);
  expect(await screen.findByText("Se permite un máximo de 2 archivos.")).toBeVisible();
  expect(screen.getByText("c.pdf")).toBeVisible();
});

it("runs the content validator and shows its message", async () => {
  function Content() {
    const state = useFileImport({ slots, validateContent: (target) => (target.name === "x.csv" ? "El contenido no es válido." : null) });
    return <FileImport slots={slots} items={state.items} onAdd={(slotId, files) => void state.add(slotId, files)} onRemove={state.remove} onSubmit={vi.fn()} />;
  }
  render(<Content />);
  await userEvent.setup().upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file("x.csv"));
  expect(await screen.findByText("El contenido no es válido.")).toBeVisible();
});

it("shows differentiated uploading, success and failed states with individual results and retry", async () => {
  const user = userEvent.setup();
  const onRetry = vi.fn();
  const onSubmit = vi.fn();
  const files = [
    item({ id: "u", slotId: "ser", file: file("sube.csv"), status: "uploading", progress: 40 }),
    item({ id: "s", slotId: "other", file: file("ok.pdf"), status: "success", message: "12 registros importados.", detail: ["Fila 3 omitida"] }),
    item({ id: "f", slotId: "other", file: file("falla.pdf"), status: "failed", message: "El PDF está incompleto." }),
  ];
  render(<Harness initial={files} onRetry={onRetry} onSubmit={onSubmit} />);
  expect(screen.getByRole("progressbar", { name: "Progreso de sube.csv" })).toHaveAttribute("aria-valuenow", "40");
  expect(screen.getByText("12 registros importados.")).toBeVisible();
  expect(screen.getByText("Fila 3 omitida")).toBeVisible();
  expect(screen.getByText(/Error de procesamiento:/)).toBeVisible();
  expect(screen.getByText("El PDF está incompleto.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Quitar ok.pdf" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Reintentar ok.pdf" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Quitar sube.csv" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Reintentar falla.pdf" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
  expect(onRetry).toHaveBeenCalledWith(expect.objectContaining({ id: "f" }));
  expect(screen.getByText("1 listo para importar · 1 cargado")).toBeVisible();
});

it("locks every action while processing and shows the pending label", () => {
  render(<Harness pending initial={[item({})]} onCancel={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Importando…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cerrar" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Quitar a.csv" })).toBeDisabled();
});

it("submits only when valid files exist and never offers already imported files again", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  render(<Harness onSubmit={onSubmit} onCancel={onCancel} initial={[item({ status: "success" })]} />);
  expect(screen.getByRole("button", { name: "Importar archivos" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(onCancel).toHaveBeenCalled();
  cleanup();
  render(<Harness onSubmit={onSubmit} initial={[item({})]} />);
  await user.click(screen.getByRole("button", { name: "Importar archivos" }));
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it("shows the module context and uses custom labels", () => {
  render(<Harness title="Carga de soportes" description="Solo PDF." context={[{ label: "Admisión", value: "79307" }]} submitLabel="Enviar soportes" cancelLabel="Limpiar selección" onCancel={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "Carga de soportes" })).toBeVisible();
  expect(within(screen.getByLabelText("Contexto de la carga")).getByText("79307")).toBeVisible();
  expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Limpiar selección" })).toBeVisible();
});

it("highlights name, extension and size and picks an icon by format", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de Adicionales"), [file("reporte.pdf", 2048), file("datos.csv", 3 * 1024 * 1024)]);
  const card = screen.getByRole("region", { name: "Adicionales" });
  const pdf = within(card).getByText("reporte.pdf").closest("li") as HTMLElement;
  const csv = within(card).getByText("datos.csv").closest("li") as HTMLElement;
  expect(pdf.querySelector("[data-file-kind=pdf]")).not.toBeNull();
  expect(csv.querySelector("[data-file-kind=csv]")).not.toBeNull();
  expect(within(pdf).getByText("reporte.pdf").className).toContain("font-semibold");
  expect(within(pdf).getByText("pdf")).toBeVisible();
  expect(within(pdf).getByText("2 KB").className).toContain("font-medium");
  expect(within(csv).getByText("3 MB")).toBeVisible();
  expect(within(pdf).getByText("Archivo seleccionado")).toBeVisible();
  expect(within(csv).getByText("Archivo seleccionado")).toBeVisible();
  expect(within(pdf).getByRole("button", { name: "Reemplazar reporte.pdf" })).toBeEnabled();
  expect(within(csv).getByRole("button", { name: "Reemplazar datos.csv" })).toBeEnabled();
});

it("uses a neutral surface in every state and a soft green indicator for the selected file", async () => {
  const user = userEvent.setup();
  render(<Harness initial={[item({ id: "ok", slotId: "other", file: file("ok.pdf"), status: "success" }), item({ id: "bad", slotId: "other", file: file("bad.pdf"), status: "failed", message: "Falló." })]} />);
  await user.upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file("informe.csv"));
  const tiles = ["informe.csv", "ok.pdf", "bad.pdf"].map((name) => screen.getByText(name).closest("li") as HTMLLIElement);
  for (const tile of tiles) {
    expect(tile.className).toContain("bg-white");
    expect(tile.className).not.toMatch(/success|green|bg-gray-50|gradient/);
    expect(tile.className).toContain("shadow-theme-xs"); // the only, discreet TailAdmin shadow
  }
  expect(tiles[2].className).toContain("border-red-300");
  const selected = within(tiles[0]).getByText("Archivo seleccionado");
  expect(selected).toHaveAttribute("data-variant", "success");
  expect(selected.className).toMatch(/bg-green-50.*text-green-700/);
});

it("shows Reemplazar as a secondary swap button and Quitar as the danger button with a trash icon", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file("informe.csv"));
  const replace = screen.getByRole("button", { name: "Reemplazar archivo de CSV de Ser Laboral" });
  const remove = screen.getByRole("button", { name: "Quitar informe.csv" });
  expect(replace.querySelector("svg.lucide-arrow-left-right")).not.toBeNull();
  expect(replace.className).toContain("border-gray-300");
  expect(remove.querySelector("svg.lucide-trash-2")).not.toBeNull();
  expect(remove.className).toContain("bg-red-500"); // TailAdmin danger button
  expect(replace.parentElement).toBe(remove.parentElement);
});

it("falls back to a generic icon for unknown formats", async () => {
  render(<Harness initial={[item({ slotId: "other", file: file("raro.bin") })]} />);
  expect(screen.getByText("raro.bin").closest("li")?.querySelector("[data-file-kind=file]")).not.toBeNull();
});

it("centers the card content in order: icon, name and metadata, indicator, then the actions", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file("informe-con-un-nombre-muy-largo-sin-espacios-que-podria-desbordar.csv"));
  const tile = screen.getByText(/informe-con-un-nombre/).closest("li") as HTMLElement;
  expect(tile.className).toMatch(/items-center/);
  expect(tile.className).toContain("text-center");
  expect(screen.getByText(/informe-con-un-nombre/).className).toContain("break-all");
  const order = [tile.querySelector("[data-file-kind]"), screen.getByText(/informe-con-un-nombre/), within(tile).getByText("Archivo seleccionado"), within(tile).getByRole("button", { name: /Reemplazar/ })];
  for (let index = 1; index < order.length; index += 1) expect(order[index - 1]!.compareDocumentPosition(order[index]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("gives Reemplazar and Quitar identical dimensions and transitions, differing only in colour", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file("informe.csv"));
  const replace = screen.getByRole("button", { name: /Reemplazar/ });
  const remove = screen.getByRole("button", { name: "Quitar informe.csv" });
  for (const token of ["h-9", "w-full", "sm:w-36", "rounded-lg", "text-sm", "font-medium", "transition-all"]) {
    expect(replace.className).toContain(token);
    expect(remove.className).toContain(token);
  }
  for (const button of [replace, remove]) expect(button.className).not.toMatch(/duration-|animate-|ease-/);
  const icons = [replace, remove].map((button) => button.querySelector("svg") as SVGElement);
  expect(icons[0].getAttribute("width")).toBe(icons[1].getAttribute("width"));
  expect(icons[0].getAttribute("height")).toBe(icons[1].getAttribute("height"));
  for (const icon of icons) expect(icon.getAttribute("class")).not.toMatch(/size-/); // both inherit the Button icon size
  expect(remove.className.split(/\s+/)).toEqual(expect.arrayContaining(["bg-red-500", "text-white", "hover:bg-red-600"]));
  const own = replace.className.split(/\s+/).filter((token) => !token.includes("aria-invalid")); // the Button base styles invalid fields red
  expect(own.filter((token) => token.includes("red") || token === "text-white")).toEqual([]); // Reemplazar stays secondary (no red, no white-on-solid text)
  expect(replace.className).toContain("border-gray-300");
});

it("keeps the allowed-formats description in the header once a file is selected", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file("informe.csv"));
  expect(within(screen.getByRole("region", { name: "CSV de Ser Laboral" })).getByText("Formato aceptado: CSV · Máximo 1 MB")).toBeVisible();
});

it("replaces the file of a single slot updating name, extension and size, and keeps validating", async () => {
  const user = userEvent.setup({ applyAccept: false });
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de CSV de Ser Laboral"), file("uno.csv", 1536));
  await user.upload(screen.getByLabelText("Archivo de reemplazo para uno.csv"), file("dos.csv", 3072));
  const card = screen.getByRole("region", { name: "CSV de Ser Laboral" });
  expect(within(card).getByText("dos.csv")).toBeVisible();
  expect(within(card).getByText("3 KB")).toBeVisible();
  expect(within(card).queryByText("uno.csv")).not.toBeInTheDocument();
  expect(within(card).getByText("Archivo seleccionado")).toBeVisible();
  // An invalid replacement never stays marked as correctly selected.
  await user.upload(screen.getByLabelText("Archivo de reemplazo para dos.csv"), file("malo.exe"));
  expect(await within(card).findByText("Error de validación")).toBeVisible();
  expect(within(card).queryByText("Archivo seleccionado")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Importar archivos" })).toBeDisabled();
  // Removing restores the drop zone.
  await user.click(within(card).getByRole("button", { name: "Quitar malo.exe" }));
  expect(within(card).getByRole("group", { name: "Zona de carga de CSV de Ser Laboral" })).toBeVisible();
});

it("replaces one file of a multi-file slot in place and rejects duplicates", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.upload(screen.getByLabelText("Archivo de Adicionales"), [file("a.pdf", 1024), file("b.pdf", 2048)]);
  await user.upload(screen.getByLabelText("Archivo de reemplazo para a.pdf"), file("c.pdf", 4096));
  const card = screen.getByRole("region", { name: "Adicionales" });
  expect(within(card).queryByText("a.pdf")).not.toBeInTheDocument();
  expect(within(card).getByText("c.pdf")).toBeVisible();
  expect(within(card).getByText("b.pdf")).toBeVisible();
  expect(within(card).getAllByText("Archivo seleccionado")).toHaveLength(2);
  await user.upload(screen.getByLabelText("Archivo de reemplazo para c.pdf"), file("b.pdf", 2048));
  expect(await within(card).findByText(/Este archivo ya está seleccionado/)).toBeVisible();
});

it("SelectedFileCard is module-agnostic: it renders from plain props and reports its actions", async () => {
  const user = userEvent.setup();
  const onRemove = vi.fn();
  const onReplace = vi.fn();
  render(<ul><SelectedFileCard name="Balance.xlsx" extension="xlsx" size={5 * 1024 * 1024} description="Hoja de cálculo Excel" status="selected" accept={[".xlsx"]} onRemove={onRemove} onReplace={onReplace} /></ul>);
  expect(screen.getByText("Balance.xlsx")).toBeVisible();
  expect(screen.getByText("xlsx")).toBeVisible();
  expect(screen.getByText("5 MB")).toBeVisible();
  expect(screen.getByText("Hoja de cálculo Excel")).toBeVisible();
  expect(screen.getByText("Archivo seleccionado")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Quitar Balance.xlsx" }));
  expect(onRemove).toHaveBeenCalledTimes(1);
  const replacement = file("Nuevo.xlsx");
  await user.upload(screen.getByLabelText("Archivo de reemplazo para Balance.xlsx"), replacement);
  expect(onReplace).toHaveBeenCalledWith(replacement);
});

it.each([
  ["Balance.xlsx", "excel", "lucide-file-spreadsheet", "text-green-600"],
  ["Balance.xls", "excel", "lucide-file-spreadsheet", "text-green-600"],
  ["datos.csv", "csv", "lucide-file-chart-column", "text-blue-600"],
  ["informe.pdf", "pdf", "lucide-file-text", "text-red-600"],
  ["foto.png", "image", "lucide-file-image", "text-amber-600"],
  ["misterio.bin", "file", "lucide-file", "text-gray-500"],
])("identifies %s with a Lucide %s icon in the same compact container", (name, kind, iconClass, accent) => {
  render(<ul><SelectedFileCard name={name} extension={name.split(".").pop()!} size={1024} status="selected" onRemove={vi.fn()} /></ul>);
  const box = document.querySelector("[data-file-kind]") as HTMLElement;
  expect(box.getAttribute("data-file-kind")).toBe(kind);
  expect(box.querySelector("svg")?.getAttribute("class")).toContain(iconClass);
  expect(box.className).toContain(accent);
  // identical dimensions and shape for every format
  for (const token of ["size-11", "rounded-lg", "ring-1", "justify-center", "items-center"]) expect(box.className).toContain(token);
  expect(box.querySelector("svg")?.getAttribute("class")).toContain("size-5");
});

it("keeps default rendering unchanged with optional stored-file features absent", () => {
  const view = render(<Harness />);
  const before = view.container.innerHTML;
  view.rerender(<Harness existing={undefined} correctionLabels={false} />);
  expect(view.container.innerHTML).toBe(before);
  expect(screen.queryByText("Archivo recibido")).toBeNull();
});

it("renders stored files through the shared tile with metadata and replacement-only controls", async () => {
  const view = render(<Harness existing={{ ser: { name: "stored.csv", detail: "Fecha: ayer\nUsuario: Ana" } }} correctionLabels />);
  const tile = screen.getByText("stored.csv").closest("li");
  expect(tile).not.toBeNull();
  expect(within(tile!).getByText("Archivo recibido")).toBeVisible();
  expect(within(tile!).getByText(/Usuario: Ana/)).toBeVisible();
  expect(within(tile!).queryByRole("button", { name: /Quitar/ })).toBeNull();
  expect(within(tile!).getByRole("button", { name: /Reemplazar/ })).toBeEnabled();
  await userEvent.setup().upload(screen.getByLabelText("Archivo de reemplazo para stored.csv"), file("replacement.csv"));
  expect(screen.getByText("Listo para enviar")).toBeVisible();
  expect(screen.queryByText("Archivo seleccionado")).toBeNull();
  view.rerender(<Harness correctionLabels initial={[item({ status: "success" })]} />);
  expect(screen.getByText("Reemplazado", { selector: "[data-slot=badge]" })).toBeVisible();
  expect(screen.queryByText("Cargado correctamente")).toBeNull();
});

it("keeps SelectedFileCard defaults byte-identical with optional props absent", () => {
  const props = { name: "default.csv", extension: "csv", size: 10, status: "selected" as const, onRemove: vi.fn() };
  const view = render(<ul><SelectedFileCard {...props} /></ul>);
  const before = view.container.innerHTML;
  view.rerender(<ul><SelectedFileCard {...props} storedMetadata={undefined} statusLabel={undefined} replacementOnly={false} /></ul>);
  expect(view.container.innerHTML).toBe(before);
});
