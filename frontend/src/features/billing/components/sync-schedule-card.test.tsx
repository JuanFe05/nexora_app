// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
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
  expect(screen.queryByText("Nuevos")).not.toBeInTheDocument();
});
it("muestra el modo incremental, Change Tracking y contadores cero", () => {
  render(<SyncScheduleCard schedule={{ ...schedule, tipo_sincronizacion: "INCREMENTAL", estrategia_deteccion: "CHANGE_TRACKING", ultimo_resultado: { nuevos: 0, modificados: 0, sin_cambios: 0, eliminados: 0, errores: 0 } }} loading={false} />);
  expect(screen.getByText("Incremental")).toBeVisible();
  expect(screen.getByText("Change Tracking")).toBeVisible();
  expect(screen.queryByText("Nuevos")).not.toBeInTheDocument();
});
it("conserva los estados de carga y error", () => {
  render(<SyncScheduleCard loading error="No se pudo consultar la programación." />);
  expect(screen.getByRole("status")).toHaveTextContent("Cargando la programación…");
  expect(screen.getByRole("alert")).toHaveTextContent("No se pudo consultar la programación.");
});
it("no muestra la sección de último resultado exitoso", () => {
  render(<SyncScheduleCard schedule={{ ...schedule, ultimo_resultado: { nuevos: 3, modificados: 4, sin_cambios: 5, eliminados: 6, errores: 7 } }} loading={false} />);
  expect(screen.queryByRole("region", { name: "Último resultado exitoso" })).not.toBeInTheDocument();
  expect(screen.queryByText("Nuevos")).not.toBeInTheDocument();
});
