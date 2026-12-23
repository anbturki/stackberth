import { Elysia, ValidationError } from "elysia";
import {
  BadRequestError,
  errorMessage,
  type FieldError,
  HttpError,
  NotFoundError,
  UnprocessableEntityError,
} from "../lib/errors";

function fieldErrorsFromValidation(error: ValidationError): FieldError[] {
  return error.all.map((e) => ({
    field: typeof e.path === "string" ? e.path.replace(/^\//, "") : "",
    message: e.message,
  }));
}

function toHttpError(code: unknown, error: unknown): HttpError | null {
  if (error instanceof HttpError) return error;
  switch (code) {
    case "VALIDATION":
      if (error instanceof ValidationError) {
        return new UnprocessableEntityError(
          "Request validation failed",
          "error.validation_failed",
          fieldErrorsFromValidation(error),
        );
      }
      return new UnprocessableEntityError(
        errorMessage(error),
        "error.validation_failed",
      );
    case "PARSE":
      return new BadRequestError(errorMessage(error), "error.parse_failed");
    case "NOT_FOUND":
      return new NotFoundError("Route");
    default:
      return null;
  }
}

export const errorPlugin = new Elysia({ name: "error-handler" })
  .onError(({ code, error, path, request }) => {
    const httpError = toHttpError(code, error);
    if (httpError) {
      if (httpError.status >= 400 && httpError.status < 500) {
        console.warn(
          `[${request.method} ${path}] ${httpError.code}: ${httpError.message}`,
          httpError.details ?? "",
        );
      }
      return Response.json(
        {
          code: httpError.code,
          message: httpError.message,
          ...(httpError.details ? { details: httpError.details } : {}),
        },
        { status: httpError.status },
      );
    }
    console.error(`[${request.method} ${path}]`, error);
    return Response.json(
      { code: "error.internal", message: "Internal error" },
      { status: 500 },
    );
  })
  .as("global");
