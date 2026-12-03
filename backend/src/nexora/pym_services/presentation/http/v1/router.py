"""Informes PYM registrados de forma independiente, cada uno con su permiso."""

from nexora.pym_services.presentation.http.v1.pym_report_router import create_pym_report_router

bai_nutricion_cyd_router = create_pym_report_router(
    prefix="/pym/reports/bai-nutricion-cyd",
    permission="pym_services.reports.bai_nutricion_cyd.view",
)
atencion_gestantes_router = create_pym_report_router(
    prefix="/pym/reports/atencion-gestantes",
    permission="pym_services.reports.atencion_gestantes.view",
)
