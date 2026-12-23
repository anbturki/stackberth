"use client";

import { Tabs } from "@/components/ui/tabs";
import { useUrlState } from "@/hooks/use-url-state";

interface UrlTabsProps<T extends string> {
  /** Query-string key the active tab is mirrored to (e.g. ``"tab"``). */
  param: string;
  /** Value used when the param is absent or invalid. */
  defaultValue: T;
  /** Allowed tab values; anything else falls back to ``defaultValue``. */
  values: readonly T[];
  className?: string;
  /** Shadcn ``TabsList`` + ``TabsContent`` children. */
  children: React.ReactNode;
}

/**
 * Drop-in replacement for shadcn's ``<Tabs>`` that persists the active
 * tab in the URL query string. Behaves identically to ``<Tabs value
 * onValueChange>`` from the consumer's side - children remain plain
 * ``<TabsList>`` / ``<TabsContent>``.
 *
 * Example:
 *
 * ```tsx
 * <UrlTabs
 *   param="pane"
 *   defaultValue="recording"
 *   values={["recording", "transcripts"]}
 * >
 *   <TabsList>...</TabsList>
 *   <TabsContent value="recording">...</TabsContent>
 * </UrlTabs>
 * ```
 */
export function UrlTabs<T extends string>({
  param,
  defaultValue,
  values,
  className,
  children,
}: UrlTabsProps<T>) {
  const [active, setActive] = useUrlState<T>({ param, defaultValue, values });
  return (
    <Tabs
      value={active}
      onValueChange={(v) => setActive(v as T)}
      className={className}
    >
      {children}
    </Tabs>
  );
}
