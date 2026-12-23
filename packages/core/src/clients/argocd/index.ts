// Typed helpers over the ArgoCD CRs that the CreateCluster + DeployService
// intents read + write. Pure: takes a K8sClient in, returns typed results.

export {
  deleteApplication,
  getApplication,
  upsertApplication,
} from "./applications";
export {
  deleteClusterSecret,
  getClusterSecret,
  getVclusterClient,
  loadVclusterKubeconfig,
  upsertClusterSecret,
} from "./clusters";
export * from "./types";
