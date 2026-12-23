type ApiErrorPayload = {
  message?: string;
  error?: string;
  code?: string;
  details?: Array<{ field?: string; message?: string }>;
};

export function extractApiError(error: {
  status: unknown;
  value: unknown;
}): string {
  if (typeof error.value === "object" && error.value !== null) {
    const v = error.value as ApiErrorPayload;
    const head = v.message ?? v.error ?? v.code ?? String(error.status);
    if (v.details?.length) {
      const lines = v.details
        .map((d) => `${d.field || "(root)"}: ${d.message ?? "invalid"}`)
        .join("; ");
      return `${head} - ${lines}`;
    }
    return head;
  }
  if (typeof error.value === "string") return error.value;
  return String(error.status);
}

export async function unwrapApi<T>(
  promise: Promise<{
    data: T | null;
    error: { status: unknown; value: unknown } | null;
  }>,
): Promise<T> {
  const res = await promise;
  if (res.error) throw new Error(extractApiError(res.error));
  if (res.data == null) throw new Error("empty response");
  return res.data;
}
