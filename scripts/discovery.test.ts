import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createDatabase } from "./database-fixture.mjs";
import {
  searchWikidata,
  WikidataError,
  type DiscoveryCriteria,
} from "../src/features/discovery/wikidata.ts";

const statement = (value: unknown) => [
  { rank: "normal", mainsnak: { datavalue: { value } } },
];
const item = (id: string) => statement({ id });
const labels = (value: string) => ({ en: { value } });

test("Wikidata adapter preserves source identity, paginates, filters and leaves missing fields unknown", async () => {
  const calls: URL[] = [];
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(url);
    assert.equal(init?.redirect, "error");
    assert.match(
      new Headers(init?.headers).get("user-agent") ?? "",
      /LeadScout/,
    );
    if (url.searchParams.get("action") === "wbsearchentities") {
      return Response.json({
        search: [
          { id: "Q100" },
          { id: "Q100" },
          { id: "Q200" },
          { id: "Q300" },
        ],
        "search-continue": 11,
      });
    }
    if (calls.length === 2)
      return Response.json({
        entities: {
          Q100: {
            labels: labels("Example Software"),
            claims: {
              P31: item("Q783794"),
              P17: item("Q1"),
              P159: item("Q2"),
              P452: item("Q3"),
            },
          },
          Q200: {
            labels: labels("Example Software excluded"),
            claims: {
              P31: item("Q783794"),
              P17: item("Q1"),
              P159: item("Q2"),
              P452: item("Q3"),
              P856: statement("https://www.blocked.example/"),
            },
          },
          Q300: {
            labels: labels("Elsewhere"),
            claims: {
              P31: item("Q783794"),
              P17: item("Q4"),
              P159: item("Q2"),
              P452: item("Q3"),
            },
          },
        },
      });
    return Response.json({
      entities: {
        Q1: { claims: { P297: statement("IN") } },
        Q2: { labels: labels("Pune") },
        Q3: { labels: labels("Software industry") },
        Q4: { claims: { P297: statement("FR") } },
      },
    });
  };
  const criteria: DiscoveryCriteria = {
    query: "Example Software",
    market: {
      country: "IN",
      city: "Pune",
      industries: ["software"],
      limit: 10,
    },
    exclusions: [{ kind: "domain", value: "blocked.example" }],
  };
  const result = await searchWikidata(
    criteria,
    1,
    AbortSignal.timeout(1000),
    request,
  );
  assert.equal(result.nextCursor, 11);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].sourceId, "Q100");
  assert.equal(result.items[0].website, null);
  assert.equal(result.items[0].country, "IN");
  assert.equal(result.items[0].phone, null);
  await assert.rejects(
    searchWikidata(
      criteria,
      null,
      AbortSignal.timeout(1000),
      async () =>
        new Response(null, { status: 429, headers: { "Retry-After": "45" } }),
    ),
    (error: unknown) =>
      error instanceof WikidataError &&
      error.category === "rate_limited" &&
      error.retryAfter === 45,
  );
});

