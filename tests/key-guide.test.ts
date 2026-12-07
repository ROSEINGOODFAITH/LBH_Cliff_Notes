import { test } from "node:test";
import assert from "node:assert/strict";
import { GUIDE, guideText } from "../src/lib/key/guide";
import { KEY_CONFIG } from "../src/lib/key/config";

test("the guide has its three sections and the Always strip", () => {
  assert.equal(GUIDE.dont.cards.length, 5);
  assert.ok(GUIDE.hooks.list.length >= 8 && GUIDE.hooks.list.length <= 10);
  assert.ok(GUIDE.angles.list.length >= 6 && GUIDE.angles.list.length <= 8);
  assert.equal(GUIDE.always.items.length, 3);
  assert.equal(new Set(GUIDE.hooks.list.map((h) => h.line)).size, GUIDE.hooks.list.length);
  // Every hook feeling is used, and the hooks name LBH scents.
  assert.deepEqual([...new Set(GUIDE.hooks.list.map((h) => h.feel))].sort(), ["Attraction", "Confidence", "Curiosity", "Memory", "Surprise"]);
  const scents = new Set(GUIDE.hooks.list.map((h) => h.scent));
  for (const s of ["Contact Sports", "E-Mochi", "Not Vanilla", "Rocket Man", "Cannoli", "Pulse"]) assert.ok(scents.has(s), s);
  const text = guideText();
  assert.ok(text.includes(KEY_CONFIG.disclosureTags[0]));
  assert.ok(text.includes("Key QR"));
  assert.ok(text.includes("link, not just the code"));
});

test("guide copy rules: no percentages or dollar figures, no claims, no other brands, ask before filming", () => {
  const text = guideText();
  assert.doesNotMatch(text, /%|\bpercent/i);
  assert.doesNotMatch(text, /\$\s?\d|\b\d+\s?(dollars|bucks)\b/i);
  assert.doesNotMatch(text, /pheromone|aphrodisiac|irresistible|makes (him|her|them|people|you)|proven|guarantee|clinically|anxiety|sleep better|heals?/i);
  assert.doesNotMatch(text, /\b(earn|earnings|commission|payout|bonus|paid|income)\b/i);
  assert.doesNotMatch(text, /\b(dupe|knock-?off|better than|cheaper than|smells like [A-Z][a-z]+ by)\b/i);
  // Anything about filming another person comes with "ask first".
  assert.match(text, /Ask them first/);
  assert.doesNotMatch(text, /without (asking|telling them)|secretly film|hidden camera/i);
});
