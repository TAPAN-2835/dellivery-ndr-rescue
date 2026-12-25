"use client";

import * as React from "react";
import { useTheme } from "@/components/theme/theme-provider";
import MaskedHeading from "@/components/reactbits/MaskedHeading";

function buildGradientDataUri(isDark: boolean): string {
  const svg = isDark
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#E8ECE6"/><stop offset="48%" stop-color="#8BAE9B"/><stop offset="100%" stop-color="#D09570"/></linearGradient></defs><rect width="800" height="320" fill="url(#g)"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#193C35"/><stop offset="55%" stop-color="#29332F"/><stop offset="100%" stop-color="#C47A55"/></linearGradient></defs><rect width="800" height="320" fill="url(#g)"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function LandingMaskedHeadline() {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  return (
    <div className="space-y-0.5">
      <h1 className="font-display font-semibold text-[clamp(2.35rem,4.9vw,4.35rem)] leading-[1.04] tracking-[-0.035em] text-foreground">
        Don&apos;t let a failed delivery
      </h1>
      <MaskedHeading
        text="become a lost order."
        tag="div"
        mediaType="image"
        src={buildGradientDataUri(isDark)}
        reveal="rise"
        duration={0.85}
        stagger={0.08}
        align="center"
        weight={600}
        tracking={-0.035}
        lineHeight={1.06}
        textScale={0.072}
        spotlight
        spotlightRadius={200}
        className="font-display"
      />
    </div>
  );
}
