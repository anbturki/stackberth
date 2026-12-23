import { headers } from "next/headers";
import { PageHeader } from "@/components/page/page-header";
import { RequestLimitIncrease, UsageView } from "@/features/usage";
import { getWorkspaceUsage } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

function resetLabel(resetsAt: string): string {
  return new Date(resetsAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default async function UsagePage() {
  const reqHeaders = await headers();
  const { data, error } = await getWorkspaceUsage({ headers: reqHeaders });

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        <PageHeader title="Usage" />
        <p className="text-destructive text-sm">
          failed to load usage: {extractApiError(error)}
        </p>
      </div>
    );
  }

  const subtitle = data.window
    ? `Metering and limits · resets ${resetLabel(data.window.resetsAt)}`
    : "Metering and limits";

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        title="Usage"
        description={subtitle}
        actions={<RequestLimitIncrease meters={data.meters} />}
      />
      <UsageView initialData={data} />
    </div>
  );
}
