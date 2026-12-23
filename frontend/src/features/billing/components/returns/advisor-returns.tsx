import { useState } from "react";
import { useNavigate } from "react-router";
import { billingSupports } from "../../resources";
import { AdvisorDetailDialog } from "./advisor-detail-dialog";
import { ReturnsList } from "./returns-list";

/** Asesor: «Mis devoluciones» and «Resueltas», with correction and resend. */
export function AdvisorReturns({ openId }: { openId: string | null }) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<string | null>(openId);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((value) => value + 1);

  return (
    <section aria-label="Devoluciones del asesor" className="space-y-6">
      <ReturnsList title="Mis devoluciones" view="mias" detailed={false} statuses={["PENDIENTE", "EN_GESTION"]} actionLabel="Gestionar" onOpen={id => navigate(`${billingSupports.path}?devolucion=${encodeURIComponent(id)}`)} refreshKey={refreshKey} />
      <ReturnsList title="Resueltas" view="gestionadas" detailed={false} statuses={["REENVIADA", "ACEPTADA", "REEMPLAZADA", "CANCELADA"]} actionLabel="Consultar" onOpen={setSelected} refreshKey={refreshKey} />
      <AdvisorDetailDialog id={selected} onClose={() => setSelected(null)} onChanged={refresh} />
    </section>
  );
}
