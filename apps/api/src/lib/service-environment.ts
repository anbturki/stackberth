import type { EnvironmentRow, ServiceRow } from "@aliturki/stackberth-db";
import { environmentsRepository } from "@aliturki/stackberth-db";
import { BadRequestError, NotFoundError } from "./errors";

export async function resolveProductionEnvironmentForService(
  svc: ServiceRow,
): Promise<EnvironmentRow> {
  return resolveProductionEnvironmentForProject(svc.projectId);
}

export async function resolveProductionEnvironmentForProject(
  projectId: string,
): Promise<EnvironmentRow> {
  const env = await environmentsRepository.getProductionForProject(projectId);
  if (!env) throw new NotFoundError("Production environment");
  return env;
}

export async function resolveEnvironmentInProject(
  environmentId: string,
  projectId: string,
): Promise<EnvironmentRow> {
  const envs = await environmentsRepository.listByProject(projectId);
  const match = envs.find((e) => e.id === environmentId);
  if (!match) throw new NotFoundError("Environment");
  return match;
}

export async function resolveEnvironmentForService(
  svc: ServiceRow,
  environmentId?: string,
): Promise<EnvironmentRow> {
  if (!environmentId) return resolveProductionEnvironmentForService(svc);
  const env = await environmentsRepository.getById(environmentId);
  if (!env) throw new NotFoundError("Environment");
  if (env.projectId !== svc.projectId) {
    throw new BadRequestError(
      "environment does not belong to this service's project",
      "env.wrong_project",
    );
  }
  return env;
}
