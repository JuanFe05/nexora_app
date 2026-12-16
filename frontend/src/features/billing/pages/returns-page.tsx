import { useSearchParams } from "react-router";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { PERMISSIONS } from "@/features/auth/permissions";
import { DocumentTextIcon } from "@/icons";
import { useAuth } from "@/features/auth/use-auth";
import { AdvisorReturns } from "../components/returns/advisor-returns";
import { AuxiliarReturns } from "../components/returns/auxiliar-returns";

const description = "Cree, corrija, reenvíe y revise las devoluciones documentales de admisiones y transacciones.";

/** Operaciones → Devoluciones: one module whose view and actions depend on the user's permissions. */
export default function ReturnsPage() {
  const { hasPermission } = useAuth();
  const [params] = useSearchParams();
  const openId = params.get("detalle");
  const auxiliar = hasPermission(PERMISSIONS.facturacionDevolucionesCrear);
  const advisor = hasPermission(PERMISSIONS.facturacionDevolucionesCorregir);

  return (
    <>
      <PageMeta description={description} />
      <PageHeader icon={DocumentTextIcon} title="Devoluciones" description={description} />
      <div className="space-y-8">
        {auxiliar && <AuxiliarReturns openId={openId} />}
        {advisor && <AdvisorReturns openId={openId} />}
      </div>
    </>
  );
}
