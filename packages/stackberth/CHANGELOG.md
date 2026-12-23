# stackberth

## 0.1.2

### Patch Changes

- Security update, recommended for everyone. After sign-in, a crafted link can no longer lead to another website. Connecting GitHub now needs admin rights on every repository the app can use, and a workspace on its own domain asks for approval on the main address first. A failed GitHub connection no longer writes the GitHub App client secret to the api log: if other people can read your logs, create a new client secret after the update.

## 0.1.1

### Patch Changes

- Update the sign-in library (Better Auth) to 1.7.16, which fixes published security advisories. Connect each MCP client again once after the update. Deleted and banned users lose MCP access at once.
