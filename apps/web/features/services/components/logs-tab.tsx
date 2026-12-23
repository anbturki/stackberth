"use client";

import { useInstanceStatus } from "../hooks/use-instance-status";
import { ActivityList, type InstanceSnapshot } from "./instance-status-card";
import { LiveLog } from "./live-log";

export function LogsTab({
  serviceId,
  serviceName,
}: {
  serviceId: string;
  serviceName: string;
}) {
  const { data } = useInstanceStatus(serviceId);
  const snap = (data as InstanceSnapshot | undefined) ?? null;
  const title = `logs · ${snap?.instanceId ?? serviceName}`;

  return (
    <div className="space-y-4">
      <LiveLog
        serviceId={serviceId}
        instanceKey={snap?.instanceId ?? "no-instance"}
        title={title}
      />
      {snap?.activity && snap.activity.length > 0 ? (
        <ActivityList activity={snap.activity} />
      ) : null}
    </div>
  );
}
