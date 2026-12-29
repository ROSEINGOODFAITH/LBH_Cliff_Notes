/**
 * The endcap week (Dec 28 2026): the endcap store list, the countdown, the fast-pass link,
 * the ad terms (required on the server during the week), the faster payout, and the video
 * upload checks. Pure: no database (the DB side is tests/key-endcap-db.test.ts).
 * Every email here is invented.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KEY_CONFIG } from "../src/lib/key/config";
import { ENDCAP_DOORS, ENDCAP_FILM_TILES, ENDCAP_SOURCE, ENDCAP_STORE_NUMS, cityLabel, endcapMissingFromDoors, findEndcapStores, isEndcapStore } from "../src/lib/key/endcap-doors";
import { isWellFormedPass, maskEmail, parsePassEmails, passCsv, passEmailMatches, passExpiry, passLink, passSecret, passTokenFromPath, signPass, verifyPass } from "../src/lib/key/endcap-pass";
import { IN_STORE_AGREE_LABEL, IN_STORE_REFUSAL, IN_STORE_RULES, inStoreAdTerms, inStoreDealChips, inStoreReceivedLine, inStoreBonusLedgerRow, inStoreFinePrint, inStoreOffer, judgeInStoreRequest, weekEndsLabel } from "../src/lib/key/instore";
import { checkVideoFile, instoreVideoPath, isInstoreVideoPath, isMemberVideoPath, uploadTokenRules, videoContentType } from "../src/lib/key/instore-upload";
import { isPending } from "../src/lib/key/money";
import { timeLeft } from "../src/lib/key/countdown";
import { ULTA_DOORS, ultaDoor } from "../src/lib/key/ulta-doors";

const DAY = 86_400_000;
const MB = 1024 * 1024;
const WEEK = new Date("2026-12-30T12:00:00-08:00");
const secret = passSecret("sk_test_example_only")!;

/* ------------------------------------------------------------ endcap stores */

test("the endcap list: 76 unique stores, every one on the door list (none missing)", () => {
  assert.equal(ENDCAP_STORE_NUMS.length, 76);
  assert.equal(ENDCAP_SOURCE.rows, 76);
  assert.equal(new Set(ENDCAP_STORE_NUMS).size, 76);
  assert.deepEqual(endcapMissingFromDoors(), []);
  assert.equal(ENDCAP_DOORS.length, 76);
  for (const d of ENDCAP_DOORS) {
    const door = ultaDoor(d.num)!;
    assert.ok(door, d.num);
    assert.equal(d.street, door.street);
    assert.equal(d.zip, door.zip);
    assert.equal(d.state, door.state);
    assert.match(d.zip, /^\d{5}$/);
  }
  // A subset of the door list, never a second copy of it.
  assert.ok(ENDCAP_DOORS.length < ULTA_DOORS.length);
  // Sorted by state then city, and no city left in capitals.
  const keys = ENDCAP_DOORS.map((d) => `${d.state}|${d.city}`);
  assert.deepEqual(keys, [...keys].sort((a, b) => a.split("|")[0].localeCompare(b.split("|")[0]) || a.split("|")[1].localeCompare(b.split("|")[1])));
  assert.ok(ENDCAP_DOORS.every((d) => d.city !== d.city.toUpperCase()));
  assert.equal(cityLabel("ARLINGTON"), "Arlington");
  assert.equal(cityLabel("Fort Myers"), "Fort Myers");
});

test("is it an endcap store?", () => {
  assert.equal(isEndcapStore("33"), true);
  assert.equal(isEndcapStore(" 2055 "), true);
  assert.equal(isEndcapStore("151"), false); // a Laurel Bath House door without the endcap
  assert.ok(ultaDoor("151"));
  assert.equal(isEndcapStore(""), false);
  assert.equal(isEndcapStore(null), false);
});

