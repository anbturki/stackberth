import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { getTenantBrand } from "@/lib/tenant";
import { Providers } from "./providers";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const PLATFORM_TITLE = "Stackberth";
const PLATFORM_DESCRIPTION = "Deploy and manage your apps on Stackberth";

const PLATFORM_METADATA: Metadata = {
  manifest: "/manifest.json",
  applicationName: "Stackberth",
  // Console is auth-gated; never index, never follow links.
  robots: { index: false, follow: false },
  other: {
    "theme-color": "#16121f",
    "msapplication-TileColor": "#16121f",
    "color-scheme": "dark light",
    "apple-mobile-web-app-capable": "yes",
    "apple-mobile-web-app-status-bar-style": "black-translucent",
    "apple-mobile-web-app-title": "Stackberth",
    "mobile-web-app-capable": "yes",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  const brand = await getTenantBrand();
  if (!brand)
    return {
      ...PLATFORM_METADATA,
      title: PLATFORM_TITLE,
      description: PLATFORM_DESCRIPTION,
    };
  return {
    ...PLATFORM_METADATA,
    title: brand.displayName,
    description: brand.displayName,
    ...(brand.logoUrl ? { icons: { icon: brand.logoUrl } } : {}),
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* suppressHydrationWarning: browser extensions (ColorZilla, Grammarly,
          ...) inject attributes like cz-shortcut-listen onto <body> before
          React hydrates, which would otherwise trip a false hydration error. */}
      <body
        className="h-full flex flex-col overflow-hidden bg-background text-foreground"
        suppressHydrationWarning
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
