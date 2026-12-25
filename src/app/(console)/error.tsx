"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function ConsoleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Card className="mx-auto max-w-lg p-8 text-center">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-danger-border bg-danger-soft text-danger">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <h2 className="text-base font-semibold text-foreground">
        Something went wrong
      </h2>
      <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
        {error.message || "An unexpected error occurred while rendering this view."}
      </p>
      <div className="mt-4">
        <Button onClick={reset} size="sm">
          Try again
        </Button>
      </div>
    </Card>
  );
}
