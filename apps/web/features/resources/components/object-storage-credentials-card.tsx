"use client";

import type { ManagedService } from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { KvField, KvSecretField } from "@/components/common/kv-field";
import { SectionHeader } from "@/components/page/section";
import { getManagedServiceCredentials } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

type Credentials = {
  kind: "object-store";
  bucketName: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
};

type CopyField =
  "bucket" | "region" | "endpoint" | "accessKeyId" | "secretAccessKey";

export function ObjectStorageCredentialsCard({
  resource,
}: {
  resource: ManagedService;
}) {
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [loading, setLoading] = useState(false);
  const [revealSecret, setRevealSecret] = useState(false);

  async function ensureLoaded(): Promise<Credentials | null> {
    if (creds) return creds;
    setLoading(true);
    try {
      const res = await getManagedServiceCredentials(resource.id);
      if (res.error) {
        toast.error(extractApiError(res.error));
        return null;
      }
      if (!res.data || res.data.kind !== "object-store") return null;
      setCreds(res.data);
      return res.data;
    } finally {
      setLoading(false);
    }
  }

  async function toggleSecret() {
    if (revealSecret) {
      setRevealSecret(false);
      return;
    }
    const loaded = await ensureLoaded();
    if (!loaded) return;
    setRevealSecret(true);
  }

  async function copyField(field: CopyField) {
    const loaded = await ensureLoaded();
    if (!loaded) return;
    const value = (() => {
      if (field === "bucket") return loaded.bucketName;
      if (field === "region") return loaded.region;
      if (field === "endpoint") return loaded.endpoint;
      if (field === "accessKeyId") return loaded.accessKeyId;
      return loaded.secretAccessKey;
    })();
    await navigator.clipboard.writeText(value);
    toast.success("Copied to clipboard");
  }

  return (
    <section>
      <SectionHeader title="Credentials" />
      <div className="bg-card rounded-lg border px-4 py-1">
        <KvField
          label="Bucket"
          value={creds?.bucketName ?? "<load to reveal>"}
          onCopy={() => copyField("bucket")}
        />
        <KvField
          label="Region"
          value={creds?.region ?? "<load to reveal>"}
          onCopy={() => copyField("region")}
        />
        <KvField
          label="Endpoint"
          value={creds?.endpoint ?? "<load to reveal>"}
          onCopy={() => copyField("endpoint")}
        />
        <KvField
          label="Access key ID"
          value={creds?.accessKeyId ?? "<load to reveal>"}
          onCopy={() => copyField("accessKeyId")}
        />
        <KvSecretField
          label="Secret access key"
          value={creds?.secretAccessKey ?? ""}
          revealed={revealSecret}
          loading={loading}
          onToggle={toggleSecret}
          onCopy={() => copyField("secretAccessKey")}
        />
      </div>
      <p className="text-muted-foreground mt-2 text-[11px]">
        These keys are owned by this resource. Deleting the resource revokes
        them at the provider.
      </p>
    </section>
  );
}
