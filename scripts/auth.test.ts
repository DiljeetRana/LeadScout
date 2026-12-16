import test from "node:test";
import assert from "node:assert/strict";
import {
  safeNext,
  trustedOrigin,
  emailSchema,
  passwordSchema,
} from "../src/lib/auth/validation.ts";
import { authorizeWorkspace, can } from "../src/lib/auth/authorization.ts";
test("redirect validation blocks external, encoded, malformed, and unexpected paths", () => {
  for (const path of [
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/%2f%2fevil.example",
    "/app/../..//evil.example",
    "/app\nheader",
    "/%ZZ",
    "/app#fragment",
    "/api/secret",
  ])
    assert.equal(safeNext(path), "/app", path);
  assert.equal(
    safeNext("/invites/accept?token=abc"),
    "/invites/accept?token=abc",
  );
  assert.equal(safeNext("/reset-password"), "/reset-password");
});
test("trusted origin requires HTTPS except local development", () => {
  assert.equal(trustedOrigin("https://app.example"), "https://app.example");
  assert.equal(trustedOrigin("http://localhost:3000"), "http://localhost:3000");
  for (const origin of [
    "http://app.example",
    "https://app.example/path",
    "https://evil@app.example",
    undefined,
  ])
    assert.throws(() => trustedOrigin(origin));
});
test("credential validation normalizes email and enforces password boundaries", () => {
  assert.equal(emailSchema.parse(" User@Example.com "), "user@example.com");
  assert.throws(() => emailSchema.parse("bad"));
  assert.throws(() => passwordSchema.parse("short"));
  assert.throws(() => passwordSchema.parse("a".repeat(129)));
  assert.equal(
    passwordSchema.parse("long-test-password"),
    "long-test-password",
  );
});
test("server authorization asks for verified membership in the requested workspace", async () => {
  let checked: string[] = [];
  const lookup = async (user: string, workspace: string) => {
    checked = [user, workspace];
    return workspace === "mine" ? { role: "viewer" as const } : null;
  };
  await assert.rejects(() =>
    authorizeWorkspace("user", "other", "read", lookup),
  );
  assert.deepEqual(checked, ["user", "other"]);
  await assert.rejects(() =>
    authorizeWorkspace("user", "mine", "manage", lookup),
  );
  assert.equal(
    (await authorizeWorkspace("user", "mine", "read", lookup)).role,
    "viewer",
  );
  assert.equal(can("admin", "ownership"), false);
  assert.equal(can("owner", "ownership"), true);
});
