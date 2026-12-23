import {
  sourceInspectRequestSchema,
  sourceUploadConfirmSchema,
  sourceUploadRequestSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import { authPlugin } from "../plugins/auth.plugin";
import { sourceUploadService } from "../services/source-upload.service";

export const sourceUploadsRoute = new Elysia({
  prefix: "/api/source-uploads",
  tags: ["source-uploads"],
})
  .use(authPlugin)
  .post(
    "/",
    async ({ body, orgId }) => {
      return sourceUploadService.requestUpload(orgId, body.fileName);
    },
    {
      auth: true,
      body: sourceUploadRequestSchema,
      detail: {
        summary:
          "Request a presigned URL to upload a source archive (.tar.gz/.zip). The browser PUTs the file directly to storage.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/confirm",
    async ({ body, orgId }) => {
      return sourceUploadService.confirmUpload(orgId, body.key);
    },
    {
      auth: true,
      body: sourceUploadConfirmSchema,
      detail: {
        summary:
          "Verify an uploaded archive landed and is within the size limit. Returns the key the create-app submit carries.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/inspect",
    async ({ body, orgId }) => {
      return sourceUploadService.inspect(orgId, body.key);
    },
    {
      auth: true,
      body: sourceInspectRequestSchema,
      detail: {
        summary:
          "Inspect a confirmed archive: detect the Dockerfile path, build context, and EXPOSE port to auto-fill the configure screen.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
