"use client";

import { Boxes, FolderOpen, LogOut, Plus, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { type ListProjectOptions, listProjectOptions } from "@/lib/api-client";
import { signOut } from "@/lib/auth-client";

type Project = NonNullable<ListProjectOptions>[number];

export function CommandPalette({
  isPlatformAdmin,
}: {
  isPlatformAdmin: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open || loaded) return;
    void (async () => {
      const res = await listProjectOptions();
      if (Array.isArray(res.data)) {
        setProjects(res.data);
      }
      setLoaded(true);
    })();
  }, [open, loaded]);

  const go = useCallback(
    (path: string) => {
      setOpen(false);
      router.push(path);
    },
    [router],
  );

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Type a command or search projects..." />
      <CommandList>
        <CommandEmpty>No matches.</CommandEmpty>

        <CommandGroup heading="Navigate">
          <CommandItem onSelect={() => go("/")}>
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Apps</span>
            <CommandShortcut>g a</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => go("/templates")}>
            <Boxes className="h-3.5 w-3.5" />
            <span>Templates</span>
            <CommandShortcut>g t</CommandShortcut>
          </CommandItem>
          {isPlatformAdmin ? (
            <CommandItem onSelect={() => go("/admin")}>
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Admin</span>
            </CommandItem>
          ) : null}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Actions">
          <CommandItem onSelect={() => go("/projects?new=true")}>
            <Plus className="h-3.5 w-3.5" />
            <span>New project</span>
          </CommandItem>
          <CommandItem
            onSelect={() => {
              setOpen(false);
              void signOut().then(() => router.push("/sign-in"));
            }}
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </CommandItem>
        </CommandGroup>

        {projects.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Projects">
              {projects.map((p) => (
                <CommandItem
                  key={p.id}
                  value={`project ${p.slug} ${p.displayName}`}
                  onSelect={() => go(`/${p.slug}`)}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{p.displayName}</span>
                  <span className="text-muted-foreground ml-auto font-mono text-[10.5px]">
                    {p.slug}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
