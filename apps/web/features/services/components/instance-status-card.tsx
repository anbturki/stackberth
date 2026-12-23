"use client";

import type { InstancePhase } from "@aliturki/stackberth-common/constants";

export type InstanceActivity = {
  at: string | null;
  summary: string;
};

export type InstanceSnapshot = {
  status: "no-instance" | "found";
  instanceId?: string;
  phase?: InstancePhase;
  ready?: boolean;
  restarts?: number;
  reason?: string;
  activity?: InstanceActivity[];
};

export function ActivityList({ activity }: { activity: InstanceActivity[] }) {
  return (
    <details className="border-border bg-muted/30 rounded border p-2">
      <summary className="cursor-pointer text-xs font-medium select-none">
        Recent activity ({activity.length})
      </summary>
      <ul className="mt-2 space-y-1 text-[11px]">
        {activity
          .slice()
          .reverse()
          .map((a) => (
            <li
              key={`${a.at ?? ""}:${a.summary}`}
              className="text-warn flex gap-2"
            >
              <span className="text-muted-foreground min-w-[130px] font-mono">
                {a.at ? new Date(a.at).toLocaleTimeString() : "-"}
              </span>
              <span>{a.summary}</span>
            </li>
          ))}
      </ul>
    </details>
  );
}
