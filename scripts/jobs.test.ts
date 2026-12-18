import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createDatabase } from "./database-fixture.mjs";
import { retryDelaySeconds } from "../src/features/jobs/retry.ts";

type Claim = {
  workspace: string;
  id: string;
  token: string;
  checkpoint: number;
  progress: { cursor: string } | null;
  attempt: number;
};

test("retry delay backs off with jitter and honors bounded Retry-After", () => {
  assert.equal(
    retryDelaySeconds(2, 0, () => 0.5),
    8,
  );
  assert.equal(
    retryDelaySeconds(3, 45, () => 0),
    45,
  );
  assert.equal(
    retryDelaySeconds(3, 999_999, () => 0),
    86_400,
  );
});

test("durable queue reconciles retries, leases, cancellation, and tenant boundaries", async (t) => {
  const db = await createDatabase();
  t.after(() => db.close());
  const alice = randomUUID(),
    bob = randomUUID();
  const value = async <T>(sql: string, ...params: unknown[]) =>
    (await db.query<{ value: T }>(sql, params)).rows[0]?.value;
  const login = (user: string) =>
    db.exec(
      `reset role; set request.jwt.claim.sub='${user}'; set role authenticated`,
    );
  const service = () => db.exec("reset role; set role service_role");
  const root = () => db.exec("reset role");
  const claim = () => value<Claim | null>("select claim_job() value");
  const manage = (
    workspace: string,
    operation: string,
    request: string | null = null,
    job: string | null = null,
    minutes: number | null = null,
  ) =>
    value<string>(
      "select manage_job($1,$2,$3,$4,$5) value",
      workspace,
      operation,
      request,
      job,
      minutes,
    );
  const finish = (item: Claim, outcome: string, delay = 0) =>
    value<boolean>(
      "select finish_job($1,$2,$3,$4,$5,$6) value",
      item.workspace,
      item.id,
      item.token,
      outcome,
      delay,
      outcome === "checkpoint" ? { cursor: "page-2" } : null,
    );
  const expire = async () => {
    await root();
    await db.exec(
      "update private.job_outbox set lease_until=now()-interval '1 second' where lease_token is not null",
    );
    await service();
  };

  await db.query(
    "insert into auth.users values ($1,'alice@example.invalid',now()),($2,'bob@example.invalid',now())",
    [alice, bob],
  );
  await login(alice);
  const team = await value<string>("select create_workspace('Team') value");
  const key = randomUUID();
  const job = await manage(team, "enqueue", key);
  assert.equal(await manage(team, "enqueue", key), job);
  assert.equal(
    await value("select count(*)::int value from usage_reservations"),
    1,
  );
  await assert.rejects(claim(), /permission denied/);
  await assert.rejects(
    db.exec("update jobs set state='succeeded'"),
    /permission denied/,
  );
  await login(bob);
  const other = await value<string>("select create_workspace('Other') value");
  assert.equal(await value("select count(*)::int value from jobs"), 0);
  await assert.rejects(manage(team, "cancel", null, job), /denied/);
  await assert.rejects(manage(other, "cancel", null, job), /Unavailable/);

  await service();
  const first = (await claim())!;
  assert.equal(first.id, job);
  assert.equal(await claim(), null);
  await expire();
  const reissued = (await claim())!;
  assert.equal(reissued.id, job);
  assert.equal(reissued.attempt, 2);
  assert.equal(await finish(first, "success"), false);
  assert.equal(
    await finish({ ...reissued, workspace: other }, "success"),
    false,
  );
  assert.equal(await finish(reissued, "checkpoint"), true);
  const page = (await claim())!;
  assert.equal(page.checkpoint, 1);
  assert.equal(await finish(page, "rate_limited", 90), true);
  assert.equal(await claim(), null);
  await root();
  await db.exec("update private.job_outbox set available_at=now()");
  await service();
  const recovered = (await claim())!;
  assert.equal(recovered.checkpoint, 1);
  assert.deepEqual(recovered.progress, { cursor: "page-2" });
  assert.equal(await finish(recovered, "heartbeat"), true);
  assert.equal(await finish(recovered, "success"), true);
  assert.equal(await finish(recovered, "success"), false);
  await login(alice);
  assert.equal(
    await value("select state value from jobs where id=$1", job),
    "succeeded",
  );
  assert.equal(
    await value(
      "select count(*)::int value from usage_reservations where settled_at is null",
    ),
    0,
  );

  const cancelled = await manage(team, "enqueue", randomUUID());
  await service();
  const cancelledClaim = (await claim())!;
  assert.equal(cancelledClaim.id, cancelled);
  await login(alice);
  await manage(team, "cancel", null, cancelled);
  await service();
  assert.equal(await finish(cancelledClaim, "success"), false);

  await login(alice);
  const dead = await manage(team, "enqueue", randomUUID());
  await service();
  for (let index = 1; index <= 5; index++) {
    const attempt = (await claim())!;
    assert.equal(attempt.attempt, index);
    await expire();
  }
  assert.deepEqual(await claim(), { recovered: true });
  await login(alice);
  assert.equal(
    await value("select state value from jobs where id=$1", dead),
    "dead",
  );
  const replay = await manage(team, "replay", randomUUID(), dead);
  assert.notEqual(replay, dead);
  await manage(team, "cancel", null, replay);
  await manage(team, "schedule", null, null, 15);
  await root();
  await db.exec(
    "update public.job_schedules set next_run_at=now() where enabled",
  );
  await service();
  assert.equal(await value("select dispatch_job_schedules() value"), 1);
  assert.equal(await value("select dispatch_job_schedules() value"), 0);
});

