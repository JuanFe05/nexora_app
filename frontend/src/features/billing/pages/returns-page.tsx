import { useResourceSync } from "@/features/realtime/use-resource-sync";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { InlineAlert } from "@/components/shared/inline-alert";
import { Tabs, TabsList, TabsTrigger, TabsPanel } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PERMISSIONS } from "@/features/auth/permissions";
import { DocumentTextIcon } from "@/icons";
import { useAuth } from "@/features/auth/use-auth";
import { PreauditReviewDialog } from "../components/returns/preaudit-review-dialog";
import { ReturnsList } from "../components/returns/returns-list";
import { AuxiliarCreateDialog } from "../components/returns/auxiliar-create-dialog";
import { AuxiliarDetailDialog } from "../components/returns/auxiliar-detail-dialog";
import { AdvisorDetailDialog } from "../components/returns/advisor-detail-dialog";
import { getReturnCounts, listReturnAdvisors } from "../api/returns-api";
import type { ReturnAdvisor, ReturnCounts, ReturnStatus, ReturnView } from "../return-types";

const description = "Cree, corrija, reenvíe y revise las devoluciones documentales de admisiones y transacciones.";
const views: { view: ReturnView; title: string; detailed: boolean; statuses: ReturnStatus[] }[] = [
  { view: "creadas", title: "Devoluciones creadas", detailed: true, statuses: ["PENDIENTE", "EN_GESTION", "REENVIADA"] },
  { view: "mias", title: "Mis devoluciones", detailed: false, statuses: ["PENDIENTE", "EN_GESTION"] },
  { view: "gestionadas", title: "Resueltas", detailed: false, statuses: ["REENVIADA", "ACEPTADA", "REEMPLAZADA", "CANCELADA"] },
];

export default function ReturnsPage() {
  const { hasPermission, roles } = useAuth();
  const [params] = useSearchParams();
  const auxiliar = hasPermission(PERMISSIONS.facturacionDevolucionesCrear);
  const advisor = hasPermission(PERMISSIONS.facturacionDevolucionesCorregir);
  const preauditor = hasPermission(PERMISSIONS.facturacionDevolucionesPreauditar);
  const facturador = auxiliar || preauditor || hasPermission(PERMISSIONS.facturacionDevolucionesGestionar);
  // Reads the returns of the AUX_ASESORES team besides their own; the backend enforces that scope.
  const coordinator = advisor && !facturador && Boolean(roles?.includes("COOR_ASESORES"));
  const visible = views.filter(v => facturador || coordinator || (advisor && !v.detailed));
  const [auxReadOnly, setAuxReadOnly] = useState(false);
  const [selectedReview, setSelectedReview] = useState<string | null>(null);
  const [counts, setCounts] = useState<ReturnCounts>({});
  const [advisors, setAdvisors] = useState<ReturnAdvisor[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | undefined>();
  const [selectedAux, setSelectedAux] = useState<string | null>(facturador ? params.get("detalle") : null);
  const [selectedAdvisor, setSelectedAdvisor] = useState<string | null>(!facturador && advisor ? params.get("detalle") : null);
  const [createdRevision, setCreatedRevision] = useState(0);
  const [tab, setTab] = useState<string>(coordinator ? "mias" : visible[0]?.view ?? "creadas");
  const detail = params.get("detalle");
  useResourceSync(["devoluciones"], () => setRevision(r => r + 1));
  useEffect(() => {
    if (!detail) return;
    if (facturador) { setAuxReadOnly(false); setSelectedAux(detail); setTab("creadas"); }
    else if (advisor) { setSelectedAdvisor(detail); setTab("mias"); }
  }, [detail, facturador, advisor]);
  const refresh = () => setRevision(r => r + 1);
  useEffect(() => {
    const controller = new AbortController();
    getReturnCounts(controller.signal).then(data => { if (!controller.signal.aborted) { setCounts(data); setError(null); } })
      .catch(() => { if (!controller.signal.aborted) setError("No se pudieron cargar los contadores."); });
    return () => controller.abort();
  }, [revision, auxiliar, advisor]);
  useEffect(() => {
    if (!auxiliar && !coordinator) return;
    const controller = new AbortController();
    listReturnAdvisors(controller.signal).then(data => { if (!controller.signal.aborted) setAdvisors(data); })
      .catch(() => { if (!controller.signal.aborted) setError("No se pudieron cargar los asesores."); });
    return () => controller.abort();
  }, [auxiliar, coordinator, revision]);
  return <div className="min-w-0 space-y-6">
    <PageMeta description={description} />
    <PageHeader icon={DocumentTextIcon} title="Devoluciones" description={description} />
    {error && <InlineAlert variant="error">{error}</InlineAlert>}
    {visible.length > 0 && <Tabs value={tab} onValueChange={value => { if (typeof value === "string") setTab(value); }}>
      <TabsList aria-label="Secciones de devoluciones">{visible.map(v => <TabsTrigger key={v.view} value={v.view}>{v.title} <Badge>{counts[v.view] ?? "—"}</Badge></TabsTrigger>)}</TabsList>
      {visible.map(v => <TabsPanel key={v.view} value={v.view} keepMounted className="space-y-6">
        <ReturnsList key={v.view === "creadas" ? createdRevision : v.view} {...v} detailed={v.detailed || coordinator || (v.view === "gestionadas" && facturador)} actionLabel={v.view === "mias" && !facturador && !coordinator ? "Gestionar" : "Consultar"}
          readOnly={facturador && v.view === "mias"} onReview={v.view === "creadas" && preauditor ? setSelectedReview : undefined}
          onOpen={facturador ? id => { setAuxReadOnly(v.view === "mias"); setSelectedAux(id); } : setSelectedAdvisor} onEdit={v.view === "creadas" && auxiliar ? setEditing : undefined} refreshKey={revision}
          advisors={(coordinator && v.view !== "mias") || (auxiliar && (v.view === "creadas" || v.view === "gestionadas" || (!v.detailed && advisor))) ? advisors : undefined}
          actions={v.view === "creadas" && auxiliar ? <Button type="button" size="lg" onClick={() => setCreating(true)}>Crear devolución</Button> : undefined} />
      </TabsPanel>)}
    </Tabs>}
    {facturador && <><AuxiliarCreateDialog open={creating || Boolean(editing)} editId={editing} onOpenChange={open => { setCreating(open); if (!open) setEditing(undefined); }} onCreated={() => { refresh(); if (!editing) { setCreatedRevision(r => r + 1); setTab("creadas"); } }} />
      <AuxiliarDetailDialog readOnly={auxReadOnly || (!auxiliar && !preauditor)} id={selectedAux} onClose={() => setSelectedAux(null)} onChanged={refresh} /></>}
    <PreauditReviewDialog id={selectedReview} onClose={() => setSelectedReview(null)} onChanged={refresh} />
    {advisor && <AdvisorDetailDialog id={selectedAdvisor} onClose={() => setSelectedAdvisor(null)} onChanged={refresh} />}
  </div>;
}
