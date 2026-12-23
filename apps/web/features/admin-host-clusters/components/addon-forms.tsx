"use client";

import type { HostClusterAddonKind } from "@aliturki/stackberth-common/constants";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const ADDRESS_PATTERN_RE =
  /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(-\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}|\/\d{1,2})$/;

// Kinds with a config form below. Keep in sync with AddonForm's dispatch.
export const NEEDS_INPUT: ReadonlySet<HostClusterAddonKind> = new Set([
  "cert-manager",
  "external-dns",
  "velero",
  "metallb",
]);

export function AddonForm({
  kind,
  pending,
  onSubmit,
}: {
  kind: HostClusterAddonKind;
  pending: boolean;
  onSubmit: (valuesOverride: Record<string, unknown>) => void;
}) {
  if (kind === "cert-manager")
    return <CertManagerForm pending={pending} onSubmit={onSubmit} />;
  if (kind === "external-dns")
    return <ExternalDnsForm pending={pending} onSubmit={onSubmit} />;
  if (kind === "velero")
    return <VeleroForm pending={pending} onSubmit={onSubmit} />;
  if (kind === "metallb")
    return <MetalLBForm pending={pending} onSubmit={onSubmit} />;
  return null;
}

function FormShell({
  pending,
  canSubmit,
  onSubmit,
  children,
}: {
  pending: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2.5">
      {children}
      <div className="flex justify-end">
        <Button
          size="sm"
          className="h-7"
          disabled={!canSubmit || pending}
          onClick={onSubmit}
        >
          {pending ? "Installing..." : "Install"}
        </Button>
      </div>
    </div>
  );
}

function CertManagerForm({
  pending,
  onSubmit,
}: {
  pending: boolean;
  onSubmit: (v: Record<string, unknown>) => void;
}) {
  const [acmeEmail, setAcmeEmail] = useState("");
  const valid = EMAIL_RE.test(acmeEmail);
  return (
    <FormShell
      pending={pending}
      canSubmit={valid}
      onSubmit={() => onSubmit({ acmeEmail })}
    >
      <div className="space-y-1.5">
        <Label htmlFor="acmeEmail" className="text-[12px]">
          Let's Encrypt account email
        </Label>
        <Input
          id="acmeEmail"
          type="email"
          autoComplete="email"
          placeholder="ops@example.com"
          value={acmeEmail}
          onChange={(e) => setAcmeEmail(e.target.value)}
          disabled={pending}
        />
        <p className="text-muted-foreground text-[11px]">
          Used to register the ACME account. Renewal notifications go here.
        </p>
      </div>
    </FormShell>
  );
}

function ExternalDnsForm({
  pending,
  onSubmit,
}: {
  pending: boolean;
  onSubmit: (v: Record<string, unknown>) => void;
}) {
  const [apiToken, setApiToken] = useState("");
  const valid = apiToken.trim().length > 0;
  return (
    <FormShell
      pending={pending}
      canSubmit={valid}
      onSubmit={() => onSubmit({ apiToken })}
    >
      <div className="space-y-1.5">
        <Label htmlFor="cfApiToken" className="text-[12px]">
          Cloudflare API token
        </Label>
        <Input
          id="cfApiToken"
          type="password"
          autoComplete="off"
          placeholder="cf_xxx..."
          value={apiToken}
          onChange={(e) => setApiToken(e.target.value)}
          disabled={pending}
        />
        <p className="text-muted-foreground text-[11px]">
          Needs Zone:Read + DNS:Edit on every zone external-dns should manage.
          Stored only as a Secret inside the target cluster.
        </p>
      </div>
    </FormShell>
  );
}

function VeleroForm({
  pending,
  onSubmit,
}: {
  pending: boolean;
  onSubmit: (v: Record<string, unknown>) => void;
}) {
  const [s, setS] = useState({
    bucket: "",
    region: "",
    endpoint: "",
    accessKeyId: "",
    secretAccessKey: "",
  });
  const valid =
    s.bucket.trim().length > 0 &&
    s.region.trim().length > 0 &&
    s.accessKeyId.trim().length > 0 &&
    s.secretAccessKey.trim().length > 0;
  const submit = () => {
    const v: Record<string, unknown> = {
      bucket: s.bucket.trim(),
      region: s.region.trim(),
      accessKeyId: s.accessKeyId,
      secretAccessKey: s.secretAccessKey,
    };
    if (s.endpoint.trim()) v.endpoint = s.endpoint.trim();
    onSubmit(v);
  };
  return (
    <FormShell pending={pending} canSubmit={valid} onSubmit={submit}>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="veleroBucket" className="text-[12px]">
            S3 bucket
          </Label>
          <Input
            id="veleroBucket"
            placeholder="my-velero-backups"
            value={s.bucket}
            onChange={(e) => setS((v) => ({ ...v, bucket: e.target.value }))}
            disabled={pending}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="veleroRegion" className="text-[12px]">
            Region
          </Label>
          <Input
            id="veleroRegion"
            placeholder="us-east-1"
            value={s.region}
            onChange={(e) => setS((v) => ({ ...v, region: e.target.value }))}
            disabled={pending}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="veleroEndpoint" className="text-[12px]">
          S3 endpoint (optional)
        </Label>
        <Input
          id="veleroEndpoint"
          placeholder="https://fsn1.your-objectstorage.com"
          value={s.endpoint}
          onChange={(e) => setS((v) => ({ ...v, endpoint: e.target.value }))}
          disabled={pending}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="veleroAk" className="text-[12px]">
            Access key ID
          </Label>
          <Input
            id="veleroAk"
            type="password"
            autoComplete="off"
            value={s.accessKeyId}
            onChange={(e) =>
              setS((v) => ({ ...v, accessKeyId: e.target.value }))
            }
            disabled={pending}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="veleroSk" className="text-[12px]">
            Secret access key
          </Label>
          <Input
            id="veleroSk"
            type="password"
            autoComplete="off"
            value={s.secretAccessKey}
            onChange={(e) =>
              setS((v) => ({ ...v, secretAccessKey: e.target.value }))
            }
            disabled={pending}
          />
        </div>
      </div>
      <p className="text-muted-foreground text-[11px]">
        Credentials are written only as a Secret in the target cluster; never
        persisted in the console DB.
      </p>
    </FormShell>
  );
}

function MetalLBForm({
  pending,
  onSubmit,
}: {
  pending: boolean;
  onSubmit: (v: Record<string, unknown>) => void;
}) {
  const [addressRange, setAddressRange] = useState("");
  const valid = ADDRESS_PATTERN_RE.test(addressRange.trim());
  return (
    <FormShell
      pending={pending}
      canSubmit={valid}
      onSubmit={() => onSubmit({ addressRange: addressRange.trim() })}
    >
      <div className="space-y-1.5">
        <Label htmlFor="metallbRange" className="text-[12px]">
          IP address range
        </Label>
        <Input
          id="metallbRange"
          placeholder="10.0.0.240-10.0.0.250"
          value={addressRange}
          onChange={(e) => setAddressRange(e.target.value)}
          disabled={pending}
        />
        <p className="text-muted-foreground text-[11px]">
          Range or CIDR MetalLB assigns to LoadBalancer Services. Must be
          reachable on the node L2 segment.
        </p>
      </div>
    </FormShell>
  );
}
