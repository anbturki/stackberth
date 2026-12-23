import { HomeLayout } from "fumadocs-ui/layouts/home";
import { Archivo, JetBrains_Mono } from "next/font/google";
import { SiteHeader } from "@/components/home/site-header";
import theme from "@/components/home/theme.module.css";
import { cn } from "@/lib/cn";
import { baseOptions } from "@/lib/layout.shared";

const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
});

export default function Layout({ children }: LayoutProps<"/">) {
  return (
    <HomeLayout
      {...baseOptions()}
      slots={{ header: SiteHeader }}
      className={cn(archivo.variable, jetbrains.variable, theme.harbour)}
    >
      {children}
    </HomeLayout>
  );
}