test("the finder: everything when empty, by ZIP, city or state, nearest by ZIP when none in it", () => {
  assert.equal(findEndcapStores("").length, 76);
  assert.ok(findEndcapStores("85250").some((d) => d.num === "33"));
  const phx = findEndcapStores("phoenix");
  assert.ok(phx.length >= 1 && phx.every((d) => d.city === "Phoenix" && isEndcapStore(d.num)));
  const az = findEndcapStores("AZ");
  assert.ok(az.length >= 3 && az.every((d) => d.state === "AZ"));
  assert.ok(findEndcapStores("arizona").length === az.length);
  // A ZIP with no endcap in it: the closest ones by ZIP, never an empty screen.
  const near = findEndcapStores("85251");
  assert.ok(near.length > 0 && near.length <= 8);
  assert.ok(near.every((d) => d.zip.startsWith("852")));
  assert.ok(findEndcapStores("00501").length > 0);
  // Only endcap stores, ever.
  assert.ok(findEndcapStores("tx").every((d) => isEndcapStore(d.num)));
  assert.deepEqual(findEndcapStores("zzzz"), []);
});

/* --------------------------------------------------------------- countdown */

test("the countdown: one end date in config, days / hours / minutes, zero after", () => {
  const end = Date.parse(KEY_CONFIG.inStoreVideo.week.endsAt);
  assert.equal(KEY_CONFIG.inStoreVideo.week.endsAt, "2027-01-04T00:00:00-08:00");
  assert.deepEqual(timeLeft(end, end - (2 * DAY + 3 * 3_600_000 + 4 * 60_000)), { d: 2, h: 3, m: 4, over: false });
  assert.deepEqual(timeLeft(end, end - 30_000), { d: 0, h: 0, m: 1, over: false }); // never "0m" while time is left
  assert.deepEqual(timeLeft(end, end), { d: 0, h: 0, m: 0, over: true });
  assert.deepEqual(timeLeft(end, end + DAY), { d: 0, h: 0, m: 0, over: true });
  assert.equal(weekEndsLabel(), "Sun, Jan 3 · 11:59 PM PT");
});

/* ---------------------------------------------------------------- the pass */

test("a pass signs and checks: right email back, expiry at the week's end plus 3 days", () => {
  const exp = passExpiry();
  assert.equal(exp.getTime(), Date.parse(KEY_CONFIG.inStoreVideo.week.endsAt) + KEY_CONFIG.endcap.passGraceDays * DAY);
  const token = signPass({ email: "  Jules.Marin@Example.com ", exp }, secret);
  assert.ok(isWellFormedPass(token));
  assert.ok(!/[+/=]/.test(token), "safe in a URL path");
  const ok = verifyPass(token, secret, WEEK);
  assert.deepEqual(ok, { ok: true, email: "jules.marin@example.com", exp: new Date(Math.floor(exp.getTime() / 1000) * 1000) });
  assert.equal(passLink("https://key.example/", token), `https://key.example/key/pass/${token}`);
  assert.equal(passTokenFromPath(`/key/pass/${token}`), token);
  assert.equal(passTokenFromPath(`/key/pass/${token}?x=1`), token);
  assert.equal(passTokenFromPath("/key/endcaps"), null);
  assert.equal(passTokenFromPath("/key/pass/not-a-token"), null);
});

test("a pass expires, and a changed or foreign one never works", () => {
  const exp = new Date(WEEK.getTime() + DAY);
  const token = signPass({ email: "jules@example.com", exp }, secret);
  assert.equal(verifyPass(token, secret, new Date(exp.getTime() - 1000)).ok, true);
  assert.deepEqual(verifyPass(token, secret, exp), { ok: false, reason: "expired" });
  assert.deepEqual(verifyPass(token, secret, new Date(exp.getTime() + DAY)), { ok: false, reason: "expired" });
  // Signed with another key (another app, another secret).
  assert.deepEqual(verifyPass(token, passSecret("sk_other")!, WEEK), { ok: false, reason: "bad_signature" });
  // The email swapped inside the link, signature kept.
  const [, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ e: "someone@example.com", p: "endcap", x: Math.floor(exp.getTime() / 1000) })).toString("base64url");
  assert.deepEqual(verifyPass(`${forged}.${sig}`, secret, WEEK), { ok: false, reason: "bad_signature" });
  // Another purpose, signed with the same key, is refused.
  const { createHmac } = require("node:crypto") as typeof import("node:crypto");
  const other = Buffer.from(JSON.stringify({ e: "jules@example.com", p: "apply", x: Math.floor(exp.getTime() / 1000) })).toString("base64url");
  assert.deepEqual(verifyPass(`${other}.${createHmac("sha256", secret).update(other).digest("base64url")}`, secret, WEEK), { ok: false, reason: "wrong_purpose" });
  assert.deepEqual(verifyPass("nope", secret, WEEK), { ok: false, reason: "malformed" });
  assert.deepEqual(verifyPass(undefined, secret, WEEK), { ok: false, reason: "malformed" });
  assert.deepEqual(verifyPass(token, null, WEEK), { ok: false, reason: "no_secret" });
  assert.equal(passSecret(""), null);
  assert.throws(() => signPass({ email: "not an email", exp }, secret));
});

