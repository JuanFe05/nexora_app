import { Sidebar, SidebarContent, useSidebar } from "@/components/ui/sidebar";
import { navigation } from "@/config/navigation";
import type { PermissionCode } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { cn } from "@/utils";
import { Link, useLocation } from "react-router";
import AppSidebarHeader from "./sidebar-header";
import SidebarGroup from "./sidebar-group";

export default function AppSidebar() {
  const { open, isMobile, isHovered, setOpenMobile } = useSidebar();
  const { hasPermission, roles } = useAuth();
  const { pathname } = useLocation();
  const showContent = open || isHovered || isMobile;
  // Denegación por defecto: solo se muestra lo que el usuario autenticado tiene permitido de forma explícita.
  const allowed = (item: { requiredPermission?: PermissionCode; anyPermission?: readonly PermissionCode[]; requiredRole?: string; public?: boolean }) =>
    (!item.requiredRole || roles?.includes(item.requiredRole) === true) &&
    (item.anyPermission ? item.anyPermission.some(hasPermission) : item.requiredPermission ? hasPermission(item.requiredPermission) : item.public === true);
  const sections = navigation.map((section) => {
    const groups = (section.groups ?? [])
      .map((group) => ({ ...group, items: group.items.filter(allowed) }))
      .filter((group) => group.items.length > 0);
    // Public entries (Inicio) are always available; the rest of the area only shows what the user may use.
    return { ...section, items: section.items.filter(allowed), groups };
  }).filter((section) => section.items.length > 0 || section.groups.length > 0);

  const heading = (text: string) => (
    <h2 className="menu-group-title mb-4 flex text-xs leading-5 text-gray-400 uppercase">
      {showContent ? text : (
        <svg aria-hidden="true" className="mx-auto size-6" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
        </svg>
      )}
    </h2>
  );
  return (
    <Sidebar side="left">
      <AppSidebarHeader showContent={showContent} />
      <SidebarContent className="overflow-y-auto px-5 duration-300 ease-linear">
        {sections.map((section) => (
          <nav key={section.title} className="mb-6" aria-label={section.itemsTitle && section.groups.length === 0 ? section.itemsTitle : section.title}>
            {section.itemsTitle ? heading(section.itemsTitle) : heading(section.title)}
            <ul className="flex flex-col gap-2">
              {section.items.map((item) => {
                const active = pathname === item.path;
                return (
                  <li key={item.path}>
                    <Link to={item.path} aria-current={active ? "page" : undefined} aria-label={item.label}
                      onClick={() => setOpenMobile(false)}
                      className={cn("group menu-item", active ? "menu-item-active" : "menu-item-inactive", !showContent && "justify-center")}>
                      <item.icon aria-hidden="true" className={cn("size-6 shrink-0", active ? "menu-item-icon-active" : "menu-item-icon-inactive")} />
                      {showContent && <span>{item.label}</span>}
                    </Link>
                  </li>
                );
              })}
              {section.itemsTitle && section.groups.length > 0 && <li className="list-none pt-2">{heading(section.title)}</li>}
              {section.groups?.map((group) => (
                <SidebarGroup key={group.label} group={group} pathname={pathname} showContent={showContent} onNavigate={() => setOpenMobile(false)} />
              ))}
            </ul>
          </nav>
        ))}
      </SidebarContent>
    </Sidebar>
  );
}
