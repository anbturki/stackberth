"use client";

import type { ManagedService } from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { KvField, KvSecretField } from "@/components/common/kv-field";
import { SectionHeader } from "@/components/page/section";
import { getManagedServiceCredentials } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

type Credentials = {
  kind: "valkey";
  username: "default";
  password: string;
  host: string;
  port: number;
  databaseUrl: string;
};

export function ValkeyCredentialsCard({
  resource,
}: {
  resource: ManagedService;
}) {
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [loading, setLoading] = useState(false);
  const [revealPassword, setRevealPassword] = useState(false);
  const [revealUrl, setRevealUrl] = useState(false);

  async function ensureLoaded(): Promise<Credentials | null> {
    if (creds) return creds;
    setLoading(true);
    try {
      const res = await getManagedServiceCredentials(resource.id);
      if (res.error) {
        toast.error(extractApiError(res.error));
        return null;
      }
      if (!res.data || res.data.kind !== "valkey") return null;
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

  async function copyField(field: "password" | "url" | "username" | "host") {
    const loaded = await ensureLoaded();
    if (!loaded) return;
    const value = (() => {
      if (field === "password") return loaded.password;
      if (field === "url") return loaded.databaseUrl;
      if (field === "username") return loaded.username;
      return `${loaded.host}:${loaded.port}`;
    })();
    await navigator.clipboard.writeText(value);
    toast.success("Copied to clipboard");
  }

  return (
    <section>
      <SectionHeader title="Credentials" />
      <div className="bg-card rounded-lg border px-4 py-1">
        <KvField
          label="Host"
          value={creds ? `${creds.host}:${creds.port}` : "<load to reveal>"}
          onCopy={() => copyField("host")}
        />
        <KvField
          label="Username"
          value={creds?.username ?? "default"}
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
        The host is reachable only from inside your workspace network.
      </p>
    </section>
  );
}
