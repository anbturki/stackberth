import {
  SERVICE_BUILDER,
  type Service,
  SOURCE_KIND,
} from "@aliturki/stackberth-common/schemas";
import { SectionHeader } from "@/components/page/section";
import { ArchiveServiceButton } from "./service-archive-button";
import { ServiceBuildSettingsCard } from "./service-build-settings-card";
import { DeleteServiceButton } from "./service-delete-button";
import { ServiceScaleToZeroCard } from "./service-scale-to-zero-card";
import { ServiceSourceCard } from "./service-source-card";
import { ServiceVisibilityCard } from "./service-visibility-card";

export function ServiceSettingsTab({ service }: { service: Service }) {
  // dockerfilePath/buildContext/port only drive a git + Dockerfile build;
  // prebuilt-image and uploaded-archive apps don't expose these knobs.
  const showBuildSettings =
    service.sourceKind === SOURCE_KIND.GIT &&
    service.builder === SERVICE_BUILDER.DOCKERFILE;
  return (
    <div className="flex flex-col gap-[18px]">
      <ServiceSourceCard service={service} />
      {showBuildSettings ? (
        <ServiceBuildSettingsCard service={service} />
      ) : null}
      <ServiceVisibilityCard service={service} />
      <ServiceScaleToZeroCard service={service} />

      <section>
        <SectionHeader title="Danger zone" />
        <div className="card divide-border/60 flex flex-col divide-y">
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold">Archive this app</p>
              <p className="text-muted-foreground text-[12px]">
                Hides it from your workspace and stops new deploys. The running
                deployment keeps serving.
              </p>
            </div>
            <ArchiveServiceButton id={service.id} />
          </div>
          <div className="border-destructive/30 flex items-center justify-between gap-4 border-l-2 p-4">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold">Delete this app</p>
              <p className="text-muted-foreground text-[12px]">
                Permanently removes the app, its deployments, and its build
                history. This can't be undone.
              </p>
            </div>
            <DeleteServiceButton id={service.id} />
          </div>
        </div>
      </section>
    </div>
  );
}
