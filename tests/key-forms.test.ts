import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * A form control named "id" shadows the form element's own `id`. React reads `form.id` when it adds the pressed
 * button to the submitted data, so with such a control the button's name/value is silently dropped: a form with
 * two buttons (Approve / Not now) then always runs its default branch. Never name a field "id".
 */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

test("no form field is named \"id\" (it would make React drop which button was pressed)", () => {
  const bad = [...walk("src/app"), ...walk("src/components")].filter((p) => /name=["\']id["\']|name=\{["\']id["\']\}/.test(readFileSync(p, "utf8")));
  assert.deepEqual(bad, []);
});
