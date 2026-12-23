export type CloudflareApiError = {
  code: number;
  message: string;
};

// Cloudflare v4 signals a failed call two ways: a non-2xx status, and 200 with
// `{"success":false,"errors":[...]}`. Both carry the same `errors[]`, so a
// caller that has to recognise one specific failure matches the error code and
// gets the same answer down either path.
// https://developers.cloudflare.com/fundamentals/api/reference/responses/
export abstract class CloudflareRequestError extends Error {
  readonly errors: CloudflareApiError[];

  constructor(message: string, errors: CloudflareApiError[]) {
    super(message);
    this.errors = errors;
  }
}

export class CloudflareHttpError extends CloudflareRequestError {
  constructor(
    public readonly status: number,
    public readonly method: string,
    public readonly path: string,
    public readonly body: string,
  ) {
    super(
      `Cloudflare API ${method} ${path} -> ${status}: ${body.slice(0, 400)}`,
      parseCloudflareApiErrors(body),
    );
    this.name = "CloudflareHttpError";
  }
}

export class CloudflareApiFailureError extends CloudflareRequestError {
  constructor(
    public readonly method: string,
    public readonly path: string,
    errors: CloudflareApiError[],
  ) {
    super(
      `Cloudflare API ${method} ${path} returned success=false: ${errors
        .map((e) => `[${e.code}] ${e.message}`)
        .join("; ")}`,
      errors,
    );
    this.name = "CloudflareApiFailureError";
  }
}

export function hasCloudflareErrorCode(err: unknown, code: number): boolean {
  return (
    err instanceof CloudflareRequestError &&
    err.errors.some((e) => e.code === code)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCloudflareApiError(value: unknown): value is CloudflareApiError {
  return (
    isRecord(value) &&
    typeof value.code === "number" &&
    typeof value.message === "string"
  );
}

export function parseCloudflareApiErrors(body: string): CloudflareApiError[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.errors)) return [];
  const raw: unknown[] = parsed.errors;
  return raw.filter(isCloudflareApiError);
}

export type CloudflareEnvelope<T> = {
  success: boolean;
  errors: CloudflareApiError[];
  messages: string[];
  result: T;
};

export type R2Bucket = {
  name: string;
  creation_date?: string;
  jurisdiction?: "default" | "eu" | "fedramp";
  location?: "apac" | "eeur" | "enam" | "weur" | "wnam" | "oc";
  storage_class?: "Standard" | "InfrequentAccess";
};

export type R2BucketLocationHint =
  "apac" | "eeur" | "enam" | "weur" | "wnam" | "oc";

export type AccountToken = {
  id: string;
  name: string;
  value: string;
};

export type PermissionGroupRef = {
  id: string;
  name?: string;
};

export type TokenPolicy = {
  effect: "allow" | "deny";
  resources: Record<string, string>;
  permission_groups: PermissionGroupRef[];
};
