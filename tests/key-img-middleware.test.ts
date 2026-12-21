import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Stored images (/key/img/....png) must still run through Clerk middleware, or the image route
// cannot tell who is signed in and answers "Not found" to everyone.
test("middleware matcher covers stored image paths", () => {
  const src = readFileSync(new URL("../src/middleware.ts", import.meta.url), "utf8");
  assert.match(src, /"\/key\/img\/\(\.\*\)"/);
});
