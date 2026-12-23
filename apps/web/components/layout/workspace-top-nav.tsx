"use client";

import {
  Box,
  Database,
  Gauge,
  type LucideIcon,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { BrandMark } from "@/components/tenant/brand-mark";
import type { WorkspaceOption } from "@/lib/workspaces";

interface NavLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

const BASE_NAV: ReadonlyArray<NavLink> = [
  { href: "/", label: "Apps", icon: Box },
  { href: "/databases", label: "Databases", icon: Database },
  { href: "/usage", label: "Usage", icon: Gauge },
];

const ADMIN_NAV: NavLink = {
  href: "/admin",
  label: "Admin",
  icon: ShieldCheck,
};

interface WorkspaceTopNavProps {
  user: { name?: string | null; email: string };
  isPlatformAdmin: boolean;
  workspaces: WorkspaceOption[];
}

export function WorkspaceTopNav({
  user,
  isPlatformAdmin,
  workspaces,
}: WorkspaceTopNavProps) {
  const nav = isPlatformAdmin ? [...BASE_NAV, ADMIN_NAV] : BASE_NAV;
  return (
    <header className="topbar-nav z-30 px-6">
      <div className="mx-auto flex h-full w-full max-w-5xl items-center gap-2">
        <Link href="/" className="tn-brand">
          <BrandMark />
        </Link>
        <NavLinks items={nav} />
        <span className="tn-grow" />
        <div className="tn-right">
          <ThemeToggle />
          <UserMenu user={user} workspaces={workspaces} />
        </div>
      </div>
    </header>
  );
}

function NavLinks({ items }: { items: ReadonlyArray<NavLink> }) {
  const pathname = usePathname();
  return (
    <nav className="tn-primary">
      {items.map((item) => {
        const isActive =
          pathname === item.href || pathname?.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            data-active={isActive ? "1" : "0"}
            className="tn-item"
          >
            <Icon className="size-[15px]" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
