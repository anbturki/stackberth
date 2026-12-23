"use client";

import { archiveFormatFromFileName } from "@aliturki/stackberth-common/schemas";
import { useCallback, useState } from "react";
import {
  confirmSourceUpload,
  inspectSourceUpload,
  requestSourceUpload,
} from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import type { UploadedSource } from "../types";

export type UploadPhase = "idle" | "uploading" | "verifying" | "done" | "error";

// PUT the file straight to storage via the presigned URL. XHR (not fetch)
// for upload progress events. Resolves on 2xx, rejects otherwise.
function putWithProgress(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("upload network error"));
    xhr.send(file);
  });
}

export function useArchiveUpload() {
  const [phase, setPhase] = useState<UploadPhase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setPhase("idle");
    setProgress(0);
    setError(null);
  }, []);

  const upload = useCallback(
    async (file: File): Promise<UploadedSource | null> => {
      setError(null);
      setProgress(0);
      if (!archiveFormatFromFileName(file.name)) {
        setError("Upload a .tar.gz or .zip archive.");
        setPhase("error");
        return null;
      }
      setPhase("uploading");
      try {
        const req = await requestSourceUpload({ fileName: file.name });
        if (req.error || !req.data) {
          setError(extractApiError(req.error));
          setPhase("error");
          return null;
        }
        const { url, key, headers } = req.data;
        await putWithProgress(url, file, headers, setProgress);

        setPhase("verifying");
        const confirmed = await confirmSourceUpload({ key });
        if (confirmed.error || !confirmed.data) {
          setError(extractApiError(confirmed.error));
          setPhase("error");
          return null;
        }
        // Inspect the archive while still "verifying" so the configure
        // screen opens with the detection ready (Dockerfile path + port).
        const inspected = await inspectSourceUpload({ key });
        setPhase("done");
        return {
          key,
          fileName: file.name,
          sizeBytes: confirmed.data.sizeBytes,
          detection: inspected.error ? null : (inspected.data ?? null),
        };
      } catch {
        setError("Upload failed. Check your connection and try again.");
        setPhase("error");
        return null;
      }
    },
    [],
  );

  return { phase, progress, error, upload, reset };
}
