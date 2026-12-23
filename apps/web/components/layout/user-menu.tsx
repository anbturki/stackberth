"use client";

import { ChevronDown, LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { organization, signOut } from "@/lib/auth-client";
import type { WorkspaceOption } from "@/lib/workspaces";

function initials(name: string | null | undefined, email: string): string {
  const source = name?.trim() || email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  const letters = (parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "");
  return (letters || source[0] || "?").toUpperCase();
}

export function UserMenu({
  user,
  workspaces,
}: {
  user: { name?: string | null; email: string };
  workspaces: WorkspaceOption[];
}) {
  const router = useRouter();
  const label = user.name?.trim() || user.email;
  const canSwitch = workspaces.length > 1;
  const activeWorkspace =
    workspaces.find((w) => w.active) ?? workspaces[0] ?? null;

  async function handleSignOut() {
    const { error } = await signOut();
    if (error) {
      toast.error(error.message ?? "Sign-out failed");
      return;
    }
    router.push("/sign-in");
  }

  async function switchWorkspace(organizationId: string) {
    if (organizationId === activeWorkspace?.organizationId) return;
    const { error } = await organization.setActive({ organizationId });
    if (error) {
      toast.error(error.message ?? "Could not switch workspace");
      return;
    }
    // Land on the workspace home so an org-specific detail route can't 404
    // under the newly active workspace, then re-render server components.
    router.push("/");
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-2">
          <Avatar className="size-5">
            <AvatarFallback className="text-[10px]">
              {initials(user.name, user.email)}
            </AvatarFallback>
          </Avatar>
          <span className="max-w-[140px] truncate">{label}</span>
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          {user.name ? <span className="truncate">{user.name}</span> : null}
          <span className="text-muted-foreground truncate text-xs font-normal">
            {user.email}
          </span>
        </DropdownMenuLabel>

        {activeWorkspace ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
              Workspace
            </DropdownMenuLabel>
            {canSwitch ? (
              <DropdownMenuRadioGroup
                value={activeWorkspace.organizationId}
                onValueChange={(id) => void switchWorkspace(id)}
              >
                {workspaces.map((w) => (
                  <DropdownMenuRadioItem
                    key={w.organizationId}
                    value={w.organizationId}
                  >
                    <span className="truncate">{w.name}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            ) : (
              <DropdownMenuItem disabled>
                <span className="truncate">{activeWorkspace.name}</span>
              </DropdownMenuItem>
            )}
          </>
        ) : null}

        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={(e) => {
            e.preventDefault();
            void handleSignOut();
          }}
        >
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