test("reservations reject exhausted budgets and meter stable events once after lease recovery", async (t) => {
  const db = await createDatabase();
  t.after(() => db.close());
  const user = randomUUID();
  await db.query(
    "insert into auth.users values ($1,'budget@example.invalid',now())",
    [user],
  );
  const value = async <T>(sql: string, ...params: unknown[]) =>
    (await db.query<{ value: T }>(sql, params)).rows[0]?.value;
  await db.exec(`set request.jwt.claim.sub='${user}'`);
  const team = await value<string>("select create_workspace('Budget') value");
  await db.query("insert into job_budgets values($1,10,10,8,8)", [team]);
  const enqueue = (request: string, estimate: number) =>
    value(
      "select private.enqueue_job($1,$2,'paid_fixture','fixture',$3,$3) value",
      team,
      request,
      estimate,
    );
  const key = randomUUID();
  const job = await enqueue(key, 8);
  assert.equal(await enqueue(key, 8), job);
  await assert.rejects(enqueue(randomUUID(), 9), /Budget exceeded/);
  await assert.rejects(enqueue(randomUUID(), 3), /Budget exceeded/);
  const first = (await value<Claim>("select claim_job() value"))!;
  const bill = (claim: Claim, amount: number) =>
    value(
      "select private.meter_job_event($1,$2,$3,'stable-provider-event',$4,$4) value",
      claim.workspace,
      claim.id,
      claim.token,
      amount,
    );
  assert.equal(await bill(first, 4), true);
  await assert.rejects(bill(first, 5), /Metering conflict/);
  await assert.rejects(enqueue(randomUUID(), 3), /Budget exceeded/);
  await db.exec(
    "update private.job_outbox set lease_until=now()-interval '1 second'",
  );
  const recovered = (await value<Claim>("select claim_job() value"))!;
  assert.equal(await bill(first, 4), false);
  assert.equal(await bill(recovered, 4), true);
  assert.equal(await value("select count(*)::int value from usage_ledger"), 1);
  await assert.rejects(
    value(
      "select private.meter_job_event($1,$2,$3,'too-much',5,5) value",
      team,
      job,
      recovered.token,
    ),
    /Reservation exceeded/,
  );
  assert.equal(
    await value(
      "select finish_job($1,$2,$3,'success') value",
      team,
      job,
      recovered.token,
    ),
    true,
  );
  assert.ok(await enqueue(randomUUID(), 6));
  assert.equal(
    await value("select sum(cost_micros)::int value from usage_ledger"),
    4,
  );
});
