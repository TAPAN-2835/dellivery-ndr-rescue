import { MessageSquareText } from "lucide-react";
import { listOpsInbox } from "@/lib/db/ops-queries";
import {
  EmptyState,
  ErrorBanner,
  SetupRequiredBanner,
} from "@/components/shared/state-views";
import { ConversationWorkspace } from "@/components/ops/conversation-workspace";

export const dynamic = "force-dynamic";

export default async function ConversationsPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const sp = await searchParams;
  const result = await listOpsInbox(60);
  const { configured, data: inbox, error } = result;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Inbox &amp; Takeover
        </p>
        <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-foreground">
          Live Conversations
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Split-panel workspace with language &amp; intent badges, human takeover,
          TMS write-back history, and shipment timelines.
        </p>
      </div>

      {!configured && <SetupRequiredBanner missing="database" />}
      {error && <ErrorBanner message={error} />}

      {configured && inbox.length > 0 ? (
        <ConversationWorkspace
          initialInbox={inbox}
          initialSelectedId={sp.id ?? null}
        />
      ) : (
        <EmptyState
          icon={<MessageSquareText className="h-5 w-5" />}
          title={
            configured
              ? "No conversations yet"
              : "Conversation workspace unavailable"
          }
          description={
            configured
              ? "Start an outreach chat from NDR Shipments or via /api/eval/conversations to see threads here."
              : "Connect Supabase and run the initial migration to enable the three-column inbox, takeover controls, and timeline."
          }
        />
      )}
    </div>
  );
}
