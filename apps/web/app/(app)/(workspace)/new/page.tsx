import { ArrowRight, FolderOpen } from "lucide-react";
import Link from "next/link";

const KINDS = [
  {
    href: "/new/app",
    title: "App",
    subtitle: "Deploy from source or a Docker image",
    icon: FolderOpen,
  },
] as const;

export default function NewPickerRoute() {
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 py-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-[20px] font-semibold tracking-tight">
          What do you want to create?
        </h1>
        <p className="text-muted-foreground text-[12.5px]">
          Pick a resource. More kinds (databases, storage) land as they ship.
        </p>
      </header>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {KINDS.map((kind) => {
          const Icon = kind.icon;
          return (
            <Link
              key={kind.href}
              href={kind.href}
              className="bg-card hover:border-primary/40 hover:bg-accent group flex items-center gap-3 rounded-md border px-3 py-3 transition-colors"
            >
              <span className="bg-secondary text-muted-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-md border">
                <Icon className="size-4" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[13px] font-semibold">{kind.title}</span>
                <span className="text-muted-foreground text-[11.5px] leading-snug">
                  {kind.subtitle}
                </span>
              </span>
              <ArrowRight className="text-muted-foreground size-3.5 shrink-0" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
