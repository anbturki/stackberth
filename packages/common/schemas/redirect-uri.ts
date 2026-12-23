import { z } from "zod";

const SCRIPT_PROTOCOLS = ["javascript:", "data:", "vbscript:"];

// Native apps register their own schemes, so this blocks the ones a browser
// would execute instead of listing the ones it accepts.
export const redirectUriSchema = z
  .string()
  .refine(
    (value) =>
      URL.canParse(value) &&
      !SCRIPT_PROTOCOLS.includes(new URL(value).protocol),
    { message: "unsafe redirect address" },
  );
