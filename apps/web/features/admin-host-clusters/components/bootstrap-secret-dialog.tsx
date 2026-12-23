"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CreatedSecretPanel } from "./created-secret-panel";

// Owns the post-bootstrap secret dialog at a stable mount point (page level),
// so the trigger button can unmount when the row state flips ready/active
// without taking the dialog with it. Secret is held in React state only
// until the operator confirms via CreatedSecretPanel; cleared on
// unmount or route change so an idle tab doesn't keep it in memory.
type SecretPayload = {
  clusterId: string;
  clusterSlug: string;
  secret: string;
};

const ShowSecretCtx = createContext<((p: SecretPayload) => void) | null>(null);

export function useShowBootstrapSecret() {
  const fn = useContext(ShowSecretCtx);
  if (!fn) {
    throw new Error(
      "useShowBootstrapSecret must be used inside BootstrapSecretDialogProvider",
    );
  }
  return fn;
}

export function BootstrapSecretDialogProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [payload, setPayload] = useState<SecretPayload | null>(null);

  const close = useCallback(() => {
    setPayload(null);
    router.refresh();
  }, [router]);

  const show = useMemo(() => (next: SecretPayload) => setPayload(next), []);

  // Drop the secret from memory if the operator navigates away or the
  // provider unmounts without confirming via CreatedSecretPanel. The
  // pathname read inside the effect anchors it to route-change reruns.
  useEffect(() => {
    void pathname;
    return () => setPayload(null);
  }, [pathname]);

  return (
    <ShowSecretCtx.Provider value={show}>
      {children}
      <Dialog
        open={payload !== null}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <DialogContent
          className="sm:max-w-2xl"
          showCloseButton={false}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>Save the OAuth secret</DialogTitle>
          </DialogHeader>
          {payload && (
            <CreatedSecretPanel
              created={{
                id: payload.clusterId,
                slug: payload.clusterSlug,
                tailscaleOauthClientSecret: payload.secret,
              }}
              onDone={close}
            />
          )}
        </DialogContent>
      </Dialog>
    </ShowSecretCtx.Provider>
  );
}