test("discovery commits are tenant scoped, lease checked, deduplicated and expire by policy", async (t) => {
  const db = await createDatabase();
  t.after(() => db.close());
  const owner = randomUUID(),
    outsider = randomUUID();
  const select = async <T>(sql: string, ...params: unknown[]) =>
    (await db.query<{ value: T }>(sql, params)).rows[0]?.value;
  const login = (user: string) =>
    db.exec(
      `reset role; set request.jwt.claim.sub='${user}'; set role authenticated`,
    );
  const service = () => db.exec("reset role; set role service_role");
  const launch = (
    workspace: string,
    op: string,
    itemId: string,
    key: string | null = randomUUID(),
  ) =>
    select<string>(
      "select manage_discovery($1,$2,$3,$4) value",
      workspace,
      op,
      itemId,
      key,
    );
  type Lease = {
    id: string;
    token: string;
    checkpoint: number;
    progress: { cursor: number } | null;
  };
  const claim = () => select<Lease>("select claim_job() value");
  const commit = (
    workspace: string,
    lease: Lease,
    rows: object[],
    next: number | null = null,
  ) =>
    select<boolean>(
      "select commit_discovery_page($1,$2,$3,$4,$5) value",
      workspace,
      lease.id,
      lease.token,
      JSON.stringify(rows),
      next,
    );

  await db.query(
    "insert into auth.users values ($1,'a@example.invalid',now()),($2,'b@example.invalid',now())",
    [owner, outsider],
  );
  await login(owner);
  const workspace = await select<string>(
    "select create_workspace('Discovery') value",
  );
  const market = await select<string>(
    "select save_workspace_settings($1,'market',$2) value",
    workspace,
    { country: "IN", limit: 4 },
  );
  const search = await select<string>(
    "select save_workspace_settings($1,'search',$2) value",
    workspace,
    { name: "Original", marketId: market, query: "Example" },
  );
  const key = randomUUID();
  const run = await launch(workspace, "start", search, key);
  assert.equal(await launch(workspace, "start", search, key), run);
  await select(
    "select save_workspace_settings($1,'search',$2,$3) value",
    workspace,
    { name: "Changed", marketId: market, query: "Changed" },
    search,
  );
  assert.equal(
    await select(
      "select criteria->>'query' value from discovery_runs where id=$1",
      run,
    ),
    "Example",
  );
  await assert.rejects(claim(), /permission denied/);
  await login(outsider);
  const other = await select<string>("select create_workspace('Other') value");
  assert.equal(
    await select("select count(*)::int value from discovery_runs"),
    0,
  );
  await assert.rejects(launch(workspace, "cancel", run, null), /denied/);
  await assert.rejects(launch(other, "start", search), /Search unavailable/);
  await service();
  const first = await claim();
  assert.equal(first.id, run);
  const facts = {
    sourceId: "Q100",
    name: "Example Software",
    country: "IN",
    city: "Pune",
    website: null,
    domain: "example.invalid",
  };
  assert.equal(await commit(other, first, [facts]), false);
  assert.equal(await commit(workspace, first, [facts], 10), true);
  assert.equal(await commit(workspace, first, [facts], 10), false);
  const second = await claim();
  assert.deepEqual(second.progress, { cursor: 10 });
  assert.equal(
    await commit(workspace, second, [
      facts,
      { ...facts, sourceId: "Q200", city: "Mumbai" },
      { ...facts, sourceId: "Q300" },
    ]),
    true,
  );
  await login(owner);
  assert.equal(
    await select("select result_count value from discovery_runs"),
    3,
  );
  assert.equal(await select("select count(*)::int value from leads"), 3);
  assert.equal(
    await select("select count(*)::int value from duplicate_reviews"),
    1,
  );
  assert.equal(
    await select(
      "select provenance->'fields'->'website' value from leads where provider_id='Q100'",
    ),
    null,
  );
  assert.deepEqual(
    await select(
      "select provenance->'fields'->'name'->'allowedUses' value from leads where provider_id='Q100'",
    ),
    ["display", "store"],
  );
  const lead = await select<string>(
    "select id value from leads where provider_id='Q100'",
  );
  await select(
    "select manage_lead($1,$2,'correct_website','https://example.invalid','https://example.invalid/about') value",
    workspace,
    lead,
  );
  assert.equal(
    await select("select website value from leads where id=$1", lead),
    null,
  );
  assert.equal(
    await select(
      "select website value from lead_website_corrections where lead_id=$1",
      lead,
    ),
    "https://example.invalid",
  );

  const retryable = await launch(workspace, "start", search);
  await service();
  const inflight = await claim();
  assert.equal(inflight.id, retryable);
  await login(owner);
  await launch(workspace, "cancel", retryable, null);
  const retry = await launch(workspace, "retry", retryable);
  assert.notEqual(retry, retryable);
  await service();
  assert.equal(await commit(workspace, inflight, [facts]), false);
  const retried = await claim();
  assert.equal(await commit(workspace, retried, [facts]), true);
  await login(owner);
  assert.equal(await select("select count(*)::int value from leads"), 3);
  await db.exec(
    "reset role; update leads set expires_at=now()-interval '1 day' where provider_id='Q100'",
  );
  await login(owner);
  assert.equal(await select("select count(*)::int value from leads"), 2);
  await service();
  assert.equal(await select("select purge_expired_discovery() value"), 1);
  await db.exec("reset role");
  assert.equal(
    await select(
      "select count(*)::int value from leads where name is null and provenance is null",
    ),
    1,
  );
});
