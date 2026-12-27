# stackberth-core

## 0.2.0

### Minor Changes

- Send email through any SMTP server: `MAIL_PROVIDER=smtp` and `sendSmtpEmail`. `STACKBERTH_PLATFORM_NAME` sets the name of the platform.

### Patch Changes

- Updated dependencies
  - stackberth-common@0.2.0

## 0.1.1

### Patch Changes

- `userCoversInstallation` now needs admin rights on every covered repository, and throws `GithubCodeRejectedError` when GitHub refuses the code. Its errors no longer contain the client secret.
- Updated dependencies
  - stackberth-common@0.1.1
