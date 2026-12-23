import type { Service } from "@aliturki/stackberth-common/schemas";
import { FileText, FolderGit2, GitBranch, Package } from "lucide-react";
import { isUploadSource } from "../source-ref";

export function ServiceSourceCard({ service }: { service: Service }) {
  const upload = isUploadSource(service.sourceKind);
  return (
    <div className="card card-pad">
      <div className="mb-2.5 text-[12.5px] font-semibold">Source</div>
      <div className="kv">
        {upload ? (
          <div className="kv-row">
            <span className="kv-k">
              <Package className="size-3.5" />
              Source
            </span>
            <span className="kv-v">Uploaded archive - no Git connection</span>
          </div>
        ) : (
          <>
            <div className="kv-row">
              <span className="kv-k">
                <FolderGit2 className="size-3.5" />
                Repository
              </span>
              <span className="kv-v mono">
                {service.repoFullName ?? "Not connected"}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-k">
                <GitBranch className="size-3.5" />
                Branch
              </span>
              <span className="kv-v">
                <span className="code-chip">{service.defaultBranch}</span>
              </span>
            </div>
          </>
        )}
        <div className="kv-row">
          <span className="kv-k">
            <FileText className="size-3.5" />
            Dockerfile
          </span>
          <span className="kv-v mono">{service.dockerfilePath}</span>
        </div>
      </div>
    </div>
  );
}
