import { PLATFORM_BRAND_NAME } from "@aliturki/stackberth-common/constants";
import { Check, Rocket } from "lucide-react";
import { NewProjectButton } from "@/features/projects";
import { getTenantBrand } from "@/lib/tenant";

type Step = {
  done: boolean;
  label: string;
};

export async function OnboardingBanner() {
  const brand = await getTenantBrand();
  const platform = brand?.displayName ?? PLATFORM_BRAND_NAME;
  const steps: Step[] = [
    { done: false, label: "Create your first app" },
    { done: false, label: "Upload source and deploy" },
  ];

  return (
    <div className="border-primary/30 from-primary/5 mb-6 grid grid-cols-1 overflow-hidden rounded-xl border bg-gradient-to-b to-transparent md:grid-cols-[1.1fr_0.9fr]">
      <div className="p-6">
        <div className="bg-primary/10 text-primary border-primary/20 mb-3 flex h-8 w-8 items-center justify-center rounded-md border">
          <Rocket className="h-4 w-4" />
        </div>
        <h2 className="text-[17px] font-[640] tracking-tight">
          Get your first app live
        </h2>
        <p className="text-muted-foreground mt-1 max-w-[360px] text-[12.5px] leading-relaxed">
          Upload source and {platform} handles the build, networking, and TLS.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <NewProjectButton label="Create app" />
        </div>
      </div>
      <div className="border-border/60 flex flex-col border-l">
        {steps.map((step, i) => (
          <div
            key={step.label}
            className="border-border/60 flex items-center gap-3 border-b px-5 py-3 last:border-b-0"
          >
            <span
              className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                step.done
                  ? "bg-[var(--ok)] text-white border-[var(--ok)] border"
                  : "border-border text-muted-foreground border"
              }`}
            >
              {step.done ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            <span
              className={`text-[12.5px] ${step.done ? "text-muted-foreground" : ""}`}
            >
              {step.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
