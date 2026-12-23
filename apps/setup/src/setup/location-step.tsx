import type { HttpsMode, Placement } from "stackberth/settings";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { Choice } from "./choice";
import { TextField } from "./field-list";
import type { FieldSpec } from "./fields";
import type { StepProps } from "./step-props";

const PLACEMENT_OPTIONS: readonly {
  value: Placement;
  label: string;
  description: string;
}[] = [
  {
    value: "local",
    label: "Just this computer",
    description:
      "To look around. Runs at localhost:3600. Other servers cannot reach it, so you cannot run apps yet.",
  },
  {
    value: "domain",
    label: "A domain",
    description:
      "For real use, on a machine with a public address. You can add servers and run apps.",
  },
];

const HTTPS_OPTIONS: readonly {
  value: HttpsMode;
  label: string;
  description: string;
}[] = [
  {
    value: "automatic",
    label: "Set up HTTPS for me",
    description: "Needs ports 80 and 443 of this machine free and open.",
  },
  {
    value: "own-proxy",
    label: "I have my own proxy",
    description: "Send the domain to 127.0.0.1:3600 on this machine.",
  },
];

const DOMAIN_FIELD: FieldSpec = {
  name: "domain",
  label: "Domain of the console",
  hint: "Point its DNS record to this machine first.",
  placeholder: "cloud.example.com",
};

export function LocationStep({ draft, errors, onChange }: StepProps) {
  return (
    <>
      <Choice
        label="Location"
        value={draft.placement}
        options={PLACEMENT_OPTIONS}
        onChange={(placement) => onChange({ placement })}
      />
      {draft.placement === "domain" && (
        <>
          <TextField
            field={DOMAIN_FIELD}
            value={draft.domain}
            error={errors.domain}
            onChange={(domain) => onChange({ domain })}
          />
          <FieldSet>
            <FieldLegend variant="label">HTTPS</FieldLegend>
            <Choice
              label="HTTPS"
              value={draft.https}
              options={HTTPS_OPTIONS}
              onChange={(https) => onChange({ https })}
            />
          </FieldSet>
        </>
      )}
    </>
  );
}
