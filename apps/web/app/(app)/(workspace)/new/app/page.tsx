import { Suspense } from "react";
import { NewAppPage } from "@/features/new-app";

export default function NewAppRoute() {
  return (
    <Suspense>
      <NewAppPage />
    </Suspense>
  );
}
