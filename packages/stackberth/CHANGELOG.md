# stackberth

## 0.2.0

### Minor Changes

- Setup now checks each new key with its service before it saves or starts anything, and shows which field is wrong. When a service cannot be reached, you can try again or continue without the check. What cannot be checked is listed on the install page.
  - Set up without the page: `--settings <file>`, an option for every setting that is not a secret, and `STACKBERTH_SETUP_*` environment variables.
  - `npx stackberth uninstall` removes what the installation made and keeps the data, unless you add `--delete-data`.
  - New settings: any mail server through SMTP, the reply address, the name people see, the port, the image source and the region of the build storage, which the check finds by itself.
  - Installations in different folders no longer share containers. Setup refuses to write through links or over files it did not make.

## 0.1.2

### Patch Changes

- Security update, recommended for everyone. After sign-in, a crafted link can no longer lead to another website. Connecting GitHub now needs admin rights on every repository the app can use, and a workspace on its own domain asks for approval on the main address first. A failed GitHub connection no longer writes the GitHub App client secret to the api log: if other people can read your logs, create a new client secret after the update.

## 0.1.1

### Patch Changes

- Update the sign-in library (Better Auth) to 1.7.16, which fixes published security advisories. Connect each MCP client again once after the update. Deleted and banned users lose MCP access at once.
