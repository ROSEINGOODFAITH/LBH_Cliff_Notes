import { test } from "node:test";
import assert from "node:assert/strict";
import { bigWinLedger, bigWinMemberShare, bigWinStatus, bigWinWhatIf, compactDollars, pctLabel } from "../src/lib/key/bigwin";
import { KEY_CONFIG } from "../src/lib/key/config";

test("locked until the army has sold 15,000 bottles", () => {
  assert.equal(KEY_CONFIG.bigWin.unlockBottles, 15_000);
  const s = bigWinStatus(13_400);
  assert.equal(s.unlocked, false);
  assert.equal(s.bottlesToUnlock, 1_600);
  assert.equal(s.armySharePct, 0);
  assert.ok(Math.abs(s.progress - 13_400 / 15_000) < 1e-9);
  assert.deepEqual(s.next, { bottles: 15_000, pct: 0.01 });
});

test("army share grows with army sales and never passes the 5% hard cap", () => {
  assert.equal(bigWinStatus(15_000).unlocked, true);
  assert.equal(bigWinStatus(15_000).armySharePct, 0.01);
  assert.equal(bigWinStatus(39_999).armySharePct, 0.01);
  assert.equal(bigWinStatus(40_000).armySharePct, 0.02);
  assert.equal(bigWinStatus(76_000).armySharePct, 0.03);
  assert.equal(bigWinStatus(125_000).armySharePct, 0.04);
  const top = bigWinStatus(999_999);
  assert.equal(top.armySharePct, KEY_CONFIG.bigWin.hardCapPct);
  assert.equal(top.next, null);
  assert.equal(top.bottlesToUnlock, 0);
  assert.equal(top.progress, 1);
  const capped = bigWinStatus(10, { unlockBottles: 5, ladder: [{ bottles: 5, pct: 0.2 }], hardCapPct: 0.05 });
  assert.equal(capped.armySharePct, 0.05);
});

test("ledger: each member's share of army lifetime bottles", () => {
  const l = bigWinLedger([
    { memberId: "lena", bottles: 2_410 },
    { memberId: "ari", bottles: 1_980 },
    { memberId: "zero", bottles: 0 },
    { memberId: "rest", bottles: 9_010 },
  ]);
  assert.equal(l.totalBottles, 13_400);
  assert.equal(l.rows.length, 3);
  assert.equal(l.rows[0].memberId, "rest");
  assert.equal(pctLabel(l.rows.find((r) => r.memberId === "lena")!.share, 1), "18.0%");
  assert.ok(Math.abs(l.rows.reduce((s, r) => s + r.share, 0) - 1) < 1e-9);
  assert.equal(bigWinMemberShare(0, 100), 0);
  assert.equal(bigWinMemberShare(5, 0), 0);
});

test("what-if example: $20M sale × 2% army share = $400K; 10% of army bottles = $40K", () => {
  const e = KEY_CONFIG.bigWin.example;
  const w = bigWinWhatIf(e.saleCents, e.armyPct, e.memberShare);
  assert.equal(w.armyCents, 40_000_000);
  assert.equal(w.memberCents, 4_000_000);
  assert.equal(compactDollars(e.saleCents), "$20M");
  assert.equal(compactDollars(w.armyCents), "$400K");
  assert.equal(compactDollars(w.memberCents), "$40K");
  // The cap applies to what-ifs too.
  assert.equal(bigWinWhatIf(1_000_000, 0.5, 1).armyCents, 50_000);
});

/* ------------------------------------------- "not available yet" stamp */

test("The Big Win stamp: one constant, word for word, on every creator screen that names The Big Win", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  assert.equal(KEY_CONFIG.bigWin.stamp, "IN PROGRESS. NOT AVAILABLE YET", "David's decision (Dec 8 2026)");
  const root = path.join(import.meta.dirname, "..");
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx$/.test(e.name) ? [path.join(d, e.name)] : []));
  const files = [...walk(path.join(root, "src/app/(key)")), ...walk(path.join(root, "src/components/key"))];
  const naming = files.filter((f) => {
    const src = fs
      .readFileSync(f, "utf8")
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    return /Big Win|terms\.bigWin/.test(src);
  });
  // The Big Win's own screen ("The Big <span>Win.</span>") and the Lounge (any post that names it) are checked by name.
  for (const own of ["src/app/(key)/key/big-win/page.tsx", "src/app/(key)/key/lounge/page.tsx"]) naming.push(path.join(root, own));
  assert.ok(naming.length >= 7, `expected the Big Win on several screens, found ${naming.length}`);
  for (const f of naming) {
    const src = fs.readFileSync(f, "utf8");
    const ok = /<BigWinStamp\b/.test(src) || /export function BigWinStamp\b/.test(src);
    assert.ok(ok, `${path.relative(root, f)} names The Big Win but has no <BigWinStamp />`);
  }
  // Nothing else types the words: they come from the one constant.
  for (const f of files) assert.equal(fs.readFileSync(f, "utf8").includes("NOT AVAILABLE YET"), false, `${path.relative(root, f)} types the stamp words instead of reading KEY_CONFIG.bigWin.stamp`);
});
