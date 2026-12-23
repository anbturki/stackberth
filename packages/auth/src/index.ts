import { config } from "@aliturki/stackberth-common/config";
import {
  COOKIE_PREFIX,
  MCP_CONSENT_PATH,
  MCP_SCOPE_VALUES,
  OAUTH_ADVERTISED_SCOPES,
  OTP_ALLOWED_ATTEMPTS,
  OTP_EXPIRES_IN_SECONDS,
  OTP_LENGTH,
} from "@aliturki/stackberth-common/constants";
import {
  getDb,
  mcpWorkspaceSelectionRepository,
} from "@aliturki/stackberth-db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import {
  admin,
  bearer,
  deviceAuthorization,
  emailOTP,
  mcp,
  oAuthProxy,
  openAPI,
  organization,
} from "better-auth/plugins";
import { buildAllowedHosts, buildTrustedOrigins } from "./config/hosts";
import { BASE_URL_FALLBACK, readAuthSecret } from "./config/secret";
import { sendOtpEmail } from "./email/sender";
import { sessionCreateBefore } from "./hooks/database-hooks";
import { tenantBeforeHook } from "./hooks/tenant-before-hook";
import { userCreateBefore } from "./hooks/user-tenant-hook";

// Google is the primary (OIDC, phishing-resistant) sign-in. Feature-gated:
// with no creds the provider is simply absent and email OTP carries sign-in.
const googleProviders =
  config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: config.GOOGLE_CLIENT_ID,
          clientSecret: config.GOOGLE_CLIENT_SECRET,
        },
      }
    : {};

const allowedHosts = await buildAllowedHosts();
const trustedOrigins = await buildTrustedOrigins();

// Public origin the MCP OAuth flow redirects to (sign-in) and binds tokens
// against (the /mcp resource). Prod = the public console host; dev falls back
// to the api bind URL. The resource value is the RFC 8707 canonical URI the
// authorization server issues audience-bound tokens for.
const publicOrigin = config.STACKBERTH_PUBLIC_ORIGIN ?? BASE_URL_FALLBACK;

