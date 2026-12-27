import { useState } from "react";
import type { HttpsMode, Placement } from "stackberth/settings";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { Choice } from "./choice";
import { FieldList, TextField } from "./field-list";
import { APP_FIELDS, type FieldOption, type FieldSpec } from "./fields";
import type { StepProps } from "./step-props";

const placementOptions = (port: string): readonly FieldOption<Placement>[] => [
  {
    value: "local",
    label: "Just this computer",
    description: `To look around. Runs at localhost:${port}. Other servers cannot reach it, so you cannot run apps yet.`,
  },
  {
    value: "domain",
    label: "A domain",
    description:
      "For real use, on a machine with a public address. You can add servers and run apps.",
  },
];

const httpsOptions = (port: string): readonly FieldOption<HttpsMode>[] => [
  {
    value: "automatic",
    label: "Set up HTTPS for me",
    description: "Needs ports 80 and 443 of this machine free and open.",
  },
  {
    value: "own-proxy",
    label: "I have my own proxy",
    description: `Send the domain to 127.0.0.1:${port} on this machine.`,
  },
];

const DOMAIN_FIELD: FieldSpec = {
  name: "domain",
  label: "Domain of the console",
  hint: "Point its DNS record to this machine first.",
  placeholder: "cloud.example.com",
};

export function LocationStep({ draft, errors, onChange }: StepProps) {
  const [isAppOpen, setIsAppOpen] = useState(false);
  const port = draft.app.port ?? "";
  const hasAppError = APP_FIELDS.some(({ name }) => errors[`app.${name}`]);
  return (
    <>
      <Choice
        label="Location"
        value={draft.placement}
        options={placementOptions(port)}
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
              options={httpsOptions(port)}
              onChange={(https) => onChange({ https })}
            />
          </FieldSet>
        </>
      )}
      <details
        open={isAppOpen || hasAppError}
        onToggle={(event) => setIsAppOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-sm font-medium">
          Name, port and image source
        </summary>
        <div className="pt-5">
          <FieldList
            fields={APP_FIELDS}
            values={draft.app}
            errors={errors}
            errorPrefix="app."
            onChange={(app) => onChange({ app })}
          />
        </div>
      </details>
    </>
  );
}
