"use client";

import {
  SERVICE_CUSTOM_DOMAIN_STATUS,
  type ServiceCustomDomainStatus,
} from "@aliturki/stackberth-common/constants";
import { tenantCustomDomainSchema } from "@aliturki/stackberth-common/schemas";
import { ExternalLink, Globe } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CopyButton } from "@/components/copy-button";
import { FormError } from "@/components/forms/form-error";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { useZodForm } from "@/lib/forms/use-zod-form";
import type { CustomDomainDnsRecord } from "../api";
import {
  useAttachCustomDomain,
  useRemoveCustomDomain,
} from "../hooks/use-custom-domain";
import { useCustomDomainStatus } from "../hooks/use-custom-domain-status";
import { CustomDomainStatusPill } from "./custom-domain-status-pill";
import { DnsRecordCard } from "./dns-record-card";

// Card-local guidance copy, keyed on the shared status const. Product-neutral:
// no provider, certificate, or routing internals reach this tenant surface.
const CUSTOM_DOMAIN_GUIDANCE: Record<ServiceCustomDomainStatus, string> = {
  [SERVICE_CUSTOM_DOMAIN_STATUS.PENDING_DNS]:
    "Add these records where you manage your domain. We verify them and start serving traffic automatically.",
  [SERVICE_CUSTOM_DOMAIN_STATUS.VERIFYING]:
    "We're verifying your records. This can take a few minutes - keep the records in place.",
  [SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE]:
    "This domain is live and serving traffic over HTTPS.",
  [SERVICE_CUSTOM_DOMAIN_STATUS.ERROR]:
    "Check the records where you manage your domain, then try again.",
};

export function CustomDomainCard({
  serviceId,
  customDomain,
  customDomainStatus,
}: {
  serviceId: string;
  customDomain: string | null;
  customDomainStatus: ServiceCustomDomainStatus | null;
}) {
  return (
    <div className="card card-pad">
      <div className="mb-2 text-[12.5px] font-semibold">Custom domain</div>
      {customDomain ? (
        <AttachedDomain
          serviceId={serviceId}
          customDomain={customDomain}
          initialStatus={customDomainStatus}
        />
      ) : (
        <AttachDomainForm serviceId={serviceId} />
      )}
    </div>
  );
}

function AttachedDomain({
  serviceId,
  customDomain,
  initialStatus,
}: {
  serviceId: string;
  customDomain: string;
  initialStatus: ServiceCustomDomainStatus | null;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const remove = useRemoveCustomDomain(serviceId);
  const statusQuery = useCustomDomainStatus(serviceId, true);
  const status = statusQuery.data?.status ?? initialStatus;
  const records = statusQuery.data?.records ?? [];

  if (editing) {
    return (
      <AttachDomainForm
        serviceId={serviceId}
        defaultValue={customDomain}
        onDone={() => setEditing(false)}
      />
    );
  }

  function onRemove() {
    remove.mutate(undefined, {
      onSuccess: () => {
        toast.success("Custom domain removed");
        setConfirmOpen(false);
      },
      onError: (e) => toast.error(e.message),
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="copyfield min-w-0 flex-1">
          <Globe className="h-3 w-3 shrink-0" />
          <span className="mono min-w-0 flex-1 truncate">{customDomain}</span>
          <CopyButton text={customDomain} iconOnly />
        </div>
        {status ? <CustomDomainStatusPill status={status} /> : null}
      </div>

      {status ? (
        <DomainGuidance
          status={status}
          domain={customDomain}
          records={records}
        />
      ) : null}

      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setEditing(true)}
        >
          Change
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="text-destructive"
          onClick={() => setConfirmOpen(true)}
        >
          Remove
        </Button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Remove custom domain?"
        description={`${customDomain} will stop serving this app.`}
        confirmLabel="Remove"
        variant="destructive"
        pending={remove.isPending}
        onConfirm={onRemove}
      />
    </div>
  );
}

function DomainGuidance({
  status,
  domain,
  records,
}: {
  status: ServiceCustomDomainStatus;
  domain: string;
  records: CustomDomainDnsRecord[];
}) {
  if (status === SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE) {
    return <LiveDomain domain={domain} />;
  }
  return (
    <div className="flex flex-col gap-2.5">
      <p className="subtle text-[11.5px]">{CUSTOM_DOMAIN_GUIDANCE[status]}</p>
      <DomainRecords records={records} />
    </div>
  );
}

function DomainRecords({ records }: { records: CustomDomainDnsRecord[] }) {
  if (records.length === 0) {
    return <p className="subtle text-[11.5px]">Preparing your records...</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      {records.map((record) => (
        <DnsRecordCard key={`${record.type}:${record.name}`} record={record} />
      ))}
    </div>
  );
}

function LiveDomain({ domain }: { domain: string }) {
  const url = `https://${domain}`;
  return (
    <div className="copyfield">
      <Globe className="text-ok h-3 w-3 shrink-0" />
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="mono hover:text-primary min-w-0 flex-1 truncate"
      >
        {domain}
      </a>
      <CopyButton text={url} iconOnly />
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-muted-foreground hover:text-foreground shrink-0"
        aria-label="Open in new tab"
      >
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}

const attachSchema = z.object({ customDomain: tenantCustomDomainSchema });
type AttachValues = z.infer<typeof attachSchema>;

function AttachDomainForm({
  serviceId,
  defaultValue,
  onDone,
}: {
  serviceId: string;
  defaultValue?: string;
  onDone?: () => void;
}) {
  const attach = useAttachCustomDomain(serviceId);
  const form = useZodForm(attachSchema, {
    defaultValues: { customDomain: defaultValue ?? "" },
  });

  function submit(values: AttachValues) {
    attach.mutate(values.customDomain, {
      onSuccess: () => {
        toast.success("Custom domain saved");
        onDone?.();
      },
      onError: (e) => form.setError("root", { message: e.message }),
    });
  }

  return (
    <form onSubmit={form.handleSubmit(submit)} className="space-y-2.5">
      <FormField
        type="text"
        label="Domain"
        placeholder="app.yourcompany.com"
        error={form.formState.errors.customDomain}
        {...form.register("customDomain")}
      />
      <p className="subtle text-[11.5px]">
        Enter a domain you own. After you add the records we show, it serves
        your app over HTTPS.
      </p>
      <FormError message={form.formState.errors.root?.message} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={attach.isPending}>
          {attach.isPending ? "Saving..." : "Save domain"}
        </Button>
        {onDone ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={attach.isPending}
            onClick={onDone}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
