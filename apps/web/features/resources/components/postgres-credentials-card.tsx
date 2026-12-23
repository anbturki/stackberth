"use client";

import type {
  ManagedService,
  PostgresSpec,
} from "@aliturki/stackberth-common/schemas";
import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { KvField, KvSecretField } from "@/components/common/kv-field";
import { SectionHeader } from "@/components/page/section";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  getManagedServiceCredentials,
  rotateManagedServicePassword,
} from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { formatRelativeTime } from "@/lib/format";

type Credentials = {
  kind: "postgres";
  username: string;
  password: string;
  databaseName: string;
  host: string;
  port: number;
  databaseUrl: string;
};

const SLOW_LABEL_DELAY_MS = 5_000;

export function PostgresCredentialsCard({
  resource,
}: {
  resource: ManagedService;
}) {
  const router = useRouter();
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [loading, setLoading] = useState(false);
  const [revealPassword, setRevealPassword] = useState(false);
  const [revealUrl, setRevealUrl] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [showSlowLabel, setShowSlowLabel] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const pgSpec = resource.spec as PostgresSpec;
  const inFlightFromServer = resource.passwordRotation.state !== "idle";
  const rotateDisabled = rotating || inFlightFromServer;
  const attachedDescription = describeAttachedScope(resource);
  const rotateLabel = rotating
    ? showSlowLabel
      ? "Rotating... (up to 30s)"
      : "Rotating..."
    : "Rotate password";

  async function ensureLoaded(): Promise<Credentials | null> {
    if (creds) return creds;
    setLoading(true);
    try {
      const res = await getManagedServiceCredentials(resource.id);
      if (res.error) {
        toast.error(extractApiError(res.error));
        return null;
      }
      if (!res.data || res.data.kind !== "postgres") return null;
      setCreds(res.data);
      return res.data;
    } finally {
      setLoading(false);
    }
  }

  async function toggleReveal(field: "password" | "url") {
    const wasRevealed = field === "password" ? revealPassword : revealUrl;
    if (wasRevealed) {
      if (field === "password") setRevealPassword(false);
      else setRevealUrl(false);
      return;
    }
    const loaded = await ensureLoaded();
    if (!loaded) return;
    if (field === "password") setRevealPassword(true);
    else setRevealUrl(true);
  }

  async function copyField(
    field: "password" | "url" | "username" | "host" | "database",
  ) {
    const loaded = await ensureLoaded();
    if (!loaded) return;
    const value = (() => {
      if (field === "password") return loaded.password;
      if (field === "url") return loaded.databaseUrl;
      if (field === "username") return loaded.username;
      if (field === "database") return loaded.databaseName;
      return `${loaded.host}:${loaded.port}`;
    })();
    await navigator.clipboard.writeText(value);
    toast.success("Copied to clipboard");
  }

  async function onRotateConfirm() {
    setConfirmOpen(false);
    setRotating(true);
    setShowSlowLabel(false);
    const slowTimer = setTimeout(
      () => setShowSlowLabel(true),
      SLOW_LABEL_DELAY_MS,
    );
    try {
      const res = await rotateManagedServicePassword(resource.id);
      if (res.error) {
        toast.error(extractApiError(res.error));
        return;
      }
      const data = res.data as {
        rotatedAt: string;
        attachedServices: Array<{ id: string; slug: string; action: string }>;
      };
      const n = data.attachedServices.length;
      toast.success(
        n === 0
          ? "Password rotated."
          : `Password rotated. ${n} service(s) queued for redeploy.`,
      );
      setCreds(null);
      setRevealPassword(false);
      setRevealUrl(false);
      router.refresh();
    } finally {
      clearTimeout(slowTimer);
      setRotating(false);
      setShowSlowLabel(false);
    }
  }

  return (
    <>
      <section>
        <SectionHeader
          title="Credentials"
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={rotateDisabled}
              onClick={() => setConfirmOpen(true)}
            >
              <RefreshCw
                className={`mr-1.5 h-3.5 w-3.5 ${rotating ? "animate-spin" : ""}`}
              />
              {rotateLabel}
            </Button>
          }
        />
        <div className="bg-card rounded-lg border px-4 py-1">
          <KvField
            label="Host"
            value={creds ? `${creds.host}:${creds.port}` : "<load to reveal>"}
            onCopy={() => copyField("host")}
          />
          <KvField
            label="Database"
            value={creds?.databaseName ?? "<load to reveal>"}
            onCopy={() => copyField("database")}
          />
          <KvField
            label="Username"
            value={creds?.username ?? "<load to reveal>"}
            onCopy={() => copyField("username")}
          />
          <KvSecretField
            label="Password"
            value={creds?.password ?? ""}
            revealed={revealPassword}
            loading={loading}
            onToggle={() => toggleReveal("password")}
            onCopy={() => copyField("password")}
          />
          <KvSecretField
            label="Connection string"
            value={creds?.databaseUrl ?? ""}
            revealed={revealUrl}
            loading={loading}
            onToggle={() => toggleReveal("url")}
            onCopy={() => copyField("url")}
          />
        </div>
        <p className="text-muted-foreground mt-2 text-[11px]">
          Last rotated: {formatRelativeTime(pgSpec.lastRotatedAt)}. The host is
          reachable only from inside your workspace network.
        </p>
      </section>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rotate Postgres password?</AlertDialogTitle>
            <AlertDialogDescription>
              {attachedDescription} Typically takes 5-15 seconds.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onRotateConfirm}>
              Rotate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function describeAttachedScope(resource: ManagedService): string {
  if (resource.attachToAllServices) {
    return "Generates a new password and redeploys all services in this project.";
  }
  const n = resource.attachServiceIds.length;
  if (n === 0) {
    return "Generates a new password. No services are currently using this database.";
  }
  return `Generates a new password and redeploys ${n} service(s) connected to this database.`;
}
