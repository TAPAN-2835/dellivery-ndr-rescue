"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageSquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function StartChatButton({
  awb,
  optedOut,
}: {
  awb: string;
  optedOut: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = React.useState(false);

  const handleStart = async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/ops/shipments/${encodeURIComponent(awb)}/start-chat`,
        { method: "POST" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        conversationId?: string;
        error?: string;
      };
      if (!res.ok || !data.conversationId) {
        toast.push({
          title: "Unable to start chat",
          description: data.error ?? `Request failed (${res.status})`,
          tone: "error",
        });
        return;
      }
      toast.push({
        title: "Conversation started",
        description: `Opening ${awb} in Live Conversations.`,
        tone: "success",
      });
      router.push(`/conversations?id=${encodeURIComponent(data.conversationId)}`);
    } catch (err) {
      toast.push({
        title: "Network error",
        description: err instanceof Error ? err.message : "Could not start chat.",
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
      disabled={optedOut || loading}
      onClick={() => void handleStart()}
      className="h-7 px-2.5 text-[11px]"
      title={optedOut ? "Customer opted out (STOP)" : "Start NDR rescue chat"}
    >
      {loading ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <MessageSquarePlus className="h-3 w-3" />
      )}
      Start Chat
    </Button>
  );
}
