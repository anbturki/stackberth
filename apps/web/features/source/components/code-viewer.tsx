"use client";

import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { type JSX, useEffect, useState } from "react";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { codeToHast } from "shiki";
import { langFromPath } from "../lang";

// Dual-theme output: shiki writes both palettes onto every token as CSS
// variables and globals.css picks the dark one under `html.dark`, so a theme
// flip costs no re-highlight. Rendered through hast -> JSX (shiki's documented
// React path) rather than dangerouslySetInnerHTML.
const THEMES = { light: "github-light", dark: "github-dark" } as const;

export function CodeViewer({ code, path }: { code: string; path: string }) {
  const [nodes, setNodes] = useState<JSX.Element | null>(null);

  useEffect(() => {
    let active = true;
    codeToHast(code, { lang: langFromPath(path), themes: THEMES })
      .then((hast) => {
        if (!active) return;
        setNodes(toJsxRuntime(hast, { Fragment, jsx, jsxs }) as JSX.Element);
      })
      .catch(() => {
        if (active) setNodes(null);
      });
    return () => {
      active = false;
    };
  }, [code, path]);

  if (!nodes) {
    return (
      <pre className="mono min-h-0 flex-1 overflow-auto p-3 text-[12px] leading-[1.6]">
        {code}
      </pre>
    );
  }

  return <div className="code-view min-h-0 flex-1 overflow-auto">{nodes}</div>;
}
