import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-border bg-muted text-muted-foreground",
        accent: "border-accent/25 bg-accent-soft text-accent",
        blue: "border-info-border bg-info-soft text-info",
        info: "border-info-border bg-info-soft text-info",
        emerald: "border-success-border bg-success-soft text-success",
        success: "border-success-border bg-success-soft text-success",
        amber: "border-warning-border bg-warning-soft text-warning",
        warning: "border-warning-border bg-warning-soft text-warning",
        red: "border-danger-border bg-danger-soft text-danger",
        danger: "border-danger-border bg-danger-soft text-danger",
        outline: "border-border bg-surface text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
