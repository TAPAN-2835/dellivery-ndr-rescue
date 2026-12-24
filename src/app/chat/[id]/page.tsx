import Link from "next/link";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { loadPublicChatConversation } from "@/lib/agent/chat-service";
import { ChatWindow } from "@/components/chat/chat-window";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function ChatConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const conversation = await loadPublicChatConversation(id);

  if (!conversation) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md p-8 text-center space-y-4">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <AlertCircle className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-semibold text-slate-900">
              Conversation not found
            </h1>
            <p className="text-xs text-slate-500">
              No persisted conversation matches{" "}
              <code className="font-mono text-slate-700">{id}</code>. Confirm
              the conversation ID or check that Supabase is connected.
            </p>
          </div>
          <div className="flex justify-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/chat">
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/conversations">Ops Console</Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return <ChatWindow initialConversation={conversation} />;
}
