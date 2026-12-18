import type { ProviderCapabilities } from "../../server/provider-contracts.ts";

const endpoint = "https://www.wikidata.org/w/api.php";
const agent = "LeadScout/0.1 (https://github.com/DiljeetRana/LeadScout)";
const businessTypes = new Set([
  "Q4830453",
  "Q783794",
  "Q6881511",
  "Q891723",
  "Q167037",
  "Q2912174",
]);
export const attribution = "Wikidata (CC0 structured data)";
export const policyVersion = "wikidata-cc0-v1";
const rights = {
  status: "verified",
  attribution,
  retentionSeconds: 365 * 86400,
  allowedUses: ["display", "store"],
} as const;
export const capabilities: ProviderCapabilities = {
  fields: Object.fromEntries(
    [
      "name",
      "website",
      "country",
      "city",
      "region",
      "category",
      "address",
      "phone",
    ].map((key) => [key, rights]),
  ),
  filters: ["country", "city", "region", "keywords", "industry", "exclusions"],
  requestsPerMinute: "unknown",
  costUnit: "No provider charge",
};
export const estimate = { providerMicros: 0, credits: 0 };
export const resultCap = 30;
export const pageCap = 4;

type Claim = { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } };
type Entity = {
  labels?: Record<string, { value?: string }>;
  claims?: Record<string, Claim[]>;
};
type ResponsePayload = {
  entities?: Record<string, Entity>;
  search?: { id?: string }[];
  "search-continue"?: number;
  error?: { code?: string };
};
export type DiscoveryCriteria = {
  query: string;
  market: {
    country: string;
    city?: string;
    region?: string;
    industries?: string[];
    include?: string[];
    exclude?: string[];
    radius?: number;
    limit: number;
  };
  exclusions: { kind: string; value: string }[];
};
export type DiscoveryResult = {
  sourceId: string;
  name: string;
  domain: string | null;
  website: string | null;
  country: string;
  city: string | null;
  region: string | null;
  category: string | null;
  address: string | null;
  phone: string | null;
  observedAt: string;
};

export class WikidataError extends Error {
  readonly category: "timeout" | "rate_limited" | "temporary";
  readonly retryAfter: number;
  constructor(category: WikidataError["category"], retryAfter = 0) {
    super(category);
    this.category = category;
    this.retryAfter = retryAfter;
  }
}

const entityId = (value: unknown): value is string =>
  typeof value === "string" && /^Q[1-9][0-9]*$/.test(value);
const itemId = (value: unknown) => {
  const id =
    value && typeof value === "object" && "id" in value ? value.id : null;
  return entityId(id) ? id : null;
};
const normalized = (value: string) =>
  value.normalize("NFKC").trim().toLocaleLowerCase("en");
const text = (value: unknown, max = 250) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
const label = (entity?: Entity) => text(entity?.labels?.en?.value);
function claims(entity: Entity | undefined, property: string): unknown[] {
  const values = (entity?.claims?.[property] ?? []).filter(
    (row) => row.rank !== "deprecated",
  );
  const preferred = values.filter((row) => row.rank === "preferred");
  return (preferred.length ? preferred : values).map(
    (row) => row.mainsnak?.datavalue?.value,
  );
}
const firstItem = (entity: Entity | undefined, property: string) =>
  claims(entity, property).map(itemId).find(Boolean) ?? null;
function websiteOf(value: unknown) {
  if (typeof value !== "string" || value.length > 500) return null;
  try {
    const url = new URL(value);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      !url.hostname.includes(".")
    )
      return null;
    return {
      website: url.href,
      domain: url.hostname
        .toLowerCase()
        .replace(/^www\./, "")
        .replace(/\.$/, ""),
    };
  } catch {
    return null;
  }
}

export function searchTerm(criteria: DiscoveryCriteria) {
  return (
    criteria.query.trim() ||
    criteria.market.include?.[0]?.trim() ||
    criteria.market.industries?.[0]?.trim() ||
    ""
  ).slice(0, 120);
}

