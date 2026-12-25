"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function SyncTmsButton({ disabled }: { disabled?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = React.useState(false);

  const handleSync = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/tms/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ max_pages: 1 }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        synced?: number;
        error?: string | { message?: string };
      };
      if (!res.ok) {
        const msg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ?? `Sync failed (${res.status})`;
        toast.push({ title: "TMS sync failed", description: msg, tone: "error" });
        return;
      }
      toast.push({
        title: "TMS synced",
        description: `Updated ${data.synced ?? 0} open NDR shipments.`,
        tone: "success",
      });
      router.refresh();
    } catch (err) {
      toast.push({
        title: "Network error",
        description: err instanceof Error ? err.message : "Could not reach TMS sync route.",
        tone: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled || loading}
      onClick={() => void handleSync()}
    >
      <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
      {loading ? "Syncing..." : "Sync TMS"}
    </Button>
  );
}
