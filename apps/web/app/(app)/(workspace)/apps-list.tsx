import type { ListProjects } from "@/lib/api-client";
import { AppRow } from "./app-row";

type App = NonNullable<ListProjects>[number];

export function AppsList({ apps }: { apps: App[] }) {
  return (
    <div className="bg-card flex flex-col border">
      {apps.map((app) => (
        <AppRow key={app.id} app={app} />
      ))}
    </div>
  );
}
