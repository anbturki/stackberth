export type FieldError = { field: string; message: string };

export class HttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: FieldError[],
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export class NotFoundError extends HttpError {
  constructor(resource = "Resource") {
    const code = `resource.${resource.toLowerCase().replace(/\s+/g, "_")}`;
    super(`${resource} not found`, 404, code);
  }
}

export class UnauthorizedError extends HttpError {
  constructor(code = "error.unauthorized") {
    super("Authentication required", 401, code);
  }
}

export class ForbiddenError extends HttpError {
  constructor(code = "error.forbidden") {
    super("Insufficient permissions", 403, code);
  }
}

export class BadRequestError extends HttpError {
  constructor(message = "Bad request", code = "error.bad_request") {
    super(message, 400, code);
  }
}

export class ConflictError extends HttpError {
  constructor(message = "Conflict", code = "error.conflict") {
    super(message, 409, code);
  }
}

export class UnprocessableEntityError extends HttpError {
  constructor(
    message = "Unprocessable entity",
    code = "error.unprocessable_entity",
    details?: FieldError[],
  ) {
    super(message, 422, code, details);
  }
}

export class InternalError extends HttpError {
  constructor(message = "Internal error", code = "error.internal") {
    super(message, 500, code);
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