test("the signed-in email must be the pass's email (case and spaces aside)", () => {
  assert.equal(passEmailMatches("jules@example.com", "Jules@Example.com "), true);
  assert.equal(passEmailMatches("jules@example.com", "jules@example.co"), false);
  assert.equal(passEmailMatches("jules@example.com", null), false);
  assert.equal(passEmailMatches("jules@example.com", "someone.jules@example.com"), false);
  assert.equal(maskEmail("jules@example.com"), "ju•••@example.com");
  assert.equal(maskEmail("j@example.com"), "j•••@example.com");
});

test("Back Room: pasted emails → unique links, and a CSV that never runs as a formula", () => {
  const { emails, bad } = parsePassEmails("jules@example.com\nJULES@example.com\n\n lena@example.com, <kai@example.com>; not-an-email\n");
  assert.deepEqual(emails, ["jules@example.com", "lena@example.com", "kai@example.com"]);
  assert.deepEqual(bad, ["not-an-email"]);
  const csv = passCsv([
    { email: "jules@example.com", link: "https://key.example/key/pass/a.b" },
    { email: "=cmd@example.com", link: "https://key.example/key/pass/c,d" },
  ]);
  assert.equal(csv, 'email,link\njules@example.com,https://key.example/key/pass/a.b\n\'=cmd@example.com,"https://key.example/key/pass/c,d"\n');
});

/* ------------------------------------------------- the ad terms and the money */

test("during the week the ad terms are required, and they say what David asked for", () => {
  const offer = inStoreOffer(WEEK, false);
  const door = ENDCAP_STORE_NUMS[0];
  // The server decides that terms are needed (from the offer), the form only says whether the box was ticked.
  assert.deepEqual(judgeInStoreRequest({ existing: [], postHasLink: true, storeNum: door, needsTerms: offer.coversAds, acceptedTerms: false }), { ok: false, reason: "no_terms" });
  assert.equal(judgeInStoreRequest({ existing: [], postHasLink: true, storeNum: door, needsTerms: offer.coversAds, acceptedTerms: true }).ok, true);
  assert.match(IN_STORE_REFUSAL.no_terms, /agree/);
  // After the week: no ad deal, no box.
  assert.equal(judgeInStoreRequest({ existing: [], postHasLink: true, storeNum: door, needsTerms: inStoreOffer(new Date("2027-01-05T00:00:00-08:00"), false).coversAds, acceptedTerms: false }).ok, true);
  // A link OR a file is enough; neither is refused.
  assert.equal(judgeInStoreRequest({ existing: [], postHasLink: false, hasVideoFile: true, storeNum: door }).ok, true);
  assert.deepEqual(judgeInStoreRequest({ existing: [], postHasLink: false, hasVideoFile: false, storeNum: door }), { ok: false, reason: "no_post_link" });
  // Endcap week: the file is required even when they posted.
  assert.deepEqual(judgeInStoreRequest({ existing: [], postHasLink: true, hasVideoFile: false, storeNum: door, needsVideoFile: true }), { ok: false, reason: "no_video_file" });
  assert.equal(judgeInStoreRequest({ existing: [], postHasLink: true, hasVideoFile: true, storeNum: door, needsVideoFile: true, needsTerms: true, acceptedTerms: true }).ok, true);

  const terms = inStoreAdTerms("15%", offer).join(" ");
  for (const must of ["run it as paid ads for 12 months", "The $250 is the full payment for that.", "you also earn 15% on every sale from your ad", "on top of the $250", "You made this video yourself", "everyone in it said yes", "#ad", "No Ulta staff or other shoppers in frame"]) assert.ok(terms.includes(must), must);
  assert.equal(KEY_CONFIG.adRights.months, 12);
  assert.deepEqual([...IN_STORE_RULES], ["Tag your post #ad. It's a paid video.", "Film quick and be respectful. No Ulta staff or other shoppers in frame."]);
  assert.ok(KEY_CONFIG.inStoreVideo.week.termsVersion.length > 5);
});

