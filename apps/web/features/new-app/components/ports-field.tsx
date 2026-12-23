"use client";

import {
  NETWORK_SCOPES,
  type NetworkScope,
} from "@aliturki/stackberth-common/schemas";
import { FormField } from "@/components/form/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NETWORK_SCOPE_OPTIONS } from "@/features/services";

interface Props {
  port: number;
  networkScope: NetworkScope;
  onChange: (patch: { port?: number; networkScope?: NetworkScope }) => void;
}

const SCOPE_HINT: Record<NetworkScope, string> = {
  [NETWORK_SCOPES.PUBLIC]: "Reachable at a public HTTPS hostname.",
  [NETWORK_SCOPES.PROJECT]: "Reachable only from apps in this project.",
  [NETWORK_SCOPES.WORKSPACE]:
    "Reachable from anything in your workspace. Not exposed publicly.",
};

// Single port row: the container port (seeded from the Dockerfile EXPOSE) plus
// the network-scope selector. HTTP is the only protocol a web service ingress
// serves today, so it's a fixed label not a choice.
export function PortsField({ port, networkScope, onChange }: Props) {
  return (
    <FormField
      label="Port"
      htmlFor="service-port"
      action={
        <span className="text-muted-foreground text-[11px] font-normal">
          what the app listens on
        </span>
      }
      hint={SCOPE_HINT[networkScope]}
    >
      <div className="flex items-center gap-2">
        <Input
          id="service-port"
          type="number"
          min={1}
          max={65535}
          value={port}
          onChange={(e) => onChange({ port: e.target.valueAsNumber || 0 })}
          className="w-24 font-mono"
        />
        <span className="bg-secondary text-muted-foreground inline-flex h-7 items-center rounded-md border px-2.5 text-[12px] font-medium">
          HTTP
        </span>
        <Select
          value={networkScope}
          onValueChange={(v) => onChange({ networkScope: v as NetworkScope })}
        >
          <SelectTrigger size="sm" className="w-[160px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {NETWORK_SCOPE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </FormField>
  );
}
