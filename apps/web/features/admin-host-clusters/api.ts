import type {
  CreateHostClusterInput,
  UpdateHostClusterInput,
} from "@aliturki/stackberth-common/schemas";
import {
  createAdminHostCluster,
  deleteAdminHostCluster,
  deleteAdminHostClusterNode,
  getAdminHostCluster,
  getAdminHostClusterDoctor,
  getAdminHostClusterHealth,
  listAdminHostClusterAddonEvents,
  listAdminHostClusterAddons,
  listAdminHostClusterNodes,
  listAdminHostClusters,
  remediateAdminHostCluster,
  updateAdminHostCluster,
} from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";

export const hostClustersKeys = {
  all: ["admin", "host-clusters"] as const,
  list: () => [...hostClustersKeys.all, "list"] as const,
  byId: (id: string) => [...hostClustersKeys.all, "byId", id] as const,
  nodes: (id: string) => [...hostClustersKeys.all, "nodes", id] as const,
  addons: (id: string) => [...hostClustersKeys.all, "addons", id] as const,
  addonEvents: (id: string, addonId: string) =>
    [...hostClustersKeys.all, "addonEvents", id, addonId] as const,
  health: (id: string) => [...hostClustersKeys.all, "health", id] as const,
  doctor: (id: string) => [...hostClustersKeys.all, "doctor", id] as const,
} as const;

export const hostClustersApi = {
  list: () => unwrapApi(listAdminHostClusters()),
  byId: (id: string) => unwrapApi(getAdminHostCluster(id)),
  create: (body: CreateHostClusterInput) =>
    unwrapApi(createAdminHostCluster(body)),
  update: (id: string, body: UpdateHostClusterInput) =>
    unwrapApi(updateAdminHostCluster(id, body)),
  remove: (id: string) => unwrapApi(deleteAdminHostCluster(id)),
  removeNode: (hostId: string, nodeId: string) =>
    unwrapApi(deleteAdminHostClusterNode(hostId, nodeId)),
  nodes: (id: string) => unwrapApi(listAdminHostClusterNodes(id)),
  addons: (id: string) => unwrapApi(listAdminHostClusterAddons(id)),
  addonEvents: (id: string, addonId: string) =>
    unwrapApi(listAdminHostClusterAddonEvents(id, addonId)),
  health: (id: string) => unwrapApi(getAdminHostClusterHealth(id)),
  doctor: (id: string) => unwrapApi(getAdminHostClusterDoctor(id)),
  remediate: (id: string) => unwrapApi(remediateAdminHostCluster(id)),
} as const;
