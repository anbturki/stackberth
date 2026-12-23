"use client";

import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { InstallCommandPanel } from "./install-command-panel";

export function CreatedSecretPanel({
  created,
  onDone,
}: {
  created: { id: string; slug: string; tailscaleOauthClientSecret: string };
  onDone: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-md border border-amber-500/40 bg-amber-50 px-3 py-2.5 text-[12px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <p className="font-semibold">Save this secret now</p>
        <p className="text-[11.5px] opacity-80">
          Shown <span className="font-semibold">only this once</span>. Pass it
          as TF_VAR_tailscale_oauth_client_secret when running terraform.
        </p>
      </div>
      <div className="space-y-1">
        <Label>Host cluster slug</Label>
        <p className="text-foreground font-mono text-[12px]">{created.slug}</p>
      </div>
      <div className="space-y-1">
        <Label>Tailscale OAuth client secret</Label>
        <div className="flex items-center gap-2">
          <code className="bg-secondary flex-1 break-all rounded px-2 py-1.5 font-mono text-[11px]">
            {created.tailscaleOauthClientSecret}
          </code>
          <CopyButton text={created.tailscaleOauthClientSecret} iconOnly />
        </div>
      </div>
      <InstallCommandPanel hostId={created.id} mode="first-time" />
      <div className="flex items-center justify-end gap-2 pt-2">
        <Button variant="outline" asChild>
          <Link href={`/admin/host-clusters/${created.id}`} onClick={onDone}>
            Open host
          </Link>
        </Button>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
