# @aliturki/stackberth-core

Typed clients and Kubernetes manifest builders from [Stackberth](https://github.com/anbturki/stackberth). No database and no stored state: you pass in the credentials.

```bash
bun add @aliturki/stackberth-core
```

```ts
import {
  apply,
  createK8sClient,
  loadKubeconfigFromFile,
} from "@aliturki/stackberth-core/k8s";

const client = createK8sClient(loadKubeconfigFromFile("./kubeconfig.yaml"));

await apply(client, {
  apiVersion: "v1",
  kind: "ConfigMap",
  metadata: { name: "settings", namespace: "default" },
  data: { LOG_LEVEL: "info" },
});
```

| Import                                                     | Contents                                             |
| ---------------------------------------------------------- | ---------------------------------------------------- |
| `/cloudflare`                                              | DNS, tunnels, Access, custom hostnames, R2           |
| `/k8s`                                                     | Kubeconfig loading, server-side apply, watches, logs |
| `/manifest`                                                | Builders for apps, policies, Postgres and Valkey     |
| `/registry`                                                | Container registry tokens                            |
| `/github`                                                  | GitHub App installations, repositories, statuses     |
| `/tailscale`                                               | Auth keys, devices, OAuth clients, policy file       |
| `/helm`, `/email`, `/source-store`, `/argocd`, `/longhorn` | Smaller clients                                      |

The package is ESM only. Use Bun for `/k8s`: on Node.js, clusters with a private CA or client certificates do not work.

[Guide and examples](https://anbturki.github.io/stackberth/docs/packages/core)

Apache-2.0
