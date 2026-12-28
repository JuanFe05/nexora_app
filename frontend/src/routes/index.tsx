import { lazy } from "react";
import type { RouteObject } from "react-router";
import AppLayout from "@/components/layout/app-layout";
import AuthLayout from "@/pages/others/auth/layout";
import {
  ProtectedRoute,
  PublicOnlyRoute,
  RequireAnyPermission,
  RequirePermission,
  RequireRole,
} from "@/features/auth/components/route-guards";
import { CATALOG_PERMISSIONS, PERMISSIONS } from "@/features/auth/permissions";
import { billingCatalogPath, billingCatalogs, billingReturns, billingStorage, billingSupports, billingSync } from "@/features/billing/resources";

const SupportDeliveryPage = lazy(() => import("@/features/billing/pages/support-delivery-page"));
const ReturnsPage = lazy(() => import("@/features/billing/pages/returns-page"));
const StorageSettingsPage = lazy(() => import("@/features/billing/pages/storage-settings-page"));
const BillingPage = lazy(() => import("@/features/billing/pages/billing-page"));

const HomePage = lazy(() => import("@/pages/home"));
const SignInPage = lazy(() => import("@/pages/others/auth/sign-in"));
const Error404Page = lazy(() => import("@/pages/error-404"));
const ProfilePage = lazy(() => import("@/features/profile/pages/profile-page"));
const UsersPage = lazy(() => import("@/features/users/pages/users-page"));
const PermissionsPage = lazy(
  () => import("@/features/permissions/pages/permissions-page"),
);
const ModeratorFeesPage = lazy(() => import("@/features/moderator-fees/pages/moderator-fees-page"));
const RolesPage = lazy(() => import("@/features/roles/pages/roles-page"));
const DetailedInvoicesPage = lazy(
  () =>
    import("@/features/statistics/detailed-invoices/pages/detailed-invoices-page"),
);

const VitalSignsPage = lazy(
  () => import("@/features/statistics/vital-signs/pages/vital-signs-page"),
);

const LabConsumptionPage = lazy(
  () => import("@/features/statistics/lab-consumption/pages/lab-consumption-page"),
);

const GeneralConsumptionPage = lazy(
  () => import("@/features/statistics/general-consumption/pages/general-consumption-page"),
);

const GeneralBillingPage = lazy(
  () => import("@/features/statistics/general-billing/pages/general-billing-page"),
);

const ManagementSecretariatPage = lazy(
  () => import("@/features/statistics/management-secretariat/pages/management-secretariat-page"),
);

const IncapacitiesPage = lazy(
  () => import("@/features/statistics/incapacities/pages/incapacities-page"),
);

const QualitySurveysPage = lazy(
  () => import("@/features/statistics/quality-surveys/pages/quality-surveys-page"),
);

const SivigilaJsonPage = lazy(
  () => import("@/features/statistics/sivigila-json/pages/sivigila-json-page"),
);
const SivigilaPage = lazy(
  () => import("@/features/statistics/sivigila/pages/sivigila-page"),
);

const AdmissionsPage = lazy(
  () => import("@/features/statistics/admissions/pages/admissions-page"),
);

const TriagePage = lazy(
  () => import("@/features/statistics/triage/pages/triage-page"),
);

export const routes: RouteObject[] = [
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: "/configuracion/perfil", element: <ProfilePage /> },
          ...billingCatalogs.map((catalog) => ({
            element: <RequirePermission permission={CATALOG_PERMISSIONS[catalog.slug].view} />,
            children: [{
              path: billingCatalogPath(catalog.slug),
              element: <BillingPage key={catalog.slug} catalog={catalog} />,
            }],
          })),
          {
            element: <RequirePermission permission={PERMISSIONS.facturacionSincronizacionVer} />,
            children: [{ path: billingSync.path, element: <BillingPage key="sync" /> }],
          },
          {
            element: <RequireAnyPermission permissions={[PERMISSIONS.facturacionSoportesVer, PERMISSIONS.facturacionDevolucionesCorregir]} />,
            children: [{ path: billingSupports.path, element: <SupportDeliveryPage /> }],
          },
          {
            element: (
              <RequireAnyPermission
                permissions={[PERMISSIONS.facturacionDevolucionesCrear, PERMISSIONS.facturacionDevolucionesCorregir, PERMISSIONS.facturacionDevolucionesPreauditar, PERMISSIONS.facturacionDevolucionesGestionar]}
              />
            ),
            children: [{ path: billingReturns.path, element: <ReturnsPage /> }],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.facturacionAlmacenamientoVer} />,
            children: [{ path: billingStorage.path, element: <StorageSettingsPage /> }],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.moderatorFeesView} />,
            children: [
              { path: "/configuracion/cuotas-moderadoras", element: <ModeratorFeesPage /> },
            ],
          },
          {
            element: (
              <RequirePermission
                permission={PERMISSIONS.detailedInvoicesView}
              />
            ),
            children: [
              {
                path: "/estadistica/informes/facturas-detalladas",
                element: <DetailedInvoicesPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.vitalSignsView} />,
            children: [
              {
                path: "/estadistica/informes/signos-vitales",
                element: <VitalSignsPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.labConsumptionView} />,
            children: [
              {
                path: "/estadistica/administrativa/consumo-laboratorio",
                element: <LabConsumptionPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.generalConsumptionView} />,
            children: [
              {
                path: "/estadistica/administrativa/consumo-general",
                element: <GeneralConsumptionPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.generalBillingView} />,
            children: [
              {
                path: "/estadistica/administrativa/facturacion-general",
                element: <GeneralBillingPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.managementSecretariatView} />,
            children: [
              {
                path: "/estadistica/administrativa/secretaria-gerencia",
                element: <ManagementSecretariatPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.disabilityManagementView} />,
            children: [
              {
                path: "/estadistica/administrativa/gestion-incapacidades",
                element: <IncapacitiesPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.qualitySurveysView} />,
            children: [
              {
                path: "/estadistica/administrativa/encuestas-de-calidad",
                element: <QualitySurveysPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.sivigilaJsonView} />,
            children: [
              {
                path: "/estadistica/administrativa/notificacion-sivigila-json",
                element: <SivigilaJsonPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.sivigilaView} />,
            children: [
              {
                path: "/estadistica/administrativa/notificacion-sivigila",
                element: <SivigilaPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.admissionsView} />,
            children: [
              {
                path: "/estadistica/informes/admisiones",
                element: <AdmissionsPage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.triageView} />,
            children: [
              {
                path: "/estadistica/informes/triaje",
                element: <TriagePage />,
              },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.usersView} />,
            children: [
              { path: "/configuracion/usuarios", element: <UsersPage /> },
            ],
          },
          {
            element: (
              <RequirePermission permission={PERMISSIONS.permissionsView} />
            ),
            children: [
              { element: <RequireRole role="ADMINISTRADOR" />, children: [{ path: "/configuracion/permisos", element: <PermissionsPage /> }] },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.rolesView} />,
            children: [
              { path: "/configuracion/roles", element: <RolesPage /> },
            ],
          },
        ],
      },
    ],
  },
  {
    element: <PublicOnlyRoute />,
    children: [
      {
        element: <AuthLayout />,
        children: [{ path: "/signin", element: <SignInPage /> }],
      },
    ],
  },
  { path: "*", element: <Error404Page /> },
];
