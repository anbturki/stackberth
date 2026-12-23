import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Provider } from "@/components/provider";
import { appName, basePath } from "@/lib/shared";
import "./global.css";

const inter = Inter({
  subsets: ["latin"],
});

const origin = process.env.DOCS_ORIGIN ?? "http://localhost:3605";

export const metadata: Metadata = {
  metadataBase: new URL(`${origin}${basePath}`),
  title: { default: appName, template: `%s | ${appName}` },
  description: "Self-hosted, multi-tenant app platform on K3s.",
};

export default function Layout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={inter.className} suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
