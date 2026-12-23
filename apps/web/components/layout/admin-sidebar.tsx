"use client";

import {
  ArrowLeft,
  Building,
  HardDrive,
  type LucideIcon,
  Server,
  Shield,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type Item = { key: string; label: string; href: string; icon: LucideIcon };

const NAV: Item[] = [
  {
    key: "host-clusters",
    label: "Hosts",
    href: "/admin/host-clusters",
    icon: HardDrive,
  },
  {
    key: "clusters",
    label: "Workloads",
    href: "/admin/clusters",
    icon: Server,
  },
  { key: "tenants", label: "Tenants", href: "/admin/tenants", icon: Building },
  { key: "users", label: "Users", href: "/admin/users", icon: Users },
];

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminSidebar() {
  const pathname = usePathname();
  return (
    <aside className="bg-[var(--warn-bg)]/30 border-r-[var(--warn)]/30 flex h-full w-[208px] shrink-0 flex-col gap-1 overflow-y-auto border-r px-3 py-4">
      <div className="flex items-center gap-2 border-b px-1.5 pb-3">
        <div className="bg-[var(--warn-bg)] border-[var(--warn)]/40 text-[var(--warn)] flex h-7 w-7 items-center justify-center rounded-md border">
          <Shield className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-tight">
            Platform admin
          </p>
          <p className="text-[var(--warn)] truncate text-[10px] leading-tight">
            operator surface
          </p>
        </div>
      </div>

      <nav className="mt-2 flex flex-1 flex-col gap-0.5">
        {NAV.map((it) => {
          const active = isActive(pathname, it.href);
          const Icon = it.icon;
          return (
            <Link
              key={it.key}
              href={it.href}
              data-active={active ? "1" : undefined}
              className={cn(
                "text-muted-foreground hover:text-foreground hover:bg-accent flex h-[30px] items-center gap-2 rounded-md px-2 text-[12px] font-medium transition-colors",
                "data-[active=1]:bg-card data-[active=1]:text-foreground data-[active=1]:shadow-sm",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{it.label}</span>
            </Link>
          );
        })}
      </nav>

      <Link
        href="/"
        className="text-muted-foreground hover:text-foreground hover:bg-accent inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] transition-colors"
      >
        <ArrowLeft className="h-3 w-3" />
        Back to console
      </Link>
    </aside>
  );
}
