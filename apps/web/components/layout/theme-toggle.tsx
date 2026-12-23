"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { ActionMenu } from "@/components/action-menu";
import { Button } from "@/components/ui/button";

export function ThemeToggle() {
  const { setTheme } = useTheme();

  return (
    <ActionMenu
      trigger={
        <Button variant="ghost" size="icon" className="h-8 w-8">
          <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
          <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
          <span className="sr-only">Toggle theme</span>
        </Button>
      }
      items={[
        { label: "Light", icon: Sun, onSelect: () => setTheme("light") },
        { label: "Dark", icon: Moon, onSelect: () => setTheme("dark") },
        { label: "System", icon: Monitor, onSelect: () => setTheme("system") },
      ]}
    />
  );
}
