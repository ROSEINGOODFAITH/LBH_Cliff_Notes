/**
 * The Ulta stores with a Laurel Bath House ENDCAP (the end-of-aisle display) for the endcap week.
 *
 * GENERATED DATA. DO NOT HAND-EDIT THE LIST. Made from Ulta's planogram export
 * (76 rows, POG Category "FRAG REIMAGINE EC6", POG Effective Date From 2026-12-27,
 * POG Status "Pending" on every row): the "Store - Number" column, sorted. Every
 * one of the 76 is already on the door list in ulta-doors.ts (checked when this
 * file was made; tests/key-endcap.test.ts checks it again), so the street, city,
 * state and ZIP come from that list and are never copied twice. When Ulta sends a
 * new export, replace ENDCAP_STORE_NUMS with its store numbers and run the tests.
 *
 * Ulta warned some stores may be late setting the endcap up, which is why the
 * finder says "Call the store before you go."
 *
 * The week's end date is KEY_CONFIG.inStoreVideo.week.endsAt (one value).
 */
import { ULTA_DOORS, searchUltaDoors, ultaDoor, type UltaDoor } from "./ulta-doors";

/** Where the list came from, for the Back Room and the tests. */
export const ENDCAP_SOURCE = { export: "Ulta POG export, FRAG REIMAGINE EC6", effectiveFrom: "2026-12-27", rows: 76 } as const;

export const ENDCAP_STORE_NUMS: readonly string[] = [
  "33", "35", "37", "58", "69", "70", "77", "98", "132", "177", "180", "205", "210", "227", "252", "264",
  "272", "286", "295", "296", "302", "303", "347", "363", "365", "383", "384", "388", "397", "398", "402", "403",
  "406", "409", "414", "415", "417", "437", "448", "452", "521", "525", "528", "532", "545", "546", "554", "556",
  "571", "596", "655", "670", "719", "749", "755", "758", "767", "778", "781", "783", "784", "789", "798", "1033",
  "1078", "1082", "1088", "1101", "1136", "1138", "1142", "1151", "1153", "1162", "1638", "2055",
];

const NUMS = new Set(ENDCAP_STORE_NUMS);

/** "ARLINGTON" → "Arlington" (a few doors on the list are in capitals); anything else is left as it is. */
export function cityLabel(city: string): string {
  return city === city.toUpperCase() ? city.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : city;
}

/** The endcap stores as doors (from the door list), sorted by state, city, street. */
export const ENDCAP_DOORS: readonly UltaDoor[] = ULTA_DOORS.filter((d) => NUMS.has(d.num))
  .map((d) => ({ ...d, city: cityLabel(d.city) }))
  .sort((a, b) => a.state.localeCompare(b.state) || a.city.localeCompare(b.city) || a.street.localeCompare(b.street));

/** Endcap store numbers that are NOT on the door list (should be none). */
export function endcapMissingFromDoors(): string[] {
  return ENDCAP_STORE_NUMS.filter((n) => !ultaDoor(n));
}

export function isEndcapStore(num: string | null | undefined): boolean {
  return NUMS.has((num ?? "").trim());
}

/**
 * The finder's search: city, state (code or name) or ZIP, over the endcap stores only.
 * An empty search lists every endcap store. A full 5-digit ZIP with no store in it
 * falls back to the nearest ones by ZIP: same first 3 digits, then 2, then 1, then
 * closest number (rough, but no maps and no location prompt).
 */
export function findEndcapStores(query: string, limit = 100): UltaDoor[] {
  const q = query.trim();
  if (!q) return ENDCAP_DOORS.slice(0, limit);
  const hits = searchUltaDoors(q, limit, ENDCAP_DOORS);
  const zip = /^\d{5}$/.test(q) ? Number(q) : null;
  if (hits.length || zip === null) return hits;
  for (const len of [3, 2, 1]) {
    const near = ENDCAP_DOORS.filter((d) => d.zip.slice(0, len) === q.slice(0, len));
    if (near.length) return byZipDistance(near, zip).slice(0, Math.min(limit, 8));
  }
  return byZipDistance([...ENDCAP_DOORS], zip).slice(0, Math.min(limit, 5));
}

function byZipDistance(doors: UltaDoor[], zip: number): UltaDoor[] {
  return doors.sort((a, b) => Math.abs(Number(a.zip) - zip) - Math.abs(Number(b.zip) - zip));
}

/** What every endcap-week video needs so it works as an ad. Everything else is up to the creator. */
export const ENDCAP_MUST_HAVES = [
  "Our endcap (or our shelf) is clearly in frame, so people see we're at Ulta.",
  "Pick up a bottle and smell it. A real moment, not a pitch.",
  "Say where it is, like \"it's at Ulta right now.\"",
] as const;

/** The same three must-haves as a picture each: an icon, two or three words, one short line. */
export const ENDCAP_FILM_TILES = [
  { icon: "shelf", title: "Endcap in frame", line: "Or our shelf." },
  { icon: "bottle", title: "Smell a bottle", line: "A real moment." },
  { icon: "quote", title: "Say \"it's at Ulta\"", line: "Say where it is." },
] as const;

/** Starter hooks for the endcap videos. Creators can use any hook they think grabs. */
export const ENDCAP_HOOKS = [
  "Run to Ulta before this endcap is gone.",
  "This fragrance brand is run by a husband and wife. They started it out of their house 2 years ago, and now they're on endcaps at Ulta.",
] as const;
