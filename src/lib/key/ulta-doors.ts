/**
 * The Ulta stores ("doors") that carry Laurel Bath House.
 *
 * GENERATED DATA. DO NOT HAND-EDIT. This mirrors the door list in the
 * website's `ulta-doors.js` (the list behind the public store locator), which
 * is generated from Ulta's door export: 140 doors across 35 states at the
 * time of this copy. When Ulta sends the next export, regenerate the website
 * list first, then regenerate this file from it.
 *
 * `num` is the Ulta store number (a string), `zip` a 5-digit string. The
 * website list also carries lat/lng; they are left out here on purpose (no
 * maps, no location prompts in The Key).
 *
 * Used for the in-store video bonus: the creator picks their store from this
 * list and the server refuses any store number that is not on it.
 * Tested in tests/key-ulta-doors.test.ts.
 */
export interface UltaDoor {
  num: string;
  street: string;
  city: string;
  state: string;
  zip: string;
}

export const ULTA_DOORS: readonly UltaDoor[] = [
  { num: "33", street: "9019 E. Talking Stick Way", city: "Scottsdale", state: "AZ", zip: "85250" },
  { num: "35", street: "1949 E. Camelback Road", city: "Phoenix", state: "AZ", zip: "85016" },
  { num: "37", street: "12867 N. Tatum Blvd.", city: "Phoenix", state: "AZ", zip: "85032" },
  { num: "58", street: "8368 S. Willow Street", city: "Lone Tree", state: "CO", zip: "80126" },
  { num: "69", street: "1560 S. Randall Road", city: "Geneva", state: "IL", zip: "60134" },
  { num: "70", street: "2780 S. Colorado Blvd.", city: "Denver", state: "CO", zip: "80222" },
  { num: "77", street: "16231 N. Scottsdale Road", city: "Scottsdale", state: "AZ", zip: "85254" },
  { num: "98", street: "3333 Preston Road", city: "Frisco", state: "TX", zip: "75034" },
  { num: "99", street: "2680 W. Chandler Blvd.", city: "Chandler", state: "AZ", zip: "85224" },
  { num: "108", street: "21001 N. Tatum Blvd., Suite 22", city: "Phoenix", state: "AZ", zip: "85050" },
  { num: "132", street: "1905 Calle Barcelona, Suite 11", city: "Carlsbad", state: "CA", zip: "92009" },
  { num: "151", street: "13499 S. Cleveland Avenue", city: "Fort Myers", state: "FL", zip: "33907" },
  { num: "176", street: "13707 West Bell Road", city: "Surprise", state: "AZ", zip: "85374" },
  { num: "177", street: "16970 West Blue Mound Road", city: "Brookfield", state: "WI", zip: "53005" },
  { num: "180", street: "19401 Alderwood Mall Pkwy", city: "Lynnwood", state: "WA", zip: "98036" },
  { num: "192", street: "1125 Woodruff Road", city: "Greenville", state: "SC", zip: "29607" },
  { num: "205", street: "4000 Retail Connection Way", city: "ARLINGTON", state: "TX", zip: "76018" },
  { num: "210", street: "7350 W. 191St St", city: "Tinley Park", state: "IL", zip: "60487" },
  { num: "227", street: "7265 Arroyo Crossing Parkway", city: "Las Vegas", state: "NV", zip: "89113" },
  { num: "252", street: "210 Ken Pratt Blvd.", city: "Longmont", state: "CO", zip: "80501" },
  { num: "264", street: "12430 K Plaza", city: "Omaha", state: "NE", zip: "68137" },
  { num: "272", street: "10740 Sw Village Parkway", city: "Port Saint Lucie", state: "FL", zip: "34987" },
  { num: "286", street: "7911 N. Blackstone Avenue", city: "Fresno", state: "CA", zip: "93720" },
  { num: "295", street: "9625 Crosshill Blvd.", city: "Jacksonville", state: "FL", zip: "32222" },
  { num: "296", street: "1004 N. Promenade Pkwy, Suite", city: "Casa Grande", state: "AZ", zip: "85194" },
  { num: "302", street: "1864 Joe Battle Blvd.", city: "El Paso", state: "TX", zip: "79936" },
  { num: "303", street: "813 Sunland Park Dr, Suite B", city: "El Paso", state: "TX", zip: "79912" },
  { num: "336", street: "5267 Highway 280", city: "Birmingham", state: "AL", zip: "35242" },
  { num: "347", street: "225 Adams", city: "Weatherford", state: "TX", zip: "76086" },
  { num: "363", street: "205 Palm Bay Road", city: "West Melbourne", state: "FL", zip: "32904" },
  { num: "365", street: "3201 Lawrence Road", city: "Wichita Falls", state: "TX", zip: "76308" },
  { num: "383", street: "1956 Pavilion Way", city: "Lexington", state: "KY", zip: "40509" },
  { num: "384", street: "10333 Indianapolis Blvd", city: "Highland", state: "IN", zip: "46322" },
  { num: "388", street: "1742 N. Loop 1604", city: "San Antonio", state: "TX", zip: "78232" },
  { num: "397", street: "8160 Park Lane", city: "Dallas", state: "TX", zip: "75231" },
  { num: "398", street: "3736 Center Park Drive", city: "West Jordan", state: "UT", zip: "84084" },
  { num: "400", street: "7231 Lake Street", city: "River Forest", state: "IL", zip: "60305" },
  { num: "402", street: "7757 N. Macarthur Blvd.", city: "IRVING", state: "TX", zip: "75063" },
  { num: "403", street: "12850 Memorial Drive", city: "Houston", state: "TX", zip: "77024" },
  { num: "406", street: "1001 Barnes Crossing Rd", city: "Tupelo", state: "MS", zip: "38804" },
  { num: "409", street: "4310 Buffalo Gap Road", city: "Abilene", state: "TX", zip: "79606" },
  { num: "414", street: "15800 East Briarwood Circle", city: "Aurora", state: "CO", zip: "80016" },
  { num: "415", street: "3096 N. Eastman Road", city: "Longview", state: "TX", zip: "75605" },
  { num: "417", street: "3835 N. Mall Avenue", city: "Fayetteville", state: "AR", zip: "72703" },
  { num: "437", street: "2442 W. Brandon Blvd", city: "Brandon", state: "FL", zip: "33511" },
  { num: "448", street: "21065 Biscayne Blvd", city: "Aventura", state: "FL", zip: "33180" },
  { num: "452", street: "1229 S. Lone Hill Avenue", city: "Glendora", state: "CA", zip: "91740" },
  { num: "489", street: "7310 Guilford Drive", city: "Frederick", state: "MD", zip: "21704" },
  { num: "493", street: "11040 Ne Evergreen Parkway", city: "Beaverton", state: "OR", zip: "97006" },
  { num: "521", street: "2660 N Josey Lane", city: "Carrollton", state: "TX", zip: "75007" },
  { num: "525", street: "1670 Larue Road", city: "Garden City", state: "KS", zip: "67846" },
  { num: "528", street: "5145 Peachtree Pkwy # 440", city: "Peachtree Corners", state: "GA", zip: "30092" },
  { num: "532", street: "3502 Metro Drive", city: "Council Bluffs", state: "IA", zip: "51501" },
  { num: "545", street: "1641-C East Monte Vista Avenue", city: "Vacaville", state: "CA", zip: "95688" },
  { num: "546", street: "8889 Gateway Blvd. West, Suite", city: "El Paso", state: "TX", zip: "79925" },
  { num: "554", street: "16908 Meridian East", city: "Puyallup", state: "WA", zip: "98375" },
  { num: "556", street: "1250 Baltimore Pike", city: "Springfield", state: "PA", zip: "19064" },
  { num: "571", street: "23735 Brazos Town Crossing", city: "Rosenberg", state: "TX", zip: "77471" },
  { num: "590", street: "8150 Ikea Blvd., Suite #5", city: "Charlotte", state: "NC", zip: "28262" },
  { num: "596", street: "1650 Airport Blvd.", city: "Pensacola", state: "FL", zip: "32504" },
  { num: "640", street: "1791 Oconee Connector, Suite 1", city: "Athens", state: "GA", zip: "30606" },
  { num: "654", street: "10 Brentwood Promenade Court", city: "Brentwood", state: "MO", zip: "63144" },
  { num: "655", street: "690 Collection Blvd.", city: "Oxnard", state: "CA", zip: "93036" },
  { num: "670", street: "6554 Towne Center Crossing", city: "Southaven", state: "MS", zip: "38671" },
  { num: "693", street: "1445 Klumac Road", city: "Salisbury", state: "NC", zip: "28147" },
  { num: "719", street: "1717 Eglin Street", city: "Rapid City", state: "SD", zip: "57701" },
  { num: "748", street: "4550 Pico Blvd., Suite C321", city: "Los Angeles", state: "CA", zip: "90019" },
  { num: "749", street: "1058 North Eisenhower Dr.", city: "Beckley", state: "WV", zip: "25801" },
  { num: "755", street: "131 E. Swedesford Road", city: "Exton", state: "PA", zip: "19341" },
  { num: "757", street: "2310 Park Center Drive, Ste #1", city: "Las Vegas", state: "NV", zip: "89135" },
  { num: "758", street: "18395 Tamiami Trail", city: "North Port", state: "FL", zip: "34287" },
  { num: "767", street: "900 East Fort Union Blvd. #52", city: "Midvale", state: "UT", zip: "84047" },
  { num: "778", street: "6587 North Riverside Drive", city: "Fresno", state: "CA", zip: "93722" },
  { num: "781", street: "1865 Palm Beach Lakes Blvd B21", city: "West Palm Beach", state: "FL", zip: "33401" },
  { num: "783", street: "357 Merhar Ave.", city: "Fairbanks", state: "AK", zip: "99701" },
  { num: "784", street: "2407 Claribel Rd.", city: "Riverbank", state: "CA", zip: "95367" },
  { num: "789", street: "9320 Sheridan Blvd.", city: "WESTMINSTER", state: "CO", zip: "80031" },
  { num: "798", street: "1781 S. Alameda Street", city: "Compton", state: "CA", zip: "90220" },
  { num: "1022", street: "2717 W. Expressway 83, Suite 1", city: "Harlingen", state: "TX", zip: "78552" },
  { num: "1033", street: "4126 Centerplace Drive", city: "Greeley", state: "CO", zip: "80634" },
  { num: "1078", street: "1736 Hwy 27 North", city: "Sebring", state: "FL", zip: "33870" },
  { num: "1082", street: "32295 Gratiot Ave. Space 680", city: "Roseville", state: "MI", zip: "48066" },
  { num: "1088", street: "19000 Limestone Commercial Dr.", city: "Pflugerville", state: "TX", zip: "78660" },
  { num: "1101", street: "5747 Sunnybrook Drive", city: "Sioux City", state: "IA", zip: "51106" },
  { num: "1136", street: "422 Marketplace Blvd.", city: "Selinsgrove", state: "PA", zip: "17870" },
  { num: "1138", street: "1300 N Ashland Ave, Frnt J", city: "Chicago", state: "IL", zip: "60622" },
  { num: "1142", street: "379 Henry Blvd", city: "Statesboro", state: "GA", zip: "30458" },
  { num: "1151", street: "120 Perimeter Center West, #20", city: "Dunwoody", state: "GA", zip: "30346" },
  { num: "1153", street: "3502 Tyler Street", city: "Riverside", state: "CA", zip: "92503" },
  { num: "1162", street: "800 E. Dimond Blvd., Suite 190", city: "Anchorage", state: "AK", zip: "99515" },
  { num: "1279", street: "1800 E. Franklin Street, #30", city: "Chapel Hill", state: "NC", zip: "27514" },
  { num: "1552", street: "40 Nevius Blvd Ste 200", city: "Skillman", state: "NJ", zip: "08558" },
  { num: "1638", street: "1328 Broadway", city: "New York", state: "NY", zip: "10001" },
  { num: "1847", street: "10435 Dixie Highway Unit 19", city: "Louisville", state: "KY", zip: "40272" },
  { num: "1852", street: "11915 Quaker Ave STE 300", city: "Lubbock", state: "TX", zip: "79424" },
  { num: "1857", street: "1600 Murphy Ave Ste C", city: "Donna", state: "TX", zip: "78537" },
  { num: "1875", street: "1385 N Verrado Way", city: "Buckeye", state: "AZ", zip: "85396" },
  { num: "1882", street: "17114 Slover Ave STE #E101", city: "Fontana", state: "CA", zip: "92337" },
  { num: "1888", street: "535 W Commerce", city: "Brownwood", state: "TX", zip: "76801" },
  { num: "1894", street: "3099 E Main St Ste A", city: "Russellville", state: "AR", zip: "72802" },
  { num: "1895", street: "1428 West Hunt Highway", city: "San Tan Valley", state: "AZ", zip: "85143" },
  { num: "1896", street: "750 42nd Avenue Dr", city: "Moline", state: "IL", zip: "61265" },
  { num: "1899", street: "620 Avenue Of The Americas Ste", city: "New York", state: "NY", zip: "10011" },
  { num: "2003", street: "2155 N Harris Blvd Unit 2", city: "Layton", state: "UT", zip: "84041" },
  { num: "2015", street: "3349 Monroe Ave Space 11", city: "Rochester", state: "NY", zip: "14618" },
  { num: "2020", street: "196 Covenant Dr", city: "Batesville", state: "MS", zip: "38606" },
  { num: "2021", street: "1625 Decatur Pike", city: "Athens", state: "TN", zip: "37303" },
  { num: "2022", street: "1937 Mineral Wells Ave", city: "Paris", state: "TN", zip: "38242" },
  { num: "2026", street: "1828 N. Causeway Blvd", city: "Mandeville", state: "LA", zip: "70471" },
  { num: "2028", street: "1500 E Village Way STE 2364", city: "Orange", state: "CA", zip: "92865" },
  { num: "2029", street: "11043 Westheimer Rd Ste A", city: "Houston", state: "TX", zip: "77042" },
  { num: "2035", street: "143 Edgewood Drive", city: "North Augusta", state: "SC", zip: "29841" },
  { num: "2039", street: "1330 SW E-W Connector STE 411", city: "Mableton", state: "GA", zip: "30106" },
  { num: "2040", street: "1265 Sergeant Jon Stiles Dr St", city: "Highlands Ranch", state: "CO", zip: "80129" },
  { num: "2046", street: "20426 US HWY 18 STE 500", city: "Apple Valley", state: "CA", zip: "92307" },
  { num: "2055", street: "800 S James Campbell Blvd #120", city: "Columbia", state: "TN", zip: "38401" },
  { num: "2056", street: "5410 San Bernardo Ave Ste 60", city: "Laredo", state: "TX", zip: "78041" },
  { num: "2057", street: "2300 Grand Cypress Dr", city: "Lutz", state: "FL", zip: "33559" },
  { num: "2058", street: "905 Old York Rd STE 200", city: "Jenkintown", state: "PA", zip: "19046" },
  { num: "2059", street: "125 Nw Loop 410 Unit 009", city: "San Antonio", state: "TX", zip: "78216" },
  { num: "2068", street: "820 W Johnson St", city: "Fond Du Lac", state: "WI", zip: "54935" },
  { num: "2075", street: "220 S. Route 59", city: "Naperville", state: "IL", zip: "60540" },
  { num: "2076", street: "2581 Battlefield Pkwy", city: "Fort Oglethorpe", state: "GA", zip: "30742" },
  { num: "2078", street: "2997 South 5600 West", city: "West Valley City", state: "UT", zip: "84120" },
  { num: "2080", street: "2010 Se Delaware Ave Ste 214", city: "Ankeny", state: "IA", zip: "50021" },
  { num: "2081", street: "2600 W 7th Street Ste 107", city: "Fort Worth", state: "TX", zip: "76107" },
  { num: "2083", street: "3119 E Main St", city: "Mohegan Lake", state: "NY", zip: "10547" },
  { num: "2090", street: "40 Plaza Way Suite 70", city: "Mountain Home", state: "AR", zip: "72653" },
  { num: "2091", street: "Se Corner Of I-45 @ Fm 1097", city: "Willis", state: "TX", zip: "77378" },
  { num: "2092", street: "830 W 78th St", city: "Chanhassen", state: "MN", zip: "55317" },
  { num: "2093", street: "3401 N. Miami Avenue #132", city: "Miami", state: "FL", zip: "33127" },
  { num: "2097", street: "3117 W Hwy 74 Ste 15", city: "Monroe", state: "NC", zip: "28110" },
  { num: "2098", street: "15320 Shawnee Mission Pkwy", city: "Shawnee", state: "KS", zip: "66217" },
  { num: "2099", street: "2200 S 10th St", city: "Mcallen", state: "TX", zip: "78503" },
  { num: "2101", street: "1655 N Expy", city: "Griffin", state: "GA", zip: "30223" },
  { num: "2102", street: "3000 Grapevine Mills Pkwy", city: "Grapevine", state: "TX", zip: "76051" },
  { num: "2103", street: "1645 Parkway STE 1140", city: "Sevierville", state: "TN", zip: "37862" },
  { num: "2106", street: "500 Connecticut Ave", city: "Norwalk", state: "CT", zip: "06854" },
  { num: "2121", street: "5280 Route 30 Ste 8", city: "Greensburg", state: "PA", zip: "15601" },
  { num: "2122", street: "396 Opry Mills Dr", city: "Nashville", state: "TN", zip: "37214" },
];

