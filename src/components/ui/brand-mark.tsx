import { cn } from "@/lib/utils";

export function BrandMark({
  className,
  size = "md",
}: {
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const box =
    size === "sm"
      ? "h-8 w-8 rounded-lg"
      : size === "lg"
        ? "h-11 w-11 rounded-xl"
        : "h-9 w-9 rounded-lg";
  const glyph =
    size === "sm"
      ? "h-[18px] w-[18px]"
      : size === "lg"
        ? "h-6 w-6"
        : "h-5 w-5";

  return (
    <span
      className={cn(
        "group inline-flex shrink-0 items-center justify-center bg-primary text-primary-foreground shadow-[0_2px_8px_-2px_rgba(25,60,53,0.38),inset_0_1px_0_rgba(255,255,255,0.16)] dark:shadow-[0_2px_10px_-2px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.22)] transition-transform duration-200 hover:scale-[1.03]",
        box,
        className
      )}
      aria-hidden="true"
    >
      {/* Bespoke Dellivery NDR Rescue mark: directional parcel shield + rescue return arc */}
      <svg viewBox="0 0 28 28" fill="none" className={glyph}>
        <path
          d="M5.5 9.2L14 4.5L22.5 9.2V18.8L14 23.5L5.5 18.8V9.2Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeOpacity="0.92"
        />
        <path
          d="M5.5 9.2L14 14L22.5 9.2"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeOpacity="0.38"
        />
        <path
          d="M9.6 14.9L12.6 17.9L18.6 11.4"
          stroke="var(--accent)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function BrandLockup({
  size = "md",
  className,
}: {
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <BrandMark size={size === "sm" ? "sm" : "md"} />
      <span className="flex flex-col leading-none text-left">
        <span
          className={cn(
            "font-display font-bold tracking-[-0.025em] text-foreground",
            size === "sm" ? "text-[14px]" : "text-[16px]"
          )}
        >
          Dellivery
        </span>
        <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
          NDR Rescue
        </span>
      </span>
    </span>
  );
}