test("week timing (David, Dec 28): answered within 24 hours, paid 1 day after approval; normal terms after", () => {
  const offer = inStoreOffer(WEEK, false);
  const fine = inStoreFinePrint(undefined, offer).join(" ");
  assert.match(fine, /within 24 hours/);
  assert.match(fine, /Paid 1 day after we approve it\./);
  assert.match(fine, /#ad/);
  const after = inStoreFinePrint(undefined, inStoreOffer(new Date("2027-01-04T00:00:00-08:00"), false)).join(" ");
  assert.match(after, /within 3 days/);
  assert.match(after, /Paid within 3 days of posting/);
  assert.doesNotMatch(after, /24 hours|#ad\. It's a paid video/);

  // The ledger: a week request approved on Dec 30 is ready for a payout batch on Dec 31, whenever it was sent.
  const requestedAt = new Date("2026-12-28T10:00:00-08:00");
  const reviewedAt = new Date("2026-12-30T10:00:00-08:00");
  const row = inStoreBonusLedgerRow({ videoId: "v1", memberId: "m1", postId: null, bonusCents: 25_000, requestedAt, reviewedBy: "team", reviewedAt, payDaysAfterApproval: 1 });
  assert.equal(isPending(row.orderedAt, new Date(reviewedAt.getTime() + DAY - 60_000)), true);
  assert.equal(isPending(row.orderedAt, new Date(reviewedAt.getTime() + DAY)), false);
  // A normal request keeps the old rule (counted from when it was sent).
  const normal = inStoreBonusLedgerRow({ videoId: "v1", memberId: "m1", postId: null, bonusCents: 20_000, requestedAt, reviewedBy: "team", reviewedAt });
  assert.equal(isPending(normal.orderedAt, new Date(requestedAt.getTime() + 3 * DAY)), false);
});

/* ------------------------------------------------------------------ uploads */

test("upload checks: videos only (.mp4 / .mov), up to 1 GB", () => {
  assert.equal(KEY_CONFIG.inStoreVideo.upload.maxBytes, 1024 * MB);
  assert.deepEqual(checkVideoFile({ name: "clip.mp4", type: "video/mp4", size: 30 * MB }), { ok: true });
  assert.deepEqual(checkVideoFile({ name: "IMG_0001.MOV", type: "video/quicktime", size: 120 * MB }), { ok: true });
  assert.deepEqual(checkVideoFile({ name: "IMG_0001.MOV", type: "", size: 5 * MB }), { ok: true }); // a phone that sends no type
  assert.deepEqual(checkVideoFile({ name: "photo.jpg", type: "image/jpeg", size: MB }), { ok: false, problem: "not_video" });
  assert.deepEqual(checkVideoFile({ name: "clip.mp4", type: "application/pdf", size: MB }), { ok: false, problem: "not_video" });
  assert.deepEqual(checkVideoFile({ name: "notes.txt", type: "", size: MB }), { ok: false, problem: "not_video" });
  assert.deepEqual(checkVideoFile({ name: "big.mp4", type: "video/mp4", size: 1024 * MB + 1 }), { ok: false, problem: "too_big" });
  assert.deepEqual(checkVideoFile({ name: "empty.mp4", type: "video/mp4", size: 0 }), { ok: false, problem: "empty" });
});

test("upload content type: an iPhone .MOV with no type still uploads as a video", () => {
  assert.equal(videoContentType({ name: "IMG_0001.MOV", type: "" }), "video/quicktime");
  assert.equal(videoContentType({ name: "clip.m4v", type: "" }), "video/x-m4v");
  assert.equal(videoContentType({ name: "clip.mp4", type: "" }), "video/mp4");
  assert.equal(videoContentType({ name: "IMG_0001.MOV", type: "video/quicktime" }), "video/quicktime");
  assert.equal(videoContentType({ name: "clip.webm", type: "video/webm" }), "video/webm");
});

test("routes: one endcap page; old links into Submit's in-store step redirect to it", () => {
  const page = readFileSync("src/app/(key)/key/endcaps/page.tsx", "utf8");
  // The store finder and the send step are one screen: no hop to Submit, no #instore anchor.
  assert.ok(!page.includes('href="/key/submit'));
  assert.ok(page.includes("<EndcapWizard"));
  const submit = readFileSync("src/app/(key)/key/submit/page.tsx", "utf8");
  assert.ok(submit.includes("redirect(`/key/endcaps?store=${"));
  assert.ok(submit.includes('redirect("/key/endcaps?any=1")'));
  // One rate on Submit: the Ulta receipt rate is not printed there.
  assert.ok(!readFileSync("src/app/(key)/key/submit/tracker.tsx", "utf8").includes("earn.ulta"));
});

test("the ad deal says ads run only after approval; the chips point at the full terms", () => {
  const terms = inStoreAdTerms("15%", inStoreOffer(WEEK, false));
  assert.ok(terms[0].startsWith("Once your video is approved,"));
  assert.ok(terms[0].includes("Nothing runs before it's approved."));
  assert.ok(IN_STORE_AGREE_LABEL.includes("Once it's approved"));
  assert.equal(KEY_CONFIG.inStoreVideo.week.termsVersion, "endcap-week-2026-12-v2");
  const chips = inStoreDealChips("15%").map((c) => c.text);
  assert.equal(chips.length, 4);
  assert.ok(chips[0].includes("12 months") && chips[0].includes("after approval"));
  assert.ok(chips[1].includes("+15%"));
  assert.equal(inStoreReceivedLine(inStoreOffer(WEEK, false)), "We answer within 24 hours. Paid 1 day after approval.");
  assert.equal(inStoreReceivedLine(inStoreOffer(WEEK, true)), "We answer within 3 days. Paid within 3 days of sending it in, once approved.");
  assert.equal(ENDCAP_FILM_TILES.length, 3);
});

test("upload tokens: signed-in members only, only their own folder, only video/*", () => {
  const me = "4f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";
  const other = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
  const path = instoreVideoPath(me, "My Clip.MOV");
  assert.equal(path, `key-instore/${me}/video.mov`);
  assert.equal(instoreVideoPath(me, "weird.exe"), `key-instore/${me}/video.mp4`);
  assert.deepEqual(uploadTokenRules(path, null), { ok: false, message: "Sign in first." });
  assert.deepEqual(uploadTokenRules(path, other), { ok: false, message: "That upload isn't allowed." });
  assert.equal(uploadTokenRules(`key-instore/${me}/../${other}/x.mp4`, me).ok, false);
  assert.equal(uploadTokenRules(`key-receipts/${me}/x.mp4`, me).ok, false);
  const ok = uploadTokenRules(path, me);
  assert.ok(ok.ok);
  assert.deepEqual(ok.ok && ok.rules, { allowedContentTypes: ["video/*"], maximumSizeInBytes: 1024 * MB, addRandomSuffix: true, tokenPayload: me });
  // What the submit action accepts back (the store adds a random suffix).
  assert.equal(isMemberVideoPath(`key-instore/${me}/video-AbC123xyz.mov`, me), true);
  assert.equal(isMemberVideoPath(`key-instore/${other}/video-AbC123xyz.mov`, me), false);
  assert.equal(isMemberVideoPath(`https://x.blob.vercel-storage.com/key-instore/${me}/v.mov`, me), false);
  assert.equal(isMemberVideoPath(null, me), false);
  assert.equal(isInstoreVideoPath(`key-instore/${me}/video-AbC.mp4`), true);
  assert.equal(isInstoreVideoPath(`key-apply/abc/x.png`), false);
});

test("routes: the pass opens signed out; stored videos run through Clerk (like /key/img)", () => {
  const src = readFileSync(new URL("../src/middleware.ts", import.meta.url), "utf8");
  assert.match(src, /"\/key\/pass\/\(\.\*\)"/);
  assert.match(src, /"\/key\/video\/\(\.\*\)"/);
  const video = readFileSync(new URL("../src/app/(key)/key/video/[...path]/route.ts", import.meta.url), "utf8");
  assert.match(video, /getTeamUser/); // the team only
  assert.match(video, /access: "private"/);
  const upload = readFileSync(new URL("../src/app/(key)/key/upload/instore/route.ts", import.meta.url), "utf8");
  assert.match(upload, /uploadTokenRules/);
  assert.match(upload, /getMemberForUser/);
});
