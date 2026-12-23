import { CopyButton } from "@/components/copy-button";
import type { CustomDomainDnsRecord } from "../api";

// One record the customer adds where they manage their domain. Values are
// already product-neutral server-side; render them verbatim with copy.
export function DnsRecordCard({ record }: { record: CustomDomainDnsRecord }) {
  return (
    <div className="rounded border p-3">
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
        <RecordRow label="Type" value={record.type} />
        <RecordRow label="Name" value={record.name} />
        <RecordRow label="Value" value={record.value} />
      </div>
    </div>
  );
}

function RecordRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <span className="subtle self-center text-[11px] uppercase tracking-wide">
        {label}
      </span>
      <div className="flex min-w-0 items-center gap-2">
        <span className="mono min-w-0 flex-1 truncate text-[12px]">
          {value}
        </span>
        <CopyButton text={value} iconOnly />
      </div>
    </>
  );
}
