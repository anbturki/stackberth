"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { IconTile } from "@/components/common/icon-tile";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";
import {
  APP_SECTIONS,
  type AppSection,
  DEFAULT_APP_SECTION,
} from "@/features/services/app-sections";

export function ProjectRail({
  projectSlug,
  projectName,
}: {
  projectSlug: string;
  projectName: string;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const service = searchParams.get("service");
  const activeTab = searchParams.get("tab") ?? DEFAULT_APP_SECTION;

  const hrefFor = (section: AppSection) => {
    if (section.standalone) return `/${projectSlug}/${section.id}`;
    const params = new URLSearchParams();
    if (service) params.set("service", service);
    params.set("tab", section.id);
    return `/${projectSlug}?${params.toString()}`;
  };

  const isActive = (section: AppSection) =>
    section.standalone
      ? pathname === `/${projectSlug}/${section.id}`
      : activeTab === section.id;

  return (
    <SidebarProvider className="h-full min-h-0 w-auto">
      <Sidebar collapsible="none" className="w-56 bg-transparent">
        <SidebarHeader className="gap-0 p-0">
          <Link
            href="/"
            className="text-muted-foreground hover:text-foreground hover:bg-sidebar-accent inline-flex max-w-full items-center gap-1.5 self-start px-2 py-1.5 text-[11.5px] transition-colors"
          >
            <ArrowLeft className="size-3.5 shrink-0" />
            <span className="truncate">All apps</span>
          </Link>
          <div className="mt-1 flex items-center gap-2 border-b pb-2.5">
            <IconTile kind="app" size={30} />
            <div className="min-w-0 flex-1">
              <div className="mono truncate text-[13px] font-semibold">
                {projectName}
              </div>
              <div className="text-muted-foreground truncate text-[10.5px]">
                {projectSlug}
              </div>
            </div>
          </div>
        </SidebarHeader>

        <SidebarContent className="p-0">
          <SidebarGroup className="px-0 py-1.5">
            <SidebarGroupContent>
              <SidebarMenu>
                {APP_SECTIONS.map((section) => {
                  const Icon = section.icon;
                  return (
                    <SidebarMenuItem key={section.id}>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive(section)}
                        className="h-[29px] px-2 text-[13px] font-normal"
                      >
                        <Link href={hrefFor(section)}>
                          <Icon className="size-4" />
                          <span>{section.label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
    </SidebarProvider>
  );
}