const BY_NUM: ReadonlyMap<string, UltaDoor> = new Map(ULTA_DOORS.map((d) => [d.num, d]));

/** The door for a store number, or null when it is not a Laurel Bath House Ulta store. */
export function ultaDoor(num: string | null | undefined): UltaDoor | null {
  return BY_NUM.get((num ?? "").trim()) ?? null;
}

/** "Ulta #33 · Scottsdale, AZ" */
export function ultaDoorLabel(d: UltaDoor): string {
  return `Ulta #${d.num} · ${d.city}, ${d.state}`;
}

const STATE_NAMES: Record<string, string> = {
  AL: "alabama", AK: "alaska", AZ: "arizona", AR: "arkansas", CA: "california", CO: "colorado", CT: "connecticut", DE: "delaware", DC: "district of columbia", FL: "florida",
  GA: "georgia", HI: "hawaii", ID: "idaho", IL: "illinois", IN: "indiana", IA: "iowa", KS: "kansas", KY: "kentucky", LA: "louisiana", ME: "maine",
  MD: "maryland", MA: "massachusetts", MI: "michigan", MN: "minnesota", MS: "mississippi", MO: "missouri", MT: "montana", NE: "nebraska", NV: "nevada", NH: "new hampshire",
  NJ: "new jersey", NM: "new mexico", NY: "new york", NC: "north carolina", ND: "north dakota", OH: "ohio", OK: "oklahoma", OR: "oregon", PA: "pennsylvania", RI: "rhode island",
  SC: "south carolina", SD: "south dakota", TN: "tennessee", TX: "texas", UT: "utah", VT: "vermont", VA: "virginia", WA: "washington", WV: "west virginia", WI: "wisconsin", WY: "wyoming",
};

