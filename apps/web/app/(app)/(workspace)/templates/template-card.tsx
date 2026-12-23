import { Boxes } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Template } from "@/features/projects";
import type { ListProjectOptions } from "@/lib/api-client";
import { AddVersionDialog } from "./add-version-dialog";
import { InstallTemplateDialog } from "./install-template-dialog";

type Project = NonNullable<ListProjectOptions>[number];

export function TemplateCard({
  template,
  projects,
}: {
  template: Template;
  projects: Project[];
}) {
  const isBuiltin = template.organizationId === null;
  return (
    <article className="bg-card flex flex-col overflow-hidden rounded-lg border">
      <div className="flex items-start gap-3 p-3.5">
        <div className="bg-secondary border-border text-muted-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-md border">
          <Boxes className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[13px] font-semibold tracking-[-0.005em]">
              {template.displayName}
            </h3>
          </div>
          <p className="text-muted-foreground mt-0.5 truncate font-mono text-[11px]">
            {template.slug}
          </p>
        </div>
      </div>
      {template.description && (
        <p className="text-muted-foreground line-clamp-2 px-3.5 pb-3 text-[12px] leading-relaxed">
          {template.description}
        </p>
      )}
      <div className="bg-secondary/40 border-border/60 mt-auto flex items-center gap-2 border-t px-3.5 py-2">
        <AuthorChip isBuiltin={isBuiltin} />
        {template.visibility === "public" && !isBuiltin && (
          <Badge variant="outline" className="text-[10px]">
            public
          </Badge>
        )}
        <div className="flex-1" />
        {!isBuiltin && (
          <AddVersionDialog
            templateId={template.id}
            templateSlug={template.slug}
          />
        )}
        <InstallTemplateDialog
          templateId={template.id}
          templateSlug={template.slug}
          projects={projects}
        />
      </div>
    </article>
  );
}

function AuthorChip({ isBuiltin }: { isBuiltin: boolean }) {
  if (isBuiltin) {
    return (
      <span className="bg-primary/10 text-primary border-primary/20 inline-flex h-[18px] items-center rounded-full border px-1.5 font-mono text-[10px] font-medium">
        Stackberth
      </span>
    );
  }
  return (
    <span className="text-muted-foreground bg-secondary border-border inline-flex h-[18px] items-center rounded-full border px-1.5 text-[10px]">
      by your org
    </span>
  );
}
