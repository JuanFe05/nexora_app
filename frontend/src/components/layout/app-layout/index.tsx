import { RealtimeProvider } from "@/features/realtime/realtime-provider";
import AppHeader from "@/components/layout/app-layout/header";
import AppSidebar from "@/components/layout/app-layout/sidebar";
import { ViewportFillContext } from "@/components/layout/app-layout/viewport-fill";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { cn } from "@/utils";
import { Outlet, useLocation } from "react-router";
import { useEffect, useRef, useState } from "react";

/**
 * Fixed dashboard shell: the window never scrolls. Sidebar and header stay in place and the content
 * area is the only scroll container (vertical). Pages that call `useViewportFill` receive the full
 * available height instead and manage their own inner scrolling.
 */
export default function AppLayout() {
  const { pathname } = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  const [fill, setFill] = useState(false);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [pathname]);
  return (
    <RealtimeProvider><SidebarProvider className="h-dvh min-h-0 overflow-hidden">
      <AppSidebar />
      <SidebarInset className="h-dvh min-h-0 overflow-hidden">
        <AppHeader />
        <div ref={scroller} data-slot="app-content" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className={cn("mx-auto w-full max-w-(--breakpoint-2xl) p-4 md:p-6", fill && "flex h-full min-h-136 flex-col")}>
            <ViewportFillContext.Provider value={setFill}><Outlet /></ViewportFillContext.Provider>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider></RealtimeProvider>
  );
}
