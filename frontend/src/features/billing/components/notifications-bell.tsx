import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { listNotifications, markAllNotificationsRead, markNotificationRead } from "../api/returns-api";
import { formatDateTime } from "../format-datetime";
import type { AppNotification } from "../return-types";

const POLL_MS = 60_000;

/** Internal NEXORA notices (returns). Shown only to users who take part in the returns process. */
export function NotificationsBell() {
  const auth = useAuth();
  const navigate = useNavigate();
  const allowed = Boolean(auth.hasPermission?.(PERMISSIONS.facturacionDevolucionesCrear) || auth.hasPermission?.(PERMISSIONS.facturacionDevolucionesCorregir));
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    try {
      const result = await listNotifications();
      setItems(result.items);
      setUnread(result.no_leidas);
    } catch {
      // The bell is informative: a failed refresh keeps the last known state.
    }
  }, []);

  useEffect(() => {
    if (!allowed) return;
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), POLL_MS);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [allowed, load]);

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

  return (
    <div className="relative">
      <Button type="button" variant="outline" size="icon" className="relative text-gray-500 dark:text-gray-400" aria-label={`Notificaciones${unread ? `, ${unread} sin leer` : ""}`} aria-expanded={open} onClick={() => { setOpen((value) => !value); void load(); }}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></svg>
        {unread > 0 && <span className="absolute -top-1 -right-1 flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">{unread > 99 ? "99+" : unread}</span>}
      </Button>
      {open && (
        <div role="dialog" aria-label="Notificaciones" className="absolute end-0 z-50 mt-2 w-80 rounded-xl border border-gray-200 bg-white p-3 shadow-theme-lg dark:border-gray-800 dark:bg-gray-900">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-white/90">Notificaciones</h2>
            {unread > 0 && <Button type="button" variant="link" size="xs" onClick={() => void readAll()}>Marcar todas como leídas</Button>}
          </div>
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {items.map((notice) => (
              <li key={notice.id}>
                <button type="button" onClick={() => void openNotice(notice)} className={`w-full rounded-lg p-2 text-start text-sm hover:bg-gray-50 dark:hover:bg-white/5 ${notice.leida ? "text-gray-500" : "font-medium text-gray-800 dark:text-white/90"}`}>
                  <span className="block">{notice.titulo}</span>
                  <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">{notice.mensaje}</span>
                  <span className="block text-xs font-normal text-gray-400">{formatDateTime(notice.fecha)}</span>
                </button>
              </li>
            ))}
            {items.length === 0 && <li className="p-2 text-sm text-gray-500">No tiene notificaciones.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
