import { test } from "node:test";
import assert from "node:assert/strict";
import { BRIEFS, FIRST_BRIEF, briefText, findBrief, renderBrief } from "../src/lib/key/briefs";
import { defaultMonthScents } from "../src/lib/key/path";
import { inStoreBonusLabel } from "../src/lib/key/instore";

const rendered = () => renderBrief(FIRST_BRIEF, { scents: defaultMonthScents().map((s) => s.name), videoBonus: inStoreBonusLabel() });

test("the first brief renders every section, with eight hooks", () => {
  const b = rendered();
  assert.equal(b.title, "Make the moment");
  assert.equal(b.lead, "Show a moment where a Laurel Bath House scent belongs, and make people want to be in it. The format, the story and the edit are yours.");
  assert.deepEqual(
    [b.rules.title, b.hooks.title, b.basics.title, b.sendBack.title, b.paid.title],
    ["The only rules", "Hooks", "The basics", "What to send back", "How you're paid"],
  );
  assert.equal(b.rules.items.length, 4);
  assert.equal(b.hooks.items.length, 8);
  assert.deepEqual(
    b.hooks.items.map((h) => h.label),
    ["Series", "Curiosity", "Identity / POV", "Story", "Hot take", "Question", "Pattern break", "Reaction"],
  );
  for (const h of b.hooks.items) assert.ok(h.example.trim().length > 0, h.label);
  assert.equal(b.hooks.test, "The test we use: if the first two seconds could belong to any brand's video, it isn't the hook yet.");
  assert.equal(b.basics.items.length, 2);
  assert.equal(b.sendBack.items.length, 2);
  assert.equal(b.paid.items.length, 2);
  assert.deepEqual(b.cta, { label: "Add your post", href: "/key/submit" });
});

test("scents and the video bonus come from config, not typed in", () => {
  const b = rendered();
  assert.equal(b.basics.items[1], "Any of this month's scents: Cannoli, E-Mochi, Not Vanilla, Pulse.");
  assert.equal(b.paid.items[1], "Filmed inside an Ulta store, it can also qualify for the $200 in-store video bonus (approved videos only).");
  // A different month and bonus flow straight through.
  const other = renderBrief(FIRST_BRIEF, { scents: ["Rocket Man", "Contact Sports"], videoBonus: "$150" });
  assert.match(other.basics.items[1], /: Rocket Man, Contact Sports\.$/);
  assert.match(other.paid.items[1], /the \$150 in-store/);
  // No placeholder is left, and the source brief is untouched.
  assert.doesNotMatch(briefText(b), /\{|\}/);
  assert.match(FIRST_BRIEF.basics.items[1], /\{scents\}/);
});

test("briefs are list-ready: unique slugs, found by slug", () => {
  assert.equal(new Set(BRIEFS.map((x) => x.slug)).size, BRIEFS.length);
  assert.equal(findBrief("make-the-moment"), FIRST_BRIEF);
  assert.equal(findBrief("nope"), null);
  assert.equal(BRIEFS[0], FIRST_BRIEF);
});
