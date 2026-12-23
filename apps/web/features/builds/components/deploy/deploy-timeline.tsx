import {
  type BuildStep,
  SOURCE_KIND,
  type SourceKind,
} from "@aliturki/stackberth-common/schemas";
import { DeployStepRow } from "./deploy-step-row";

export function DeployTimeline({
  steps,
  sourceKind = SOURCE_KIND.GIT,
  activeOrdinal,
}: {
  steps: BuildStep[];
  sourceKind?: SourceKind;
  activeOrdinal: number | null;
}) {
  return (
    <div className="flex flex-col">
      {steps.map((step, i) => (
        <DeployStepRow
          key={step.id}
          step={step}
          sourceKind={sourceKind}
          current={step.ordinal === activeOrdinal}
          last={i === steps.length - 1}
        />
      ))}
    </div>
  );
}
