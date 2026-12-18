import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createDatabase } from "./database-fixture.mjs";
const A = "10000000-0000-4000-8000-000000000001",
  B = "10000000-0000-4000-8000-000000000002",
  C = "10000000-0000-4000-8000-000000000003",
  D = "10000000-0000-4000-8000-000000000004",
  E = "10000000-0000-4000-8000-000000000005";
const token = "a".repeat(64),
  hash = createHash("sha256").update(token).digest("hex");
test("migration, RLS, RPC authorization, and tenancy invariants", async (t) => {
  const db = await createDatabase();
  try {
    await db.query(
      "insert into auth.users values ($1,$2,now()),($3,$4,now()),($5,$6,now()),($7,$8,now()),($9,$10,null)",
      [
        A,
        "a@example.com",
        B,
        "b@example.com",
        C,
        "c@example.com",
        D,
        "d@example.com",
        E,
        "e@example.com",
      ],
    );
    async function actor(id: string, role = "authenticated") {
      await db.exec(`reset role;set role ${role};`);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
    }
    async function denied(sql: string, params: unknown[] = []) {
      await assert.rejects(() => db.query(sql, params));
    }
    await actor(A);
    const wa = (
      await db.query<{ id: string }>(
        "select public.create_workspace('Alpha') as id",
      )
    ).rows[0].id;
    await actor(B);
    const wb = (
      await db.query<{ id: string }>(
        "select public.create_workspace('Beta') as id",
      )
    ).rows[0].id;
    await t.test(
      "members see only their workspace and cannot forge workspace context",
      async () => {
        await actor(A);
        assert.deepEqual(
          (await db.query("select id from public.workspaces")).rows,
          [{ id: wa }],
        );
        assert.equal(
          (
            await db.query(
              "select * from public.memberships where workspace_id=$1",
              [wb],
            )
          ).rows.length,
          0,
        );
        await denied("select public.update_workspace($1,$2,$3)", [
          wb,
          "Hacked",
          "UTC",
        ]);
        await denied("select public.transfer_workspace($1,$2)", [wb, A]);
      },
    );
    await t.test(
      "anonymous and unverified users cannot create or read private workspaces",
      async () => {
        await actor("", "anon");
        await denied("select * from public.workspaces");
        await denied("select public.create_workspace('Bad')");
        await actor(E);
        await denied("select public.create_workspace('Bad')");
      },
    );
    await t.test(
      "direct writes, self promotion, and audit forgery are denied",
      async () => {
        await actor(A);
        await denied(
          "update public.memberships set role='owner' where workspace_id=$1",
          [wb],
        );
        await denied("delete from public.memberships where workspace_id=$1", [
          wa,
        ]);
        await denied(
          "insert into public.audit_events(workspace_id,action) values($1,'forged')",
          [wa],
        );
        await denied("select private.record_event($1,$2)", [wa, "forged"]);
        await denied("select public.change_member_role($1,$2,'admin')", [
          wa,
          A,
        ]);
      },
    );
    await t.test(
      "invitation is email bound, hashed, and consumed once",
      async () => {
        await actor(A);
        await db.query(
          "select public.issue_invitation($1,'c@example.com','member',$2)",
          [wa, hash],
        );
        await denied("select token_hash from public.invitations");
        await actor(B);
        await denied("select public.accept_invitation($1)", [token]);
        await actor(C);
        assert.equal(
          (
            await db.query<{ id: string }>(
              "select public.accept_invitation($1) as id",
              [token],
            )
          ).rows[0].id,
          wa,
        );
        await denied("select public.accept_invitation($1)", [token]);
        assert.equal(
          (await db.query("select * from public.workspaces where id=$1", [wb]))
            .rows.length,
          0,
        );
        await db.query("select public.save_profile('Charlie')");
        await actor(A);
        assert.equal(
          (
            await db.query<{ display_name: string }>(
              "select display_name from public.profiles where id=$1",
              [C],
            )
          ).rows[0].display_name,
          "Charlie",
        );
        await actor(B);
        assert.equal(
          (await db.query("select * from public.profiles where id=$1", [C]))
            .rows.length,
          0,
        );
      },
    );
    await t.test(
      "member cannot manage workspace, invite, elevate, or transfer",
      async () => {
        await actor(C);
        await denied("select public.update_workspace($1,'Bad','UTC')", [wa]);
        await denied(
          "select public.issue_invitation($1,'d@example.com','admin',$2)",
          [wa, "b".repeat(64)],
        );
        await denied("select public.change_member_role($1,$2,'admin')", [
          wa,
          C,
        ]);
        await denied("select public.transfer_workspace($1,$2)", [wa, C]);
      },
    );
    await t.test(
      "viewer has read only workspace access and can leave safely",
      async () => {
        await actor(A);
        await db.query("select public.change_member_role($1,$2,'viewer')", [
          wa,
          C,
        ]);
        await actor(C);
        assert.equal(
          (await db.query("select * from public.workspaces where id=$1", [wa]))
            .rows.length,
          1,
        );
        await denied("select public.update_workspace($1,'Bad','UTC')", [wa]);
        await db.query("select public.remove_member($1,$2)", [wa, C]);
        assert.equal(
          (await db.query("select * from public.workspaces where id=$1", [wa]))
            .rows.length,
          0,
        );
      },
    );
    await t.test(
      "owner cannot leave or be removed until transfer",
      async () => {
        await actor(A);
        await denied("select public.remove_member($1,$2)", [wa, A]);
        await db.query(
          "select public.issue_invitation($1,'c@example.com','member',$2)",
          [wa, createHash("sha256").update("c".repeat(64)).digest("hex")],
        );
        await actor(C);
        await db.query("select public.accept_invitation($1)", ["c".repeat(64)]);
        await actor(A);
        await db.query("select public.transfer_workspace($1,$2)", [wa, C]);
        assert.equal(
          (
            await db.query<{ role: string }>(
              "select role from public.memberships where workspace_id=$1 and user_id=$2",
              [wa, C],
            )
          ).rows[0].role,
          "owner",
        );
        await denied("select public.remove_member($1,$2)", [wa, C]);
        await denied("select public.transfer_workspace($1,$2)", [wa, A]);
      },
    );
    await t.test(
      "expired and revoked invitations cannot be accepted",
      async () => {
        await actor(C);
        for (const c of ["d", "e"])
          await db
            .query(
              "select public.issue_invitation($1,'d@example.com','member',$2)",
              [wa, createHash("sha256").update(c.repeat(64)).digest("hex")],
            )
            .then(async () => {
              await db.exec("reset role");
              if (c === "d")
                await db.query(
                  "update public.invitations set expires_at=now()-interval '1 minute' where token_hash=$1",
                  [createHash("sha256").update(c.repeat(64)).digest("hex")],
                );
              else
                await db.query(
                  "update public.invitations set revoked_at=now() where token_hash=$1",
                  [createHash("sha256").update(c.repeat(64)).digest("hex")],
                );
              await actor(D);
              await denied("select public.accept_invitation($1)", [
                c.repeat(64),
              ]);
              await actor(C);
            });
      },
    );
    await t.test(
      "admin cannot promote, remove, or invite another admin",
      async () => {
        await actor(A);
        await denied(
          "select public.issue_invitation($1,'d@example.com','admin',$2)",
          [wa, "f".repeat(64)],
        );
        await denied("select public.change_member_role($1,$2,'admin')", [
          wa,
          C,
        ]);
        await denied("select public.remove_member($1,$2)", [wa, C]);
        await denied("select public.change_member_role($1,$2,'viewer')", [
          wa,
          C,
        ]);
      },
    );
    await t.test("an admin cannot modify a peer admin", async () => {
      const peerToken = "0".repeat(64);
      await actor(C);
      await db.query(
        "select public.issue_invitation($1,'d@example.com','admin',$2)",
        [wa, createHash("sha256").update(peerToken).digest("hex")],
      );
      await actor(D);
      await db.query("select public.accept_invitation($1)", [peerToken]);
      await actor(A);
      await denied("select public.change_member_role($1,$2,'viewer')", [wa, D]);
      await denied("select public.remove_member($1,$2)", [wa, D]);
      await actor(C);
      await db.query("select public.remove_member($1,$2)", [wa, D]);
    });
    await t.test("invitation from a removed manager is invalid", async () => {
      await actor(A);
      await db.query(
        "select public.issue_invitation($1,'d@example.com','viewer',$2)",
        [wa, createHash("sha256").update("f".repeat(64)).digest("hex")],
      );
      await actor(C);
      await db.query("select public.remove_member($1,$2)", [wa, A]);
      await actor(D);
      await denied("select public.accept_invitation($1)", ["f".repeat(64)]);
    });
    await t.test("profile mutations bind to the current user", async () => {
      await actor(A);
      await db.query("select public.save_profile('Alice')");
      await actor(B);
      await db.query("select public.save_profile('Bob')");
      assert.equal(
        (await db.query("select * from public.profiles where id=$1", [A])).rows
          .length,
        0,
      );
      await denied(
        "update public.profiles set display_name='Bad' where id=$1",
        [A],
      );
    });
    await t.test(
      "shared rate limiter fails closed beyond threshold and cannot be bypassed anonymously",
      async () => {
        await actor("", "anon");
        await denied("select public.consume_auth_limit($1,2,900)", [
          "1".repeat(64),
        ]);
        await actor("", "service_role");
        for (const expected of [true, true, false]) {
          assert.equal(
            (
              await db.query<{ ok: boolean }>(
                "select public.consume_auth_limit($1,2,900) as ok",
                ["1".repeat(64)],
              )
            ).rows[0].ok,
            expected,
          );
        }
      },
    );
  } finally {
    await db.close();
  }
});
