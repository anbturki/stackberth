import { config } from "@aliturki/stackberth-common/config";
import { BASE_URL_FALLBACK } from "./secret";

export const publicOrigin =
  config.STACKBERTH_PUBLIC_ORIGIN ?? BASE_URL_FALLBACK;

// One issuer and one resource for every host the console answers on, so a token
// does not depend on which host the sign-in started from.
export const mcpIssuer = new URL(publicOrigin).origin;
export const mcpResource = `${mcpIssuer}/mcp`;
