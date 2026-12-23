import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AuxiliarCreateDialog } from "./auxiliar-create-dialog";
import { AuxiliarDetailDialog } from "./auxiliar-detail-dialog";
import { ReturnsList } from "./returns-list";

/** Auxiliar de Facturación: «Devoluciones creadas», «Resueltas» and «Crear devolución». */
export function AuxiliarReturns({ openId }: { openId: string | null }) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | undefined>();
  const [selected, setSelected] = useState<string | null>(openId);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((value) => value + 1);

  return (
    <section aria-label="Devoluciones del auxiliar de facturación" className="space-y-6">
      <ReturnsList title="Devoluciones creadas" view="creadas" detailed statuses={["PENDIENTE", "EN_GESTION", "REENVIADA"]} actionLabel="Consultar"
        onOpen={setSelected} onEdit={setEditing} refreshKey={refreshKey} actions={<Button type="button" size="lg" onClick={() => setCreating(true)}>Crear devolución</Button>} />
      <ReturnsList title="Resueltas" view="gestionadas" detailed statuses={["REENVIADA", "ACEPTADA", "REEMPLAZADA", "CANCELADA"]} actionLabel="Consultar" onOpen={setSelected} refreshKey={refreshKey} />
      <AuxiliarCreateDialog open={creating || Boolean(editing)} editId={editing} onOpenChange={open => { setCreating(open); if (!open) setEditing(undefined); }} onCreated={refresh} />
      <AuxiliarDetailDialog id={selected} onClose={() => setSelected(null)} onChanged={refresh} />
    </section>
  );
}
