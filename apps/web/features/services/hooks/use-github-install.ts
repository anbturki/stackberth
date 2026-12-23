"use client";

import { useState } from "react";
import { toast } from "sonner";
import { getOrgGithubInstallUrl } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

export function useGithubInstall(redirectPath: string) {
  const [connecting, setConnecting] = useState(false);

  async function start() {
    setConnecting(true);
    const res = await getOrgGithubInstallUrl({ redirectPath });
    if (res.error) {
      setConnecting(false);
      toast.error(extractApiError(res.error));
      return;
    }
    if (!res.data?.url) {
      setConnecting(false);
      toast.error("no install url returned");
      return;
    }
    window.location.href = res.data.url;
  }

  return { start, connecting };
}
