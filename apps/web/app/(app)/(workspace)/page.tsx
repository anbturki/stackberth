import { Box } from "lucide-react";
import { headers } from "next/headers";
import { EmptyState } from "@/components/page/empty-state";
import { PageHeader } from "@/components/page/page-header";
import { NewProjectButton } from "@/features/projects";
import { listProjects } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { AppsList } from "./apps-list";
import { OnboardingBanner } from "./onboarding-banner";

export default async function AppsPage() {
  const reqHeaders = await headers();

  const { data, error } = await listProjects({ headers: reqHeaders });
  const apps = data ?? [];

  const showOnboarding = apps.length === 0 && !error;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            Apps
            {apps.length > 0 && (
              <span className="bg-secondary text-muted-foreground rounded-full border px-2 font-mono text-[12px] font-medium">
                {apps.length}
              </span>
            )}
          </span>
        }
        actions={<NewProjectButton />}
      />
      {showOnboarding && <OnboardingBanner />}
      {error ? (
        <p className="text-destructive text-sm">
          failed to load apps: {extractApiError(error)}
        </p>
      ) : apps.length === 0 ? (
        <EmptyState
          icon={Box}
          title="No apps yet"
          description="Upload source or connect a repo to deploy your first app."
        />
      ) : (
        <AppsList apps={apps} />
      )}
    </div>
  );
}
