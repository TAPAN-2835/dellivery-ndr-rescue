import {
  AlertTriangle,
  Ban,
  Bot,
  CheckCircle2,
  CreditCard,
  MapPin,
  MessageSquare,
  PhoneCall,
  PhoneMissed,
  PhoneOff,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  UserMinus,
} from "lucide-react";
import type { ShipmentEventRow } from "@/lib/types/database";
import { formatDateTimeIst, cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

function eventMeta(eventType: string): {
  label: string;
  tone: string;
  icon: React.ComponentType<{ className?: string }>;
} {
  switch (eventType) {
    case "DELIVERY_FAILED":
      return {
        label: "NDR Received",
        tone: "bg-danger-soft text-danger border-danger-border",
        icon: AlertTriangle,
      };
    case "CONVERSATION_STARTED":
      return {
        label: "Customer Contacted",
        tone: "bg-info-soft text-info border-info-border",
        icon: MessageSquare,
      };
    case "PINCODE_VERIFIED":
      return {
        label: "Pincode Serviceable",
        tone: "bg-success-soft text-success border-success-border",
        icon: MapPin,
      };
    case "PINCODE_VALIDATION_UNAVAILABLE":
      return {
        label: "Serviceability Unavailable",
        tone: "bg-warning-soft text-warning border-warning-border",
        icon: AlertTriangle,
      };
    case "PINCODE_REJECTED":
      return {
        label: "Pincode Rejected",
        tone: "bg-danger-soft text-danger border-danger-border",
        icon: ShieldAlert,
      };
    case "PROMISE_DECLINED":
      return {
        label: "No-Promise Guard",
        tone: "bg-warning-soft text-warning border-warning-border",
        icon: ShieldAlert,
      };
    case "REMINDER_SENT":
      return {
        label: "Reminder Sent (1/1)",
        tone: "bg-muted text-muted-foreground border-border",
        icon: Bot,
      };
    case "REATTEMPT_SCHEDULED":
      return {
        label: "Re-attempt Confirmed",
        tone: "bg-success-soft text-success border-success-border",
        icon: CheckCircle2,
      };
    case "ADDRESS_UPDATED":
      return {
        label: "Address Updated",
        tone: "bg-success-soft text-success border-success-border",
        icon: MapPin,
      };
    case "PAYMENT_LINK_SENT":
      return {
        label: "Prepaid Link Sent",
        tone: "bg-success-soft text-success border-success-border",
        icon: CreditCard,
      };
    case "RTO_CONFIRMED":
      return {
        label: "RTO Confirmed",
        tone: "bg-danger-soft text-danger border-danger-border",
        icon: RotateCcw,
      };
    case "CUSTOMER_OPTED_OUT":
    case "OUTREACH_SUPPRESSED_OPT_OUT":
      return {
        label: "Customer Opted Out",
        tone: "bg-muted text-foreground border-border-strong",
        icon: Ban,
      };
    case "HUMAN_TAKEOVER":
      return {
        label: "Human Takeover",
        tone: "bg-accent-soft text-accent border-accent/30",
        icon: UserCheck,
      };
    case "HUMAN_RELEASED":
      return {
        label: "Released to AI",
        tone: "bg-primary-soft text-primary border-border",
        icon: UserMinus,
      };
    case "HUMAN_REPLY_SENT":
      return {
        label: "Operator Reply",
        tone: "bg-primary-soft text-primary border-border",
        icon: MessageSquare,
      };
    case "VOICE_CALL_INITIATED":
      return {
        label: "Voice Call Initiated",
        tone: "bg-info-soft text-info border-info-border",
        icon: PhoneCall,
      };
    case "VOICE_CALL_ANSWERED":
    case "VOICE_CALL_COMPLETED":
    case "VOICE_RESPONSE_RECEIVED":
      return {
        label: eventType.replaceAll("_", " "),
        tone: "bg-success-soft text-success border-success-border",
        icon: PhoneCall,
      };
    case "VOICE_NO_ANSWER":
    case "VOICE_BUSY":
      return {
        label: eventType.replaceAll("_", " "),
        tone: "bg-warning-soft text-warning border-warning-border",
        icon: PhoneMissed,
      };
    case "VOICE_FAILED":
    case "VOICE_INVALID_RESPONSE":
      return {
        label: eventType.replaceAll("_", " "),
        tone: "bg-danger-soft text-danger border-danger-border",
        icon: PhoneOff,
      };
    default:
      return {
        label: eventType.replaceAll("_", " "),
        tone: "bg-surface-elevated text-muted-foreground border-border",
        icon: Bot,
      };
  }
}

export function TimelineView({ events }: { events: ShipmentEventRow[] }) {
  if (events.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No events recorded for this shipment yet.
      </p>
    );
  }

  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {events.map((ev) => {
        const meta = eventMeta(ev.event_type);
        const Icon = meta.icon;
        return (
          <li key={ev.id} className="relative">
            <span
              className={cn(
                "absolute -left-[29px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border",
                meta.tone
              )}
            >
              <Icon className="h-3 w-3" />
            </span>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">
                  {meta.label}
                </p>
                <Badge variant="outline" className="text-[10px] py-0 px-1.5 uppercase">
                  {ev.source}
                </Badge>
              </div>
              {ev.detail_masked && (
                <p className="text-xs text-muted-foreground break-words">
                  {ev.detail_masked}
                </p>
              )}
              <p className="text-[10px] text-subtle-foreground tabular-nums">
                {formatDateTimeIst(ev.occurred_at)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
