"use client";

import * as React from "react";
import Link from "next/link";
import PillNav from "@/components/reactbits/PillNav";
import { useTheme } from "@/components/theme/theme-provider";

const NAV_ITEMS = [
  { label: "Home", href: "#top" },
  { label: "Problem", href: "#problem" },
  { label: "Workflow", href: "#workflow" },
  { label: "Capabilities", href: "#capabilities" },
  { label: "Impact", href: "#impact" },
];

export function LandingPillNav() {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  return (
    <PillNav
      linkComponent={Link}
      items={NAV_ITEMS}
      defaultActiveIndex={0}
      theme={isDark ? "dark" : "light"}
      layout="joined"
      itemStyle="plain"
      hoverEffect="glide"
      indicator="pill"
      surface="glass"
      size="sm"
      highlightColor={isDark ? "#8BAE9B" : "#193C35"}
      highlightTextColor={isDark ? "#111A17" : "#F5F4EF"}
      barColor={isDark ? "rgba(27, 39, 34, 0.85)" : "rgba(255, 255, 255, 0.88)"}
      textColor={isDark ? "#E8ECE6" : "#29332F"}
      collapse="auto"
      bounce={0.22}
      stretch={0.35}
      ariaLabel="Landing page navigation"
    />
  );
}
