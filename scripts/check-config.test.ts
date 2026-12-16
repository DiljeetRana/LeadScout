import test from "node:test";
import assert from "node:assert/strict";
import {getSupabaseStatus} from "../src/lib/config.ts";
test("missing credentials leave the foundation unconfigured",()=>{assert.equal(getSupabaseStatus({}),"not configured")});
test("malformed and unsafe URLs are rejected",()=>{for(const url of ["bad","http://example.com","javascript:alert(1)"]){assert.equal(getSupabaseStatus({NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"test"}),"not configured")}});
test("valid configuration reports presence without proving connectivity",()=>{assert.equal(getSupabaseStatus({NEXT_PUBLIC_SUPABASE_URL:"https://project.supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"test"}),"configured")});