export async function searchWikidata(
  criteria: DiscoveryCriteria,
  cursor: number | null,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<{ items: DiscoveryResult[]; nextCursor: number | null }> {
  const call = async (params: Record<string, string>) => {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
      format: "json",
      formatversion: "2",
      maxlag: "5",
      ...params,
    }).toString();
    try {
      const response = await request(url, {
        signal,
        redirect: "error",
        cache: "no-store",
        headers: {
          "User-Agent": agent,
          "Api-User-Agent": agent,
          Accept: "application/json",
        },
      });
      if (response.status === 429 || response.status === 503) {
        const header = response.headers.get("retry-after");
        const seconds =
          Number(header) ||
          (header ? Math.ceil((Date.parse(header) - Date.now()) / 1000) : 0);
        throw new WikidataError(
          "rate_limited",
          Math.max(5, Number.isFinite(seconds) ? seconds : 0),
        );
      }
      if (!response.ok) throw new WikidataError("temporary");
      const payload = (await response.json()) as ResponsePayload;
      if (
        payload.error?.code === "maxlag" ||
        payload.error?.code === "ratelimited"
      )
        throw new WikidataError("rate_limited", 5);
      if (payload.error) throw new WikidataError("temporary");
      return payload;
    } catch (error) {
      if (error instanceof WikidataError) throw error;
      throw new WikidataError(signal.aborted ? "timeout" : "temporary");
    }
  };

  const term = searchTerm(criteria);
  if (!term) throw new Error("A search term is required.");
  const result = await call({
    action: "wbsearchentities",
    search: term,
    language: "en",
    type: "item",
    limit: "10",
    continue: String(cursor ?? 0),
  });
  const ids = [
    ...new Set((result.search ?? []).map((row) => row.id).filter(entityId)),
  ].slice(0, 10);
  const fetchEntities = async (items: string[]) =>
    items.length
      ? ((
          await call({
            action: "wbgetentities",
            ids: items.join("|"),
            props: "labels|claims",
            languages: "en",
          })
        ).entities ?? {})
      : {};
  const entities = await fetchEntities(ids);
  const refs = new Set<string>();
  for (const id of ids)
    for (const property of ["P17", "P159", "P131", "P452"]) {
      const item = firstItem(entities[id], property);
      if (item) refs.add(item);
    }
  const labels = await fetchEntities([...refs]);
  const { market, exclusions } = criteria;
  const items: DiscoveryResult[] = [];
  for (const sourceId of ids) {
    const entity = entities[sourceId];
    const name = label(entity);
    if (
      !name ||
      !claims(entity, "P31").some((value) =>
        businessTypes.has(itemId(value) ?? ""),
      )
    )
      continue;
    const countryId = firstItem(entity, "P17");
    const country = countryId
      ? text(claims(labels[countryId], "P297")[0], 2)
      : null;
    if (country !== market.country) continue;
    const cityId = firstItem(entity, "P159");
    const regionId = firstItem(entity, "P131");
    const industryId = firstItem(entity, "P452");
    const city = cityId ? label(labels[cityId]) : null;
    const region = regionId ? label(labels[regionId]) : null;
    const category = industryId ? label(labels[industryId]) : null;
    if (market.city && normalized(city ?? "") !== normalized(market.city))
      continue;
    if (market.region && normalized(region ?? "") !== normalized(market.region))
      continue;
    if (
      market.industries?.length &&
      !market.industries.some((value) =>
        normalized(category ?? "").includes(normalized(value)),
      )
    )
      continue;
    const haystack = normalized(
      [name, category, city, region].filter(Boolean).join(" "),
    );
    if (market.include?.some((value) => !haystack.includes(normalized(value))))
      continue;
    if (market.exclude?.some((value) => haystack.includes(normalized(value))))
      continue;
    const website = claims(entity, "P856").map(websiteOf).find(Boolean);
    if (
      exclusions.some((row) => {
        const value = normalized(row.value);
        if (row.kind === "company") return value === normalized(name);
        const domain = website?.domain;
        return (
          row.kind === "domain" &&
          domain &&
          (domain === value || domain.endsWith("." + value))
        );
      })
    )
      continue;
    const phone =
      text(claims(entity, "P1329")[0], 50)?.replace(/[\s().-]/g, "") ?? null;
    const address = claims(entity, "P6375")[0];
    items.push({
      sourceId,
      name,
      domain: website?.domain ?? null,
      website: website?.website ?? null,
      country,
      city,
      region,
      category,
      address: text(
        address && typeof address === "object" && "text" in address
          ? address.text
          : address,
      ),
      phone: phone && /^\+[1-9]\d{6,14}$/.test(phone) ? phone : null,
      observedAt: new Date().toISOString(),
    });
  }
  const next = result["search-continue"];
  return {
    items,
    nextCursor:
      typeof next === "number" && Number.isInteger(next) && next > (cursor ?? 0)
        ? next
        : null,
  };
}
