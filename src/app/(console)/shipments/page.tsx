import Link from "next/link";
import { MessageSquare, Package, Search } from "lucide-react";
import { listOpsShipments } from "@/lib/db/ops-queries";
import { formatDateTimeIst, humanizeReasonCode } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/primitives";
import {
  EmptyState,
  ErrorBanner,
  SetupRequiredBanner,
} from "@/components/shared/state-views";
import { StartChatButton } from "@/components/ops/start-chat-button";
import { SyncTmsButton } from "@/components/ops/sync-tms-button";
import { ShipmentDrawerTrigger } from "@/components/ops/shipment-detail-drawer";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    page?: string;
    search?: string;
    reason?: string;
    status?: string;
    brand?: string;
    contactStatus?: string;
    dateFrom?: string;
    dateTo?: string;
    humanOnly?: string;
  }>;
}

export default async function ShipmentsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const page = Number(sp.page ?? "1") || 1;
  const search = sp.search ?? "";
  const reason = sp.reason ?? "";
  const status = sp.status ?? "";
  const brand = sp.brand ?? "";
  const contactStatus = sp.contactStatus ?? "";
  const dateFrom = sp.dateFrom ?? "";
  const dateTo = sp.dateTo ?? "";
  const humanOnly = sp.humanOnly === "true";

  const result = await listOpsShipments({
    page,
    pageSize: 25,
    search,
    reason,
    status,
    brand,
    contactStatus,
    dateFrom,
    dateTo,
    humanOnly,
  });

  const { configured, data, error } = result;
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const hasFilters = Boolean(
    search || reason || status || brand || contactStatus || dateFrom || dateTo || humanOnly
  );

  const buildPageHref = (targetPage: number) => {
    const qs = new URLSearchParams();
    qs.set("page", String(targetPage));
    if (search) qs.set("search", search);
    if (reason) qs.set("reason", reason);
    if (status) qs.set("status", status);
    if (brand) qs.set("brand", brand);
    if (contactStatus) qs.set("contactStatus", contactStatus);
    if (dateFrom) qs.set("dateFrom", dateFrom);
    if (dateTo) qs.set("dateTo", dateTo);
    if (humanOnly) qs.set("humanOnly", "true");
    return `/shipments?${qs.toString()}`;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Delivery Queue
          </p>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-foreground">
            NDR Shipments
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Live failed-delivery queue with outreach state, verified outcomes, and
            inspectable shipment timelines.
          </p>
        </div>
        <SyncTmsButton disabled={!configured} />
      </div>

      {!configured && <SetupRequiredBanner missing="database" />}
      {error && <ErrorBanner message={error} />}

      {/* Filter Bar */}
      <Card className="p-4">
        <form method="GET" action="/shipments" className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-subtle-foreground" />
              <Input
                name="search"
                defaultValue={search}
                placeholder="AWB, NDR ID, city..."
                className="pl-8 text-xs"
              />
            </div>

            <Select name="reason" defaultValue={reason} aria-label="NDR reason">
              <option value="">All NDR reasons</option>
              <option value="CUSTOMER_NOT_REACHABLE">Customer unreachable</option>
              <option value="ADDRESS_ISSUE">Address issue</option>
              <option value="FUTURE_DELIVERY_REQUESTED">Future delivery</option>
              <option value="CUSTOMER_REFUSED">Customer refused</option>
              <option value="COD_NOT_READY">COD not ready</option>
            </Select>

            <Select name="status" defaultValue={status} aria-label="TMS status">
              <option value="">All statuses</option>
              <option value="NDR">Open NDR</option>
              <option value="REATTEMPT_SCHEDULED">Re-attempt scheduled</option>
              <option value="RTO_CONFIRMED">RTO confirmed</option>
              <option value="DELIVERED">Delivered</option>
            </Select>

            <Select name="brand" defaultValue={brand} aria-label="Brand">
              <option value="">All brands</option>
              {data.brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5 items-center">
            <Select name="contactStatus" defaultValue={contactStatus} aria-label="Contact status">
              <option value="">Any contact status</option>
              <option value="contacted">Contacted</option>
              <option value="uncontacted">Uncontacted</option>
            </Select>

            <Input
              type="date"
              name="dateFrom"
              defaultValue={dateFrom}
              aria-label="Attempted from date"
              className="text-xs"
            />
            <Input
              type="date"
              name="dateTo"
              defaultValue={dateTo}
              aria-label="Attempted to date"
              className="text-xs"
            />

            <label className="flex items-center gap-2 text-xs font-medium text-foreground/85 cursor-pointer px-1">
              <input
                type="checkbox"
                name="humanOnly"
                value="true"
                defaultChecked={humanOnly}
                className="h-4 w-4 rounded border-border accent-[var(--primary)]"
              />
              Human intervention
            </label>

            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" className="flex-1">
                Apply filters
              </Button>
              {hasFilters && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/shipments">Reset</Link>
                </Button>
              )}
            </div>
          </div>
        </form>
      </Card>

      {/* Results Table */}
      {configured && data.rows.length > 0 ? (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>AWB / Location</TableHead>
                <TableHead>Brand</TableHead>
                <TableHead>NDR Reason</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Outcome</TableHead>
                <TableHead>Updated (IST)</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <Link
                      href={`/shipments/${encodeURIComponent(s.awb)}`}
                      className="font-mono text-xs font-semibold text-primary hover:underline"
                    >
                      {s.awb}
                    </Link>
                    <p className="font-mono text-[10px] text-subtle-foreground">
                      {s.address_city} · {s.address_pincode}
                    </p>
                  </TableCell>
                  <TableCell className="text-xs font-medium text-foreground whitespace-nowrap">
                    {s.brand_name}
                  </TableCell>
                  <TableCell className="text-xs text-foreground/80 whitespace-nowrap">
                    {humanizeReasonCode(s.reason_code)}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={s.tms_status} optedOut={s.opted_out} />
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        s.needsHuman
                          ? "warning"
                          : s.contactStatus === "contacted"
                            ? "info"
                            : "secondary"
                      }
                    >
                      {s.needsHuman
                        ? "Needs Human"
                        : s.contactStatus === "contacted"
                          ? "Contacted"
                          : "Pending"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                    {s.agentOutcome ? (
                      <span className="capitalize">
                        {s.agentOutcome.replaceAll("_", " ")}
                      </span>
                    ) : (
                      <span className="text-subtle-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                    {formatDateTimeIst(s.updated_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      {s.latestConversationId ? (
                        <Button asChild variant="outline" size="sm" className="h-7 px-2.5 text-[11px]">
                          <Link
                            href={`/conversations?id=${encodeURIComponent(s.latestConversationId)}`}
                          >
                            <MessageSquare className="h-3 w-3" />
                            Thread
                          </Link>
                        </Button>
                      ) : (
                        <StartChatButton awb={s.awb} optedOut={s.opted_out} />
                      )}
                      <ShipmentDrawerTrigger awb={s.awb} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-t border-border bg-surface-elevated px-4 py-3 text-xs text-muted-foreground">
            <span className="tabular-nums">
              Showing {data.rows.length} of{" "}
              {data.total.toLocaleString("en-IN")} shipments · page {data.page}{" "}
              of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              {data.page > 1 && (
                <Button asChild variant="outline" size="sm">
                  <Link href={buildPageHref(data.page - 1)}>Previous</Link>
                </Button>
              )}
              {data.page < totalPages && (
                <Button asChild variant="outline" size="sm">
                  <Link href={buildPageHref(data.page + 1)}>Next</Link>
                </Button>
              )}
            </div>
          </div>
        </Card>
      ) : (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title={
            configured ? "No matching shipments found" : "Shipments unavailable"
          }
          description={
            configured
              ? "Adjust your filters or run npm run import:ndr / Sync TMS to load shipments."
              : "Configure Supabase credentials and run the schema migration to inspect shipments."
          }
        />
      )}
    </div>
  );
}

function StatusBadge({
  status,
  optedOut,
}: {
  status: string;
  optedOut: boolean;
}) {
  if (optedOut) return <Badge variant="danger">Opted Out</Badge>;
  switch (status) {
    case "REATTEMPT_SCHEDULED":
      return <Badge variant="success">Re-attempt</Badge>;
    case "RTO_CONFIRMED":
      return <Badge variant="danger">RTO</Badge>;
    case "DELIVERED":
      return <Badge variant="success">Delivered</Badge>;
    default:
      return <Badge variant="info">Open NDR</Badge>;
  }
}
