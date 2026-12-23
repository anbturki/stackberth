import {
  SOURCE_KIND,
  type SourceKind,
} from "@aliturki/stackberth-common/schemas";
import { Package } from "lucide-react";

export function isUploadSource(kind: SourceKind): boolean {
  return kind === SOURCE_KIND.UPLOAD;
}

// Inline origin label for upload-sourced apps. The archive key/filename is
// server-only (never wired to the client), so there is no per-version name
// to show - only that the source is an uploaded archive.
export function UploadSourceLabel() {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Package className="size-3 shrink-0" />
      Uploaded source
    </span>
  );
}
