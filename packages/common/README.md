# @aliturki/stackberth-common

Constants, Zod schemas and configuration shared by [Stackberth](https://github.com/anbturki/stackberth) and `@aliturki/stackberth-core`.

```bash
bun add @aliturki/stackberth-common
```

```ts
import { createServiceInputSchema } from "@aliturki/stackberth-common/schemas";

const result = createServiceInputSchema.safeParse({
  displayName: "Web",
  builder: "image",
  imageRef: "nginx:1.29",
});
```

| Import                                              | Contents                                     |
| --------------------------------------------------- | -------------------------------------------- |
| `/schemas`                                          | Schemas and types for api inputs and outputs |
| `/constants`                                        | Closed sets and limits                       |
| `/config`                                           | Reads and checks environment variables       |
| `/utils/slugify`, `/utils/password`, `/utils/color` | Small helpers                                |

The package is ESM only.

[Guide and examples](https://anbturki.github.io/stackberth/docs/packages/common)

Apache-2.0
