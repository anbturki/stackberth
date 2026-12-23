import { HomeLayout } from "fumadocs-ui/layouts/home";
import { SiteHeader } from "@/components/home/site-header";
import theme from "@/components/home/theme.module.css";
import { baseOptions } from "@/lib/layout.shared";

export default function Layout({ children }: LayoutProps<"/">) {
  return (
    <HomeLayout
      {...baseOptions()}
      slots={{ header: SiteHeader }}
      className={theme.harbour}
    >
      {children}
    </HomeLayout>
  );
}
