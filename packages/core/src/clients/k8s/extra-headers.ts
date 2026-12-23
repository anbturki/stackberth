import type { KubeConfig } from "@kubernetes/client-node";

// Attaches static headers to every request made with a kubeconfig.
//
// Two independent code paths send requests here: the generated API clients go
// through KubeConfig.applySecurityAuthentication, and watch.ts streams through
// KubeConfig.applyToFetchOptions. Both funnel into the private applyOptions,
// so decorating that one method covers both without threading a header
// argument through createK8sClient, watchByGVK, and every informer that calls
// them - a wiring surface where one missed call site fails silently at runtime.
//
// applyOptions is private in the .d.ts but is a stable part of the class shape;
// watch.ts reaches through the same structural cast for applyToFetchOptions.

type HeaderBag = { headers?: Record<string, string> };
type ApplyOptions = { applyOptions: (opts: HeaderBag) => Promise<void> };

export function withExtraHeaders(
  kc: KubeConfig,
  headers: Readonly<Record<string, string>>,
): KubeConfig {
  const target = kc as unknown as ApplyOptions;
  const inner = target.applyOptions.bind(kc);
  target.applyOptions = async (opts: HeaderBag): Promise<void> => {
    await inner(opts);
    opts.headers = { ...opts.headers, ...headers };
  };
  return kc;
}
