# stackberth-core

## 0.1.1

### Patch Changes

- `userCoversInstallation` now needs admin rights on every covered repository, and throws `GithubCodeRejectedError` when GitHub refuses the code. Its errors no longer contain the client secret.
- Updated dependencies
  - stackberth-common@0.1.1