/**
 * Search-as-you-type over the door list by city, state (code or name) or ZIP.
 * Every word typed has to match something on the door; a ZIP matches from its
 * first digits. An empty search returns nothing (the list only opens once the
 * creator starts typing).
 */
export function searchUltaDoors(query: string, limit = 8, doors: readonly UltaDoor[] = ULTA_DOORS): UltaDoor[] {
  const words = query.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const full = words.join(" ");
  const scored: Array<{ d: UltaDoor; score: number }> = [];
  for (const d of doors) {
    const city = d.city.toLowerCase();
    const code = d.state.toLowerCase();
    const name = STATE_NAMES[d.state] ?? "";
    const street = d.street.toLowerCase().replace(/[^a-z0-9 ]/g, " ");
    const hit = (w: string) => (/^\d+$/.test(w) ? d.zip.startsWith(w) || d.num === w : w.length <= 2 ? code === w || city.startsWith(w) : city.includes(w) || name.includes(w) || street.includes(w));
    // A two-word state or city ("new york", "san antonio") matches as a whole phrase too.
    if (!(words.every(hit) || city.includes(full) || name === full)) continue;
    const score = city.startsWith(full) ? 0 : d.zip.startsWith(full) ? 1 : code === full || name === full ? 2 : 3;
    scored.push({ d, score });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.d.state.localeCompare(b.d.state) || a.d.city.localeCompare(b.d.city) || a.d.street.localeCompare(b.d.street))
    .slice(0, Math.max(0, limit))
    .map((s) => s.d);
}
