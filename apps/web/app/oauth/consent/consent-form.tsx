"use client";

import { redirectUriSchema } from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { authClient } from "@/lib/auth-client";

type Workspace = { id: string; name: string };

export function ConsentForm({
  consentCode,
  workspaces,
  selectedWorkspaceId,
}: {
  consentCode: string;
  workspaces: Workspace[];
  selectedWorkspaceId: string | null;
}) {
  const [workspaceId, setWorkspaceId] = useState(
    selectedWorkspaceId ?? workspaces[0]?.id ?? "",
  );
  const [submitting, setSubmitting] = useState(false);

  async function answer(accept: boolean) {
    const { data, error } = await authClient.$fetch<{ redirectURI: string }>(
      "/oauth2/consent",
      { method: "POST", body: { accept, consent_code: consentCode } },
    );
    if (error) {
      toast.error(error.message ?? "This request has expired. Start again.");
      setSubmitting(false);
      return;
    }
    const redirect = redirectUriSchema.safeParse(data.redirectURI);
    if (!redirect.success) {
      toast.error("This application sent an unsafe return address.");
      setSubmitting(false);
      return;
    }
    window.location.assign(redirect.data);
  }

  async function onAllow() {
    setSubmitting(true);
    const { error } = await api.api.mcp.workspace.post({
      organizationId: workspaceId,
    });
    if (error) {
      toast.error(extractApiError(error));
      setSubmitting(false);
      return;
    }
    await answer(true);
  }

  async function onDeny() {
    setSubmitting(true);
    await answer(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="workspace">Workspace</Label>
        <Select value={workspaceId} onValueChange={setWorkspaceId}>
          <SelectTrigger id="workspace" className="w-full">
            <SelectValue placeholder="Choose a workspace" />
          </SelectTrigger>
          <SelectContent>
            {workspaces.map((workspace) => (
              <SelectItem key={workspace.id} value={workspace.id}>
                {workspace.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          disabled={submitting || !workspaceId}
          onClick={onAllow}
        >
          Allow
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={submitting}
          onClick={onDeny}
        >
          Deny
        </Button>
      </div>
    </div>
  );
}
