// Helper that surfaces Better Auth's OpenAPI schema so apps/api can merge it
// into the main /docs (one unified Scalar UI for both auth + everything else).

import type { OpenAPIV3 } from "openapi-types";
import { auth } from "./index";

let _schema: ReturnType<typeof auth.api.generateOpenAPISchema>;
const getSchema = async () => {
  _schema ??= auth.api.generateOpenAPISchema();
  return _schema;
};

export const AuthOpenAPI = {
  getPaths: (prefix = "/api/auth") =>
    getSchema().then(({ paths }) => {
      const reference: OpenAPIV3.PathsObject = Object.create(null);

      for (const path of Object.keys(paths)) {
        const pathDef = paths[path];
        if (!pathDef) continue;

        const key = prefix + path;
        reference[key] = pathDef as OpenAPIV3.PathItemObject;

        for (const method of Object.keys(pathDef)) {
          const pathItem = reference[key];
          if (pathItem && method in pathItem) {
            const operation = pathItem[method as OpenAPIV3.HttpMethods];
            if (
              operation &&
              typeof operation === "object" &&
              "tags" in operation
            ) {
              operation.tags = ["Auth"];
            }
          }
        }
      }

      return reference;
    }) as Promise<OpenAPIV3.PathsObject>,
  components: getSchema().then(
    ({ components }) => components as OpenAPIV3.ComponentsObject,
  ) as Promise<OpenAPIV3.ComponentsObject>,
} as const;
