export type ProviderRights =
  | { status: "unknown" }
  | {
      status: "verified";
      attribution: string;
      retentionSeconds: number;
      allowedUses: readonly ("display" | "store" | "export" | "outreach")[];
    };

export type ProviderCapabilities = {
  fields: Readonly<Record<string, ProviderRights>>;
  filters: readonly string[] | "unknown";
  requestsPerMinute: number | "unknown";
  costUnit: string | "unknown";
};

export type CostEstimate = { providerMicros: number; credits: number };
type ProviderContext = { idempotencyKey: string; signal: AbortSignal };
type Page<T> = { items: T[]; nextCursor: string | null };
type Business = {
  name: string;
  sourceUrl: string;
  observedAt: string;
  website?: string;
};
type Contact = {
  value: string;
  kind: "email" | "phone";
  sourceUrl: string;
  observedAt: string;
};
type AuditEvidence = {
  check: string;
  status: "observed" | "unknown";
  sourceUrl: string;
  observedAt: string;
};
type SendResult =
  | { state: "accepted"; receiptId: string }
  | { state: "unknown"; reference: string };

interface Provider<Input, Output> {
  capabilities: ProviderCapabilities;
  estimate(input: Input): CostEstimate | "unknown";
  run(input: Input, context: ProviderContext): Promise<Output>;
}

export type DiscoveryProvider = Provider<
  { market: Record<string, unknown>; cursor?: string },
  Page<Business>
>;
export type ContactProvider = Provider<
  { website: string; cursor?: string },
  Page<Contact>
>;
export type WebsiteAuditProvider = Provider<
  { website: string },
  AuditEvidence[]
>;
export type GenerationProvider = Provider<
  { instructions: string; evidence: readonly AuditEvidence[] },
  { draft: string }
>;
export type SendingProvider = Provider<
  { approvedMessageId: string },
  SendResult
> & {
  reconcile(reference: string, signal: AbortSignal): Promise<SendResult>;
};
