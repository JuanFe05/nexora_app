// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HelmetProvider } from "react-helmet-async";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { ApiError } from "@/lib/http/api-error";
import { httpClient } from "@/lib/http/http-client";
import { PERMISSIONS } from "@/features/auth/permissions";
import BillingPage from "./billing-page";
import type { SyncRun } from "../sync-types";

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn() }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission }) }));
vi.mock(import("@/lib/http/http-client"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, httpClient: { ...actual.httpClient, get: vi.fn(), post: vi.fn() } };
});
const get = vi.mocked(httpClient.get);
const post = vi.mocked(httpClient.post);
const schedulePath = "/billing/sync/schedule";
const runsPath = "/billing/sync/runs";
const historyPath = `${runsPath}?limit=10&offset=0`;
const schedule = { estado: "ACTIVA", frecuencia: "DIARIA", hora_programada: "06:00", zona_horaria: "America/Bogota", proxima_ejecucion: "2026-06-03T11:00:00Z", ultimo_latido: null, tipo_sincronizacion: "RECONCILIACION", estrategia_deteccion: "RECONCILIACION_HASH", cambio_tracking_disponible: null, intervalo_reconciliacion_horas: 24, ultima_ejecucion_exitosa: "2026-06-02T11:00:00Z", ultima_reconciliacion_completa: null, ultimo_resultado: { nuevos: 3, modificados: 4, sin_cambios: 5, eliminados: 6, errores: 7 } };
const counts = { leidos: 2, insertados: 0, actualizados: 1, sin_cambios: 0, con_error: 1, eliminados: 8 };
const run: SyncRun = {
  id: "11111111-1111-4111-8111-111111111111", consulta: "COMPLETA", tipo_ejecucion: "MANUAL", estado: "PENDING",
  fecha_inicio_ventana: "2026-06-01", fecha_fin_ventana: "2026-06-02",
  solicitada_en: "2026-06-03T11:00:00Z", iniciada_en: null, finalizada_en: null,
  ...counts, modo: "MANUAL", estrategia_deteccion: "RECONCILIACION_HASH", mensaje_error: "Error de la ejecución",
};
const detail = { entidad: "pacientes", orden: 6, estado: "FAILED", ...counts, mensaje_error: "Error por entidad", iniciada_en: null, finalizada_en: null };
let items: typeof run[];
let total: number;
let scheduleStatus: string;
let runDetail: typeof run & { detalle: typeof detail[] };
let detailError: Error | undefined;

