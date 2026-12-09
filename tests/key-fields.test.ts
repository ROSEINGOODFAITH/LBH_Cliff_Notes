/**
 * iPhone Safari zooms the whole page when the cursor lands in a field whose
 * text is smaller than 16px. This reads the creator screens' source and fails
 * if any text field is styled smaller, or if the base rule is removed.
 * (It cannot see the rendered page; the rendered sizes are checked in QA.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
const MIN = 16;

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx$/.test(e.name) ? [path.join(dir, e.name)] : []));
}

/** Every <input>/<textarea>/<select> opening tag in a file, as source text. */
function fieldTags(src: string): string[] {
  const out: string[] = [];
  const re = /<(input|textarea|select)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = m.index;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    out.push(src.slice(m.index, i + 1));
  }
  return out;
}

test("creator text fields are never styled under 16px (no zoom on iPhone)", () => {
  const dirs = [path.join(ROOT, "src/app/(key)"), path.join(ROOT, "src/components/key")];
  let seen = 0;
  for (const file of dirs.flatMap(files)) {
    const src = fs.readFileSync(file, "utf8");
    for (const tag of fieldTags(src)) {
      if (/type="(hidden|checkbox|radio|file)"/.test(tag)) continue;
      seen++;
      const where = `${path.relative(ROOT, file)}: ${tag.slice(0, 80).replace(/\s+/g, " ")}`;
      for (const size of tag.matchAll(/fontSize:\s*(\d+(?:\.\d+)?)/g)) assert.ok(Number(size[1]) >= MIN, `${where} has fontSize ${size[1]}`);
      // A shared style object (style={field} or {...field}): check where it is defined in the same file.
      for (const ref of tag.matchAll(/style=\{\{?\s*(?:\.\.\.)?([A-Za-z_]\w*)\b/g)) {
        const def = new RegExp(`const ${ref[1]}\\b[^=]*=\\s*\\{([^}]*)\\}`).exec(src);
        const size = def && /fontSize:\s*(\d+(?:\.\d+)?)/.exec(def[1]);
        if (size) assert.ok(Number(size[1]) >= MIN, `${where} uses ${ref[1]} with fontSize ${size[1]}`);
      }
    }
  }
  // The shopper's Receipt Drop went from ten typed fields to one (email) in Dec 2026, so the floor is lower.
  assert.ok(seen >= 12, `expected to find the creator fields, found ${seen}`);
});

test("the stylesheet keeps the 16px floor for creator fields", () => {
  const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
  assert.match(css, /\.key-app:not\(\.key-admin\) :where\(input, textarea, select\) \{ font-size: 16px; \}/);
  const kInput = /\.key-app \.k-input \{[^}]*font-size:\s*(\d+)px/.exec(css);
  assert.ok(kInput && Number(kInput[1]) >= MIN, "`.k-input` must be 16px or more");
  // Zoom is prevented by size, never by locking pinch-zoom.
  for (const file of files(path.join(ROOT, "src/app"))) assert.doesNotMatch(fs.readFileSync(file, "utf8"), /maximumScale|userScalable|user-scalable|maximum-scale/, `${path.relative(ROOT, file)} must not disable zoom`);
});
