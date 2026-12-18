import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createDatabase } from "./database-fixture.mjs";
import { validateSettings } from "../src/features/settings/fields.ts";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

test("settings validation identifies invalid websites, timezones, countries and radii", () => {
  const business = form({
    name: "Studio",
    website: "https://user@example.test",
    language: "en",
    timezone: "nowhere",
  });
  assert.deepEqual(
    Object.keys(validateSettings("business", business)!.errors).sort(),
    ["timezone", "website"],
  );
  const market = form({ country: "123", radius: "201", limit: "0" });
  assert.deepEqual(
    Object.keys(validateSettings("market", market)!.errors).sort(),
    ["country", "limit", "radius"],
  );
  const valid = form({
    country: "in",
    city: "Pune",
    radius: "20",
    limit: "100",
    include: "agency\nagency",
  });
  assert.deepEqual(validateSettings("market", valid)!.errors, {});
  assert.equal(validateSettings("market", valid)!.values.country, "IN");
  assert.deepEqual(validateSettings("market", valid)!.values.include, [
    "agency",
  ]);
});

test("settings persist with tenant boundaries and immutable search versions", async (t) => {
  const db = await createDatabase();
  t.after(() => db.close());
  const owner = randomUUID();
  const viewer = randomUUID();
  await db.query(
    "insert into auth.users values ($1,'owner@test.io',now()),($2,'viewer@test.io',now())",
    [owner, viewer],
  );
  const login = (id: string) =>
    db.exec(
      `reset role; set request.jwt.claim.sub='${id}'; set role authenticated`,
    );
  const first = async <T>(sql: string, ...args: unknown[]) =>
    (await db.query<{ value: T }>(sql, args)).rows[0]?.value;
  const save = (
    workspace: string,
    operation: string,
    payload: object = {},
    item: string | null = null,
  ) =>
    first<string>(
      "select save_workspace_settings($1,$2,$3,$4) value",
      workspace,
      operation,
      payload,
      item,
    );
  await login(owner);
  const team = await first<string>("select create_workspace('Studio') value");
  await save(team, "business", {
    name: "Studio",
    timezone: "Asia/Kolkata",
    services: ["SEO", "Web design"],
  });
  assert.equal(
    await first("select count(*)::int value from service_offerings"),
    2,
  );
  await save(team, "business", {
    name: "Studio 2",
    timezone: "Asia/Kolkata",
    services: ["SEO"],
  });
  assert.equal(
    await first("select details->>'name' value from business_profiles"),
    "Studio 2",
  );
  assert.equal(
    await first("select count(*)::int value from service_offerings"),
    1,
  );
  const criteria = { country: "IN", city: "Pune", radius: 20, limit: 50 };
  await assert.rejects(
    save(team, "market", { ...criteria, radius: 500 }),
    /Invalid market/,
  );
  const market = await save(team, "market", criteria);
  await save(team, "market", { country: "FR", city: "Paris", limit: 25 });
  await save(team, "exclusions", {
    domains: ["example.com"],
    companies: ["Sample Studio"],
  });
  const search = await save(team, "search", {
    name: "Agency",
    marketId: market,
    query: "web",
  });
  await save(team, "market", { ...criteria, city: "Mumbai" }, market);
  await save(team, "exclusions", { domains: [], companies: [] });
  await save(
    team,
    "search",
    { name: "Agency revised", marketId: market, query: "site" },
    search,
  );
  const copy = await save(team, "duplicate", {}, search);
  await save(team, "archive", {}, search);
  assert.equal(
    await first(
      "select archived value from saved_searches where id=$1",
      search,
    ),
    true,
  );
  assert.equal(
    await first("select name value from saved_searches where id=$1", copy),
    "Agency revised (copy)",
  );
  assert.equal(
    await first(
      "select criteria->'market'->>'city' value from search_versions where search_id=$1 and version=1",
      search,
    ),
    "Pune",
  );
  assert.equal(
    await first(
      "select criteria->'market'->>'city' value from search_versions where search_id=$1",
      copy,
    ),
    "Mumbai",
  );
  assert.equal(
    await first(
      "select jsonb_array_length(criteria->'exclusions') value from search_versions where search_id=$1 and version=1",
      search,
    ),
    2,
  );
  await assert.rejects(
    db.exec("update search_versions set criteria='{}'"),
    /permission denied/,
  );
  assert.equal(
    await first(
      "select count(*)::int value from audit_events where action='settings.search'",
    ),
    2,
  );

  await login(viewer);
  const other = await first<string>("select create_workspace('Second') value");
  assert.equal(
    await first("select count(*)::int value from business_profiles"),
    0,
  );
  assert.equal(
    await first("select count(*)::int value from search_versions"),
    0,
  );
  await assert.rejects(
    save(other, "search", { name: "Wrong market", marketId: market }),
    /Unavailable/,
  );
  await assert.rejects(save(team, "archive", {}, copy), /Unavailable/);
  await db.exec("reset role");
  await db.query(
    "insert into public.memberships(workspace_id,user_id,role) values ($1,$2,'viewer')",
    [team, viewer],
  );
  await login(viewer);
  assert.equal(
    await first("select count(*)::int value from target_markets"),
    2,
  );
  await assert.rejects(save(team, "market", criteria), /Unavailable/);
});