beforeEach(() => {
  hasPermission.mockImplementation(code => code === PERMISSIONS.facturacionSincronizacionEjecutar);
  items = [];
  total = 0;
  scheduleStatus = "ACTIVA";
  runDetail = { ...run, detalle: [detail] };
  detailError = undefined;
  get.mockReset().mockImplementation(async path => {
    if (path === schedulePath) return { ...schedule, estado: scheduleStatus };
    if (path === `${runsPath}/11111111-1111-4111-8111-111111111111`) {
      if (detailError) throw detailError;
      return runDetail;
    }
    const offset = Number(new URLSearchParams(path.split("?")[1]).get("offset"));
    return { items, total: total || items.length, limit: 10, offset };
  });
  post.mockReset().mockResolvedValue(run);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function mount() {
  await act(async () => { render(<HelmetProvider><ToastProvider><BillingPage /></ToastProvider></HelmetProvider>); });
}

function openForm() {
  fireEvent.click(screen.getByRole("button", { name: "Sincronización manual" }));
}

function setDate(label: RegExp, date: string) {
  const input = screen.getByLabelText(label) as HTMLInputElement & {
    _flatpickr: { setDate: (value: string, trigger: boolean, format: string) => void };
  };
  act(() => input._flatpickr.setDate(date, true, "Y-m-d"));
}

function reviewDates() {
  setDate(/Fecha inicial/, "2026-06-01");
  setDate(/Fecha final/, "2026-06-02");
  fireEvent.click(screen.getByRole("button", { name: "Revisar solicitud" }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

const confirm = () => screen.getByRole("button", { name: "Confirmar sincronización" });
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(5000); });
const callCount = (path: string) => get.mock.calls.filter(([url]) => url === path).length;

it("muestra la acción solo con el permiso de ejecución", async () => {
  await mount();
  expect(screen.getByRole("button", { name: "Sincronización manual" })).toBeVisible();
  expect(screen.queryByText(/no está habilitada/)).not.toBeInTheDocument();
  cleanup();
  hasPermission.mockReturnValue(false);
  await mount();
  expect(screen.queryByRole("button", { name: "Sincronización manual" })).not.toBeInTheDocument();
  expect(screen.getByText(/no está habilitada/)).toBeVisible();
  expect(post).not.toHaveBeenCalled();
});

it("asocia los errores en español a las fechas y bloquea la revisión de un período inválido", async () => {
  await mount();
  openForm();
  fireEvent.click(screen.getByRole("button", { name: "Revisar solicitud" }));
  expect(screen.getByLabelText(/Fecha inicial/)).toHaveAccessibleDescription("La fecha inicial es obligatoria.");
  expect(screen.getByLabelText(/Fecha final/)).toHaveAccessibleDescription("La fecha final es obligatoria.");
  expect(screen.getByLabelText(/Fecha inicial/)).toHaveFocus();
  setDate(/Fecha inicial/, "2026-06-02");
  setDate(/Fecha final/, "2026-06-01");
  fireEvent.click(screen.getByRole("button", { name: "Revisar solicitud" }));
  expect(screen.getByLabelText(/Fecha final/)).toHaveAccessibleDescription("La fecha final no puede ser anterior a la fecha inicial.");
  expect(screen.queryByRole("button", { name: "Confirmar sincronización" })).not.toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
  setDate(/Fecha final/, "2026-06-02");
  fireEvent.click(screen.getByRole("button", { name: "Revisar solicitud" }));
  expect(confirm()).toBeEnabled();
});

it("permite elegir el día en el calendario, editar el período revisado y devolver el foco al cerrar", async () => {
  await mount();
  openForm();
  setDate(/Fecha inicial/, "2026-06-01");
  setDate(/Fecha final/, "2026-06-01");
  fireEvent.click(screen.getByLabelText(/Fecha final/));
  await waitFor(() => expect(screen.getAllByRole("gridcell", { name: "3" }).find(cell => cell.dataset.iso === "2026-06-03")).toBeVisible());
  const day = screen.getAllByRole("gridcell", { name: "3" }).find(cell => cell.dataset.iso === "2026-06-03");
  fireEvent.click(day!);
  expect(screen.getByLabelText(/Fecha final/)).toHaveValue("03/06/2026");
  fireEvent.click(screen.getByRole("button", { name: "Revisar solicitud" }));
  expect(screen.getByText("01/06/2026 — 03/06/2026")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Editar parámetros" }));
  expect(screen.getByLabelText(/Fecha inicial/)).toHaveFocus();
  expect(screen.getByLabelText(/Fecha final/)).toHaveValue("03/06/2026");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cancelar" })); });
  expect(screen.getByRole("button", { name: "Sincronización manual" })).toHaveFocus();
  expect(post).not.toHaveBeenCalled();
});

const catalogs = ["tipos_empresas", "tipos_documentos", "sexos", "estados_origen", "empresas", "pacientes"];

describe("confirmación manual", () => {
  it.each([
    ["completa", "COMPLETA", [...catalogs, "admisiones", "transacciones"]],
    ["de admisiones", "ADMISIONES", [...catalogs, "admisiones"]],
    ["de transacciones", "TRANSACCIONES", [...catalogs, "transacciones"]],
  ] as const)("revisa la sincronización %s antes de enviar los parámetros exactos", async (scope, code, entities) => {
    await mount();
    openForm();
    fireEvent.click(screen.getByRole("radio", { name: `Sincronización ${scope}` }));
    reviewDates();
    const dialog = screen.getByRole("dialog", { name: "Confirmar sincronización" });
    expect(within(dialog).getByText(`Sincronización ${scope}`)).toBeVisible();
    expect(within(dialog).getByText("01/06/2026 — 02/06/2026")).toBeVisible();
    expect(within(dialog).getByText(/estados de gestión no se sincronizan/i)).toBeVisible();
    expect(within(dialog).getAllByRole("listitem").map(item => item.textContent)).toEqual(entities);
    expect(post).not.toHaveBeenCalled();
    const historyReads = callCount(historyPath);
    await act(async () => { fireEvent.click(confirm()); });
    expect(post).toHaveBeenCalledExactlyOnceWith(runsPath, { body: { alcance: code, fecha_inicial: "2026-06-01", fecha_final: "2026-06-02" } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("La solicitud de sincronización fue registrada.")).toBeVisible();
    expect(callCount(historyPath)).toBe(historyReads + 1);
  });

  it.each([
    [409, "Conflicto", "Ya hay una sincronización en curso o pendiente"],
    [422, "El período no es válido.", "El período no es válido."],
    [500, "No se pudo completar la solicitud.", "No se pudo completar la solicitud."],
  ])("mantiene abierto el diálogo y comunica el error %i", async (status, message, expected) => {
    post.mockRejectedValueOnce(new ApiError(status, message, null));
    await mount();
    openForm();
    reviewDates();
    await act(async () => { fireEvent.click(confirm()); });
    expect(screen.getByRole("alert")).toHaveTextContent(expected);
    expect(confirm()).toBeEnabled();
    expect(callCount(historyPath)).toBe(1);
  });

  it("solo envía una vez mientras la solicitud está pendiente", async () => {
    const request = deferred<typeof run>();
    post.mockReturnValueOnce(request.promise);
    await mount();
    openForm();
    reviewDates();
    const button = confirm();
    act(() => { fireEvent.click(button); fireEvent.click(button); });
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Enviando…" })).toBeDisabled();
    await act(async () => request.resolve(run));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("muestra los valores de la programación y cambia a inactiva al actualizar", async () => {
  await mount();
  for (const value of ["Activa", "Diaria", "America/Bogota", "03/06/2026 06:00:00 a. m.", "06:00 a. m."]) {
    expect(screen.getByText(value)).toBeVisible();
  }
  const card = within(screen.getByRole("region", { name: "Programación automática" }));
  expect(card.getByText("Reconciliación")).toBeVisible();
  expect(card.getByText("Reconciliación por hash")).toBeVisible();
  expect(card.getByText("02/06/2026 06:00:00 a. m.")).toBeVisible();
  const result = within(screen.getByRole("region", { name: "Último resultado exitoso" }));
  for (const [label, value] of [["Nuevos", "3"], ["Modificados", "4"], ["Sin cambios", "5"], ["Eliminados", "6"], ["Errores", "7"]]) {
    expect(result.getByText(label).nextElementSibling).toHaveTextContent(value);
  }
  expect(screen.queryByText(/de solapamiento/)).not.toBeInTheDocument();
  scheduleStatus = "INACTIVA";
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Actualizar" })); });
  expect(screen.getByText("Inactiva")).toBeVisible();
});

it("muestra las columnas del historial, fechas en Bogotá y errores completos en el título", async () => {
  items = [run, { ...run, id: "22222222-2222-4222-8222-222222222222", tipo_ejecucion: "AUTOMATICA", consulta: "TRANSACCIONES", estado: "SUCCESS", iniciada_en: "2026-06-03T04:00:00Z" }];
  await mount();
  const table = within(screen.getByRole("table", { name: "Sincronización de Datos" }));
  expect(table.queryByRole("columnheader", { name: "ID" })).not.toBeInTheDocument();
  for (const name of ["Consulta", "Tipo de ejecución", "Estado", "Inicio de ventana", "Fin de ventana", "Inicio de ejecución", "Fin de ejecución", "Leídos", "Insertados", "Actualizados", "Sin cambios", "Con error", "Eliminados", "Mensaje de error"]) {
    expect(table.getByRole("columnheader", { name })).toBeVisible();
  }
  for (const value of ["Manual", "Automática", "Completa", "Transacciones", "01/06/2026", "02/06/2026 11:00:00 p. m."]) {
    expect(table.getAllByRole("cell", { name: value })[0]).toBeVisible();
  }
  expect(within(table.getAllByRole("row")[1]).getAllByRole("cell")[5]).toHaveTextContent("—");
  expect(table.getAllByTitle(run.mensaje_error ?? "")).toHaveLength(2);
  expect(table.getAllByRole("cell", { name: "8" })).toHaveLength(2);
});

it("consulta historial y programación solo con actividad visible, conserva la página y no muestra carga", async () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  await mount();
  await tick();
  expect(callCount(historyPath)).toBe(1);
  expect(callCount(schedulePath)).toBe(1);
  total = 26;
  items = [run];
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Actualizar" })); });
  await act(async () => { fireEvent.click(screen.getByLabelText("Página 2")); });
  const pageTwo = `${runsPath}?limit=10&offset=10`;
  await tick();
  expect(callCount(pageTwo)).toBe(2);
  expect(callCount(schedulePath)).toBe(3);
  visibility.mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  await tick();
  expect(callCount(pageTwo)).toBe(2);
  expect(callCount(schedulePath)).toBe(3);
  visibility.mockReturnValue("visible");
  fireEvent(document, new Event("visibilitychange"));
  const response = deferred<{ items: typeof items; total: number }>();
  get.mockImplementationOnce(() => response.promise).mockResolvedValueOnce(schedule);
  await tick();
  expect(screen.getByRole("table", { name: "Sincronización de Datos" })).toHaveAttribute("aria-busy", "false");
  expect(screen.getByRole("cell", { name: "Manual" })).toBeVisible();
  await act(async () => response.resolve({ items: [{ ...run, estado: "SUCCESS" }], total }));
  await tick();
  expect(callCount(pageTwo)).toBe(3);
  expect(callCount(historyPath)).toBe(2);
  expect(callCount(schedulePath)).toBe(4);
  expect(post).not.toHaveBeenCalled();
});

it("abre el detalle con una acción accesible y lo consulta hasta que termina", async () => {
  vi.useFakeTimers();
  items = [{ ...run, estado: "SUCCESS" }];
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ver detalle de la ejecución 11111111-1111-4111-8111-111111111111" })); });
  const dialog = within(screen.getByRole("dialog", { name: "Detalle de ejecución 11111111-1111-4111-8111-111111111111" }));
  expect(dialog.getByText("Completa")).toBeVisible();
  const table = within(dialog.getByRole("table", { name: "Resultados por entidad" }));
  expect(table.getByRole("row", { name: /Pacientes 6 Fallida 2 0 1 0 1 8 — — Error por entidad/ })).toBeVisible();
  runDetail = { ...runDetail, estado: "FAILED" };
  await tick();
  expect(callCount(`${runsPath}/11111111-1111-4111-8111-111111111111`)).toBe(2);
  await tick();
  expect(callCount(`${runsPath}/11111111-1111-4111-8111-111111111111`)).toBe(2);
  expect(post).not.toHaveBeenCalled();
});

it.each([[404, "No se encontró esta ejecución."], [500, "Error del servidor"]])("informa el error %i del detalle", async (status, message) => {
  items = [run];
  detailError = new ApiError(status, "Error del servidor", null);
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ver detalle de la ejecución 11111111-1111-4111-8111-111111111111" })); });
  expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent(message);
});

describe("calendarios del formulario manual", () => {
  const day = (iso: string) => screen.getAllByRole("gridcell").find(cell => cell.dataset.iso === iso)!;

  it("se muestran en un portal por encima del modal, sin quedar dentro de su contenedor recortable", async () => {
    await mount();
    openForm();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(/Fecha inicial/));
    const calendar = await screen.findByLabelText("Calendario");
    const modal = screen.getByRole("dialog", { name: "Sincronización manual" });
    expect(modal.contains(calendar)).toBe(false);
    expect(calendar.closest('[data-slot="dialog-content"]')).toBeNull();
    expect(calendar.closest(".z-999")).not.toBeNull();
    expect(calendar).toBeVisible();
    expect(screen.getByRole("dialog", { name: "Sincronización manual" })).toBeVisible();
  });

  it("permiten navegar entre meses y elegir cada fecha de forma independiente", async () => {
    await mount();
    openForm();
    const user = userEvent.setup();
    setDate(/Fecha inicial/, "2026-06-01");
    setDate(/Fecha final/, "2026-07-20");

    await user.click(screen.getByLabelText(/Fecha inicial/));
    await user.click(await screen.findByRole("button", { name: "Mes siguiente" }));
    expect(screen.getByRole("button", { name: /Julio 2026/ })).toBeVisible();
    await user.click(day("2026-07-15"));
    await waitFor(() => expect(screen.queryByLabelText("Calendario")).toBeNull());
    expect(screen.getByLabelText(/Fecha inicial/)).toHaveValue("15/07/2026");
    expect(screen.getByLabelText(/Fecha final/)).toHaveValue("20/07/2026");

    await user.click(screen.getByLabelText(/Fecha final/));
    expect(await screen.findAllByLabelText("Calendario")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Mes siguiente" }));
    expect(screen.getByRole("button", { name: /Agosto 2026/ })).toBeVisible();
    await user.click(day("2026-08-05"));
    await waitFor(() => expect(screen.queryByLabelText("Calendario")).toBeNull());
    expect(screen.getByLabelText(/Fecha inicial/)).toHaveValue("15/07/2026");
    expect(screen.getByLabelText(/Fecha final/)).toHaveValue("05/08/2026");

    await user.click(screen.getByRole("button", { name: "Revisar solicitud" }));
    expect(screen.getByText("15/07/2026 — 05/08/2026")).toBeVisible();
    expect(post).not.toHaveBeenCalled();
  });

  it("abrir el segundo calendario cierra el primero y Escape cierra solo el calendario", async () => {
    await mount();
    openForm();
    const user = userEvent.setup();
    setDate(/Fecha inicial/, "2026-06-01");
    setDate(/Fecha final/, "2026-06-10");
    await user.click(screen.getByLabelText(/Fecha inicial/));
    expect(await screen.findAllByLabelText("Calendario")).toHaveLength(1);
    await user.click(screen.getByLabelText(/Fecha final/));
    await waitFor(() => expect(screen.getAllByLabelText("Calendario")).toHaveLength(1));
    expect(day("2026-06-10")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByLabelText("Calendario")).toBeNull());
    expect(screen.getByRole("dialog", { name: "Sincronización manual" })).toBeVisible();
    expect(screen.getByLabelText(/Fecha final/)).toHaveValue("10/06/2026");
  });
});
