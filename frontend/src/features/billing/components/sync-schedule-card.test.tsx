// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SyncScheduleCard } from "./sync-schedule-card";
import type { SyncSchedule } from "../sync-types";

afterEach(cleanup);
const schedule: SyncSchedule = {
  estado: "ACTIVA", frecuencia: "DIARIA", hora_programada: "06:00", zona_horaria: "America/Bogota",
  proxima_ejecucion: null, ultimo_latido: null, tipo_sincronizacion: "INICIAL",
  estrategia_deteccion: "RECONCILIACION_HASH", cambio_tracking_disponible: null,
  intervalo_reconciliacion_horas: 24, ultima_ejecucion_exitosa: null,
  ultima_reconciliacion_completa: null, ultimo_resultado: null,
};
it("muestra el modo inicial y estados vacíos sin inventar resultados", () => {
  render(<SyncScheduleCard schedule={schedule} loading={false} />);
  expect(screen.getByText("Inicial")).toBeVisible();
  expect(screen.getByText("Reconciliación por hash")).toBeVisible();
  expect(screen.getByText("Última ejecución exitosa").nextElementSibling).toHaveTextContent("Sin ejecuciones exitosas");
  expect(screen.getByText("Próxima ejecución").nextElementSibling).toHaveTextContent("No programada");
  expect(screen.getByText("Aún no hay resultados de una ejecución exitosa.")).toBeVisible();
  for (const label of ["Nuevos", "Modificados", "Sin cambios", "Eliminados", "Errores"]) {
    expect(screen.getByText(label).nextElementSibling).toHaveTextContent("—");
  }
});
it("muestra el modo incremental, Change Tracking y contadores cero", () => {
  render(<SyncScheduleCard schedule={{ ...schedule, tipo_sincronizacion: "INCREMENTAL", estrategia_deteccion: "CHANGE_TRACKING", ultimo_resultado: { nuevos: 0, modificados: 0, sin_cambios: 0, eliminados: 0, errores: 0 } }} loading={false} />);
  expect(screen.getByText("Incremental")).toBeVisible();
  expect(screen.getByText("Change Tracking")).toBeVisible();
  for (const label of ["Nuevos", "Modificados", "Sin cambios", "Eliminados", "Errores"]) {
    expect(screen.getByText(label).nextElementSibling).toHaveTextContent("0");
  }
  expect(screen.queryByText("Aún no hay resultados de una ejecución exitosa.")).not.toBeInTheDocument();
});
it("conserva los estados de carga y error", () => {
  render(<SyncScheduleCard loading error="No se pudo consultar la programación." />);
  expect(screen.getByRole("status")).toHaveTextContent("Cargando la programación…");
  expect(screen.getByRole("alert")).toHaveTextContent("No se pudo consultar la programación.");
});
it("separa la programación del último resultado exitoso", () => {
  render(<SyncScheduleCard schedule={{ ...schedule, ultimo_resultado: { nuevos: 3, modificados: 4, sin_cambios: 5, eliminados: 6, errores: 7 } }} loading={false} />);
  const programming = within(screen.getByRole("region", { name: "Programación automática" }));
  const result = within(screen.getByRole("region", { name: "Último resultado exitoso" }));
  expect(programming.queryByText("Nuevos")).not.toBeInTheDocument();
  expect(result.getByText("Errores").nextElementSibling).toHaveTextContent("7");
});
