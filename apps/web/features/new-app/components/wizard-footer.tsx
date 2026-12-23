"use client";

import { Button } from "@/components/ui/button";

interface Props {
  canSubmit: boolean;
  onPrimary: () => void;
}

// Footer for the source step only: advance to configure once an upload is
// ready. The configure step renders its own Back/Deploy footer.
export function WizardFooter({ canSubmit, onPrimary }: Props) {
  return (
    <footer className="flex items-center justify-end border-t pt-4">
      <Button type="button" size="sm" onClick={onPrimary} disabled={!canSubmit}>
        Continue
      </Button>
    </footer>
  );
}
