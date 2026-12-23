// In-cluster coordinates of the zot registry Service installed by zotInstaller
// (addons/zot.ts). Builds push to this endpoint instead of the public host
// (registry-<slug>.example.com) to bypass the Cloudflare edge's 100MB
// request-body cap, which rejects large image + build-cache blob PUTs.
export const ZOT_NAMESPACE = "stackberth-registry";

// Helm release "zot" + chart "zot": the chart fullname template collapses to
// the release name when it already contains the chart name, so the Service is
// named "zot".
export const ZOT_SERVICE_NAME = "zot";

export const ZOT_SERVICE_PORT = 5000;

// zot terminates no TLS (Traefik does, at the edge only), so the ClusterIP
// serves plain HTTP. The svc.cluster.local:<port> shape also triggers
// BuildKit's registry.insecure path in jobs.ts (isInternalRegistryRef).
export const ZOT_INTERNAL_ENDPOINT = `${ZOT_SERVICE_NAME}.${ZOT_NAMESPACE}.svc.cluster.local:${ZOT_SERVICE_PORT}`;
