// Scheduled downscale synthesis for kube-green. A non-production environment
// with a sleep schedule gets one SleepInfo in its namespace; the kube-green
// operator suspends the namespace's Deployments at sleepAt and restores them at
// wakeUpAt on the given weekdays. Peer to the KEDA scale-to-zero path
// (http-scaled-object.ts): that one is demand-driven, this one is time-driven.
//
// Pure function: no DB, no K8s API. Caller applies the result.

import {
  SLEEP_SCHEDULE,
  type SleepSchedule,
} from "@aliturki/stackberth-common/constants";

const MANAGED_BY = "stackberth-console";

// One SleepInfo per namespace, at a stable name, so a schedule change SSAs the
// same object and switching to "off" deletes exactly this one.
export const SLEEP_INFO_NAME = "stackberth-scheduled-sleep";

const SLEEP_AT = "20:00";
const WAKE_UP_AT = "08:00";
const TIME_ZONE = "UTC";

// weekdays gate the whole SleepInfo (both sleepAt and wakeUpAt fire only on
// these days):
//   "*"   -> every day: asleep 20:00-08:00, awake in the daytime incl. weekends.
//   "1-5" -> Mon-Fri only: no weekend wake trigger fires, so the namespace
//            stays asleep from Friday 20:00 until Monday 08:00 (nights + full
//            weekend).
const WEEKDAYS_BY_SCHEDULE: Record<Exclude<SleepSchedule, "off">, string> = {
  nights: "*",
  "nights-weekends": "1-5",
};

type SleepInfo = {
  apiVersion: "kube-green.com/v1alpha1";
  kind: "SleepInfo";
  metadata: {
    name: string;
    namespace: string;
    labels: Record<string, string>;
  };
  spec: {
    weekdays: string;
    sleepAt: string;
    wakeUpAt: string;
    timeZone: string;
    // Suspend Deployments only. StatefulSets (managed databases) and CronJobs
    // are left running - sleeping a dev database is higher-risk and lower-value
    // than sleeping the app pods, so it stays out of the first cut.
    suspendDeployments: boolean;
  };
};

export function synthesizeSleepInfo(
  namespace: string,
  schedule: SleepSchedule,
): SleepInfo | null {
  if (schedule === SLEEP_SCHEDULE.off) return null;
  return {
    apiVersion: "kube-green.com/v1alpha1",
    kind: "SleepInfo",
    metadata: {
      name: SLEEP_INFO_NAME,
      namespace,
      labels: { "app.kubernetes.io/managed-by": MANAGED_BY },
    },
    spec: {
      weekdays: WEEKDAYS_BY_SCHEDULE[schedule],
      sleepAt: SLEEP_AT,
      wakeUpAt: WAKE_UP_AT,
      timeZone: TIME_ZONE,
      suspendDeployments: true,
    },
  };
}
