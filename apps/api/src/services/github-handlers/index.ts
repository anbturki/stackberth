// Registers every github-handler with the webhook dispatch registry at
// module import time. Imported once from apps/api/src/index.ts (next to
// the other plugins) - subsequent imports are idempotent.

import { registerGithubHandler } from "../github-webhook.service";
import { pushHandler } from "./push.handler";
import { workflowRunHandler } from "./workflow-run.handler";

registerGithubHandler(pushHandler);
registerGithubHandler(workflowRunHandler);

export { pushHandler, workflowRunHandler };
