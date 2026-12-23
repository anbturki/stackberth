// OpenAPI plugin: one unified /docs that includes Better Auth routes
// (merged via @aliturki/stackberth-auth/openapi) tagged "Auth", alongside everything
// else this api exposes.
//
// `mapJsonSchema.zod` lets routes use the canonical zod schemas from
// @aliturki/stackberth-common directly as `body` / `params` / `response` validators -
// one source of truth for runtime validation, TS types, and OpenAPI
// docs. Routes still declare `response: { 200: schema }` per handler.
//
// We tried `references: fromTypes()` for full handler-return-type
// inference (no per-route response declaration). It does not work
// here: the temp tsc that fromTypes spawns can't
// resolve `@types/bun` from /tmp/.ElysiaAutoOpenAPI no matter how we
// set typeRoots/types. The error is "Couldn't find generated declaration
// file" / "Cannot find type definition file for 'bun'". We pick declared zod responses since that gives the docs
// rich schemas without manual Typebox duplication.

import { AuthOpenAPI } from "@aliturki/stackberth-auth/openapi";
import openapi from "@elysiajs/openapi";
import * as z from "zod";

const authComponents = await AuthOpenAPI.components;

export default openapi({
  // Lists every internal route, so production does not publish it.
  enabled: process.env.NODE_ENV !== "production",
  path: "/docs",
  provider: "scalar",
  mapJsonSchema: {
    zod: z.toJSONSchema,
  },
  documentation: {
    info: {
      title: "Stackberth API",
      version: "0.1.0",
      description:
        "Operator + tenant control plane for Stackberth. " +
        "Auth surface is merged in here as the 'Auth' tag (powered by Better Auth).",
    },
    tags: [
      {
        name: "Auth",
        description:
          "Sign-in / sign-up / sessions / organizations (Better Auth)",
      },
      {
        name: "credentials",
        description: "Per-org provider credentials (BYO)",
      },
      {
        name: "cluster",
        description: "Platform-admin cluster + node inspection",
      },
      { name: "health", description: "Service health" },
    ],
    components: {
      ...authComponents,
      securitySchemes: {
        ...authComponents?.securitySchemes,
        bearerAuth: {
          type: "http",
          scheme: "bearer",
        },
      },
    },
    paths: await AuthOpenAPI.getPaths(),
  },
});
