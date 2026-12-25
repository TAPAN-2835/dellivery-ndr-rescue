"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useTheme } from "@/components/theme/theme-provider";

const Grainient = dynamic(() => import("@/components/reactbits/Grainient"), {
  ssr: false,
  loading: () => null,
});

const Noise = dynamic(() => import("@/components/reactbits/Noise"), {
  ssr: false,
  loading: () => null,
});

export function LandingHeroAtmosphere() {
  const { theme, mounted } = useTheme();
  const [reducedMotion, setReducedMotion] = React.useState(true);
  const [visible, setVisible] = React.useState(true);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        setVisible(Boolean(entries[0]?.isIntersecting));
      },
      { threshold: 0.05 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const isDark = mounted && theme === "dark";

  // Porcelain & Forest (light) vs Deep Moss & Graphite (dark) — NO neon/purple!
  const colors = isDark
    ? ["#111A17", "#1B2E27", "#2B463A", "#3B3128"]
    : ["#F5F4EF", "#E6EEE8", "#DCE6DF", "#EFE3D7"];

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* Static fallback always present beneath WebGL */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          background: isDark
            ? "radial-gradient(ellipse 80% 60% at 50% 0%, rgba(139,174,155,0.14), transparent 70%), linear-gradient(180deg, #111A17 0%, #15211D 100%)"
            : "radial-gradient(ellipse 80% 60% at 50% 0%, rgba(25,60,53,0.08), transparent 70%), linear-gradient(180deg, #F5F4EF 0%, #EFECE3 100%)",
        }}
      />

      {mounted && !reducedMotion && visible && (
        <>
          <Grainient
            colors={colors}
            type="radial"
            speed={0.22}
            flow={0.28}
            softness={0.85}
            silk={0.6}
            grainAmount={0.04}
            interactive
            stir={0.18}
            clickSwirl={false}
            lightMode={!isDark}
            contrast={1.0}
            saturation={0.75}
            dpr={1.5}
            className="h-full w-full opacity-75"
          />
          <Noise
            opacity={isDark ? 0.035 : 0.025}
            fps={12}
            blendMode="soft-light"
            size={1}
          />
        </>
      )}
    </div>
  );
}
