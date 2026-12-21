import { useCanSeeCreator } from "../use-can-see-creator";
import { useRealtime } from "@/features/realtime/use-realtime";
import { useCallback, useEffect, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { XIcon } from "@/icons";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { listNotifications, markAllNotificationsRead, markNotificationRead } from "../api/returns-api";
import { formatDateTime } from "../format-datetime";
import type { AppNotification } from "../return-types";

const POLL_MS = 300_000;

/** Internal NEXORA notices (returns). Shown only to users who take part in the returns process. */
export function NotificationsBell() {
  const canSeeCreator = useCanSeeCreator();
  const auth = useAuth();
  const navigate = useNavigate();
  const allowed = Boolean(auth.hasPermission?.(PERMISSIONS.facturacionDevolucionesCrear) || auth.hasPermission?.(PERMISSIONS.facturacionDevolucionesCorregir));
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);

  const { subscribe, status } = useRealtime();
  const inFlight = useRef(false);
  const pending = useRef(false);
  const load = useCallback(async () => {
    if (inFlight.current) { pending.current = true; return; }
    inFlight.current = true;
    try {
      do {
      pending.current = false;
      const result = await listNotifications();
      setItems(result.items);
      setUnread(result.no_leidas);
      } while (pending.current);
    } catch {
      // The bell is informative: a failed refresh keeps the last known state.
    } finally { inFlight.current = false; }
  }, []);

  useEffect(() => {
    if (!allowed) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribe(["notification.created", "notification.read", "resync"], () => {
      clearTimeout(timer); timer = setTimeout(() => void load(), 300);
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [allowed, subscribe, load]);

  useEffect(() => {
    if (!allowed) return;
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [allowed, load]);

  useEffect(() => {
    if (!allowed || status === "online") return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [allowed, load, status]);

  if (!allowed) return null;

  async function openNotice(notice: AppNotification) {
    setOpen(false);
    if (!notice.leida) await markNotificationRead(notice.id).catch(() => undefined);
    void load();
    if (notice.ruta) void navigate(notice.ruta);
  }

  async function readAll() {
    await markAllNotificationsRead().catch(() => undefined);
    void load();
  }

  const unreadBadge = unread > 0 && <span aria-hidden="true" className="absolute -top-1 -right-1 flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">{unread > 99 ? "99+" : unread}</span>;

  return (
    <Popover.Root open={open} onOpenChange={(next) => { setOpen(next); if (next) void load(); }}>
      <Popover.Trigger render={<Button type="button" variant="outline" size="icon-lg" className="relative text-gray-500 dark:text-gray-400" aria-label={`Notificaciones${unread ? `, ${unread} sin leer` : ""}`} />}>
        <BellGlyph className="size-5" />
        {unreadBadge}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={8} collisionPadding={12} className="z-999">
          <Popover.Popup aria-label="Notificaciones" className="flex max-h-[min(32rem,var(--available-height))] w-[350px] max-w-[calc(100vw-24px)] flex-col rounded-2xl border border-gray-200 bg-white p-3 shadow-theme-lg outline-none sm:w-[361px] dark:border-gray-800 dark:bg-gray-900">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-gray-100 pb-3 dark:border-gray-800">
              <Popover.Title className="text-lg font-semibold text-gray-800 dark:text-white/90">Notificaciones</Popover.Title>
              <div className="flex items-center gap-1">
                {unread > 0 && <Button type="button" variant="link" size="xs" onClick={() => void readAll()}>Marcar todas como leídas</Button>}
                <Popover.Close aria-label="Cerrar notificaciones" className="flex size-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"><XIcon aria-hidden="true" className="size-5" /></Popover.Close>
              </div>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {items.map((notice) => (
                <li key={notice.id}>
                  <button type="button" data-read={notice.leida ? "true" : "false"} onClick={() => void openNotice(notice)}
                    className={`flex w-full items-start gap-3 rounded-lg border-b border-gray-100 p-3 text-start hover:bg-gray-100 dark:border-gray-800 dark:hover:bg-white/5 ${notice.leida ? "" : "bg-brand-50/60 dark:bg-brand-500/10"}`}>
                    <span aria-hidden="true" className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                      <BellGlyph className="size-5" />
                      {!notice.leida && <span data-unread-dot className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-white bg-brand-500 dark:border-gray-900" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm ${notice.leida ? "text-gray-600 dark:text-gray-400" : "font-semibold text-gray-800 dark:text-white/90"}`}>{notice.titulo}</span>
                      <span className="mt-0.5 block text-sm font-normal text-gray-500 dark:text-gray-400">{notice.mensaje}</span>
                      {notice.datos && <span className="mt-1 block text-xs text-gray-500">
                        <span className="block">{notice.datos.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"} {notice.datos.numero}</span>
                        <span className="block">Paciente: {notice.datos.paciente}</span>
                        <span className="block">Empresa / EPS: {notice.datos.empresa}</span>
                        {canSeeCreator && notice.datos.creada_por && <span className="block">Creada por: {notice.datos.creada_por}</span>}
                      </span>}
                      <span className="mt-1 block text-xs font-normal text-gray-400">{formatDateTime(notice.fecha)}</span>
                    </span>
                  </button>
                </li>
              ))}
              {items.length === 0 && <li className="p-3 text-sm text-gray-500">No tiene notificaciones.</li>}
            </ul>
            <Link to="/operaciones/devoluciones" onClick={() => setOpen(false)} className="mt-3 block rounded-lg border border-gray-300 bg-white p-3 text-center text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-white/5">Ver todas las notificaciones</Link>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function BellGlyph({ className }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></svg>;
}