export const auth = betterAuth({
  baseURL: {
    allowedHosts,
    protocol: "auto",
    fallback: BASE_URL_FALLBACK,
  },
  secret: readAuthSecret(),
  trustedOrigins,
  database: drizzleAdapter(getDb(), { provider: "pg" }),
  user: {
    additionalFields: {
      // Origin tenant only (where the user first signed up) - informational,
      // never an authz boundary. Nullable: a user is global across tenants and
      // access is decided by host-scoped org membership.
      tenantId: {
        type: "string",
        required: false,
        input: false,
      },
    },
  },
  databaseHooks: {
    // Bind the new user to the host-resolved tenant (email-OTP + social create
    // the user on paths the sign-up body injection never covered).
    user: { create: { before: userCreateBefore } },
    // Personal org is created lazily on first session, not on user.create:
    // the two hooks raced and produced duplicate orgs (see ensureOrgForSession).
    session: { create: { before: sessionCreateBefore } },
  },
  socialProviders: googleProviders,
  account: {
    // Cookie state would let a forged OAuth proxy profile through:
    // https://github.com/advisories/GHSA-r4xp-prcw-77qf
    storeStateStrategy: "database",
    // Signing in with Google links to the existing user row when the Google
    // email is verified (it always is), so an email-OTP user and a Google user
    // for the same address are one account, not two.
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
    },
  },
  hooks: { before: tenantBeforeHook },
  advanced: {
    cookiePrefix: COOKIE_PREFIX,
    // Browsers may drop Secure cookies on a plain-http localhost trial.
    useSecureCookies: publicOrigin.startsWith("https://"),
    // Tenant cookie isolation: leave crossSubDomainCookies OFF so each request
    // host scopes its own cookie jar. acme.example.com and evil.example.com
    // share no cookies; custom-domain tenants are already isolated by root.
  },
  plugins: [
    bearer(),
    // Multi-tenant Google OAuth: Google forbids wildcard redirect URIs, so
    // only ONE is registered (productionURL = the public console host). A
    // sign-in started on a tenant subdomain (acme.example.com) is proxied
    // through that single callback, then the result is relayed back and the
    // session cookie is set on the tenant's own origin - keeping per-tenant
    // cookie isolation (no crossSubDomainCookies). Encryption uses
    // BETTER_AUTH_SECRET; one api process serves every host, so no shared
    // proxy secret is needed. productionURL defaults to BETTER_AUTH_URL; we set
    // it explicitly. Inert when no social provider is configured. Tenant
    // origins are already trusted via buildTrustedOrigins' `*.example.com`.
    oAuthProxy(
      config.STACKBERTH_PUBLIC_ORIGIN
        ? { productionURL: config.STACKBERTH_PUBLIC_ORIGIN }
        : undefined,
    ),
    emailOTP({
      otpLength: OTP_LENGTH,
      expiresIn: OTP_EXPIRES_IN_SECONDS,
      allowedAttempts: OTP_ALLOWED_ATTEMPTS,
      storeOTP: "hashed",
      // OTP replaces link-based verification; receiving+entering the code
      // proves email ownership, so no separate verification email. Google
      // sign-in carries a pre-verified email, so it must NOT also get an OTP:
      // that's why sendVerificationOnSignUp is left off (it would be a second
      // email on social sign-up if a future version re-armed its matcher).
      overrideDefaultEmailVerification: true,
      // Per Better Auth docs, don't await the send: awaiting leaks timing that
      // can confirm whether an account exists. Fire-and-forget; log failures.
      sendVerificationOTP: ({ email, otp, type }, ctx) => {
        void sendOtpEmail({
          to: email,
          otp,
          type,
          request: ctx?.request,
        }).catch((err) => {
          console.error("[auth] OTP email send failed", {
            type,
            err: err instanceof Error ? err.message : err,
          });
        });
        return Promise.resolve();
      },
    }),
    openAPI({ disableDefaultReference: true }),
    organization({
      // Orgs are provisioning-only: the gated self-serve flow + seed create
      // them directly (with the host tenant), so no client-facing org creation.
      // Cross-tenant membership via invite stays allowed on purpose - tenant
      // isolation comes from host-scoped org resolution (the auth macro), not
      // from restricting who can be a member where. set-active is likewise
      // neutralized: the macro re-resolves the org by host and never trusts the
      // stored activeOrganizationId for scoping.
      allowUserToCreateOrganization: false,
      schema: {
        organization: {
          additionalFields: {
            tenantId: { type: "string", required: true, input: false },
          },
        },
      },
      // Drop a stale MCP workspace selection when the user loses membership.
      organizationHooks: {
        // Slugs name Kubernetes namespaces, so changing one would point the org
        // at namespaces it does not own.
        beforeUpdateOrganization: async ({ organization: patch }) => {
          if (patch.slug !== undefined) {
            throw new APIError("BAD_REQUEST", {
              message: "The workspace slug cannot be changed",
            });
          }
        },
        afterRemoveMember: async ({ member: removed, organization: org }) => {
          await mcpWorkspaceSelectionRepository.clear(removed.userId, org.id);
        },
      },
    }),
    admin({ defaultRole: "user", adminRoles: ["admin"] }),
    deviceAuthorization({
      expiresIn: "15m",
      interval: "5s",
      // /device lives on the WEB app, not the API. Set explicitly via env
      // because Better Auth's default joins this with the API baseURL.
      verificationUri: `${process.env.WEB_PUBLIC_URL ?? "http://localhost:3600"}/device`,
      validateClient: (clientId) => clientId === "stackberth-init-sh",
      // Required by upstream Zod parser (the plugin forgot .optional()
      // on its schema field). Empty {} keeps default field names.
      schema: {},
    }),
    // MCP authorization server (OAuth 2.1): discovery metadata, PKCE authorize,
    // token + refresh, and Dynamic Client Registration so any compliant agent
    // self-registers. The plugin always prepends the OIDC base scopes; we add
    // the three stackberth capability scopes. Tokens are opaque + DB-backed and
    // audience-bound to `resource`. The resource server (/mcp) validates them
    // via withMcpAuth. loginPage is set again inside oidcConfig only to satisfy
    // the required OIDCOptions field; the plugin overrides it with the top-level
    // value.
    mcp({
      loginPage: `${publicOrigin}/sign-in`,
      resource: `${publicOrigin}/mcp`,
      oidcConfig: {
        loginPage: `${publicOrigin}/sign-in`,
        consentPage: `${publicOrigin}${MCP_CONSENT_PATH}`,
        requirePKCE: true,
        allowPlainCodeChallengeMethod: false,
        allowDynamicClientRegistration: true,
        scopes: [...MCP_SCOPE_VALUES],
        // The plugin builds the RFC 9728 protected-resource metadata's
        // scopes_supported from this verbatim (it does not merge in the
        // capability scopes), so advertise the full base + stackberth set. The
        // RFC 8414 authorization-server metadata hardcodes the base scopes with
        // no override hook; tokens still issue the stackberth scopes regardless.
        metadata: { scopes_supported: [...OAUTH_ADVERTISED_SCOPES] },
      },
    }),
  ],
});

export type Auth = typeof auth;
