import { zodResolver } from "@hookform/resolvers/zod";
import {
  type FieldValues,
  type UseFormProps,
  type UseFormReturn,
  useForm,
} from "react-hook-form";
import type { z } from "zod";

export type ZodForm<T extends z.ZodType<FieldValues, FieldValues>> =
  UseFormReturn<z.input<T>, unknown, z.output<T>>;

export function useZodForm<
  Input extends FieldValues,
  Output extends FieldValues,
>(
  schema: z.ZodType<Output, Input>,
  options?: Omit<UseFormProps<Input, unknown, Output>, "resolver">,
) {
  return useForm<Input, unknown, Output>({
    ...options,
    resolver: zodResolver(schema),
  });
}

// register("field", emptyStringAsNull) for any nullable/optional string field
// whose schema rejects "" but accepts null. RHF feeds "" from cleared inputs;
// schemas like `z.string().min(2).nullable().optional()` reject that. This
// normalizes pre-validation so the form matches what the submit handler sends.
export const emptyStringAsNull = {
  setValueAs: (v: unknown) =>
    typeof v === "string" && v.trim() === "" ? null : v,
};
