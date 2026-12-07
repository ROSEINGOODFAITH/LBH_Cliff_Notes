import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY_CONFIG } from "../src/lib/key/config";
import * as pools from "../src/lib/key/pools";

// Replaces the Phase 1 pool tests. The quarterly bonus is tested in
// key-bonus.test.ts and The Big Win in key-bigwin.test.ts.
test("removed mechanics are gone from config and code", () => {
  const cfg = KEY_CONFIG as Record<string, unknown>;
  for (const gone of ["ultaBottleMultiplier", "armyPool", "bigWinPool", "loungeUrl"]) assert.equal(gone in cfg, false, `${gone} should be removed`);
  assert.deepEqual(Object.keys(pools), []); // the old pool math module is an empty pointer
  // What replaced them:
  assert.equal(KEY_CONFIG.quarterlyBonus.topN, 10);
  assert.equal(KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd, 3);
  assert.equal(KEY_CONFIG.bigWin.unlockBottles, 15_000);
  assert.equal(KEY_CONFIG.bigWin.hardCapPct, 0.05);
  assert.deepEqual([...KEY_CONFIG.payouts.methods], ["paypal", "venmo", "store_credit"]);
  assert.equal(KEY_CONFIG.payouts.storeCreditBonus, 0.25);
});
