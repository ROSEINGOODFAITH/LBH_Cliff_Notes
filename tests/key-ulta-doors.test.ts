import { test } from "node:test";
import assert from "node:assert/strict";
import { ULTA_DOORS, searchUltaDoors, ultaDoor, ultaDoorLabel } from "../src/lib/key/ulta-doors";

test("the door list is the 140 Ulta stores that carry Laurel Bath House, each store number once", () => {
  assert.equal(ULTA_DOORS.length, 140);
  assert.equal(new Set(ULTA_DOORS.map((d) => d.num)).size, 140);
  for (const d of ULTA_DOORS) {
    assert.match(d.num, /^\d+$/);
    assert.match(d.zip, /^\d{5}$/);
    assert.match(d.state, /^[A-Z]{2}$/);
    assert.ok(d.city.length > 0 && d.street.length > 0);
  }
  assert.equal(new Set(ULTA_DOORS.map((d) => d.state)).size, 35);
});

test("a store number is looked up exactly; anything else is not a Laurel Bath House store", () => {
  const first = ULTA_DOORS[0];
  assert.equal(ultaDoor(first.num), first);
  assert.equal(ultaDoor(` ${first.num} `), first);
  assert.equal(ultaDoor("0"), null);
  assert.equal(ultaDoor("Scottsdale"), null);
  assert.equal(ultaDoor(""), null);
  assert.equal(ultaDoor(null), null);
  assert.equal(ultaDoorLabel({ num: "33", street: "9019 E. Talking Stick Way", city: "Scottsdale", state: "AZ", zip: "85250" }), "Ulta #33 · Scottsdale, AZ");
});

test("search by city, state or ZIP as you type", () => {
  assert.deepEqual(searchUltaDoors(""), []);
  assert.deepEqual(searchUltaDoors("   "), []);
  const byCity = searchUltaDoors("scotts");
  assert.ok(byCity.length >= 1 && byCity.every((d) => d.city.toLowerCase().includes("scotts")));
  assert.equal(searchUltaDoors("Scottsdale")[0].city, "Scottsdale");
  const byZip = searchUltaDoors("85250");
  assert.deepEqual(byZip.map((d) => d.num), ["33"]);
  assert.ok(searchUltaDoors("852").every((d) => d.zip.startsWith("852")));
  const az = searchUltaDoors("AZ", 200);
  assert.ok(az.length >= 3 && az.every((d) => d.state === "AZ"));
  assert.deepEqual(searchUltaDoors("arizona", 200).map((d) => d.num).sort(), az.map((d) => d.num).sort());
  assert.ok(searchUltaDoors("phoenix az").every((d) => d.city === "Phoenix" && d.state === "AZ"));
  assert.ok(searchUltaDoors("a", 5).length <= 5);
  assert.deepEqual(searchUltaDoors("zzzzzz"), []);
});
