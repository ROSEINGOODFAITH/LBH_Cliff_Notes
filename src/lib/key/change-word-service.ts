/**
 * Back Room → Members & Keys → "Change code": give a creator who already finished signing up a new
 * word (laurelbathhouse.com/word) and main code (WORD). Team only; a creator still can't do it
 * themselves once they are in (claimVanity refuses).
 *
 * Nothing they have already shared breaks, and nothing about their pay changes:
 *  - the OLD main code and link stay on and keep crediting them (attribution matches any live
 *    key_links row to its member, so one creator can have several main codes);
 *  - every per-post link and code (JULES3) stays as it is;
 *  - past sales are tied to the member, not the word, so they are not touched;
 *  - the old /r/word receipt link still opens their page (getMemberByWord).
 * To stop an old code, use Codes → Disable. Going back to a word they had just points them at it again.
 */
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { events, keyLinks, keyMembers } from "@/db/schema";
import { findDiscountByCode, keyShopify, type FoundDiscount } from "./adapters";
import { wordCollidesWithCode } from "./prebuilt";
import { madeByTheKey } from "./shopify-check";
import { handleOf, issueLink, wordTaken } from "./service";
import { isWordTakenOnStorefront, STOREFRONT_TAKEN_MESSAGE } from "./storefront-words";
import { codeFor, slugFor, validateVanity } from "./vanity";

export interface ChangeWordDeps {
  /** Is there already a discount with this code in Shopify? Null = Shopify is not live here (mock), nothing to ask. */
  findDiscount?: ((code: string) => Promise<FoundDiscount>) | null;
  now?: Date;
}

export type ChangeWordResult = { ok: boolean; message: string; word?: string; code?: string };

export async function changeMemberWord(memberId: string, input: string, by: string, deps: ChangeWordDeps = {}): Promise<ChangeWordResult> {
  const no = (message: string): ChangeWordResult => ({ ok: false, message });
  const check = validateVanity(input);
  if (!check.ok) return no(`Not changed. ${check.reason}`);
  const word = check.word;
  const code = codeFor(word);
  const [member] = await db.select().from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
  if (!member) return no("Couldn't find that member.");
  if (member.status === "removed") return no("Not changed. That member was removed.");
  if (member.status === "onboarding" || !member.vanity) return no("Not changed. They're still signing up, so they can pick their own word.");
  const from = member.vanity;
  if (from === word) return no(`${handleOf(member)} already has /${word}.`);
  if (await wordTaken(word, member.id)) return no(`Not changed. “${word}” is taken.`);

  const own = await db.select().from(keyLinks).where(eq(keyLinks.memberId, member.id));
  // GLOW25 (their own carried-over code) and the word "glow": post 25 would ask for the same code.
  const clash = own.find((l) => l.carriedFrom && wordCollidesWithCode(word, l.code));
  if (clash) return no(`Not changed. “${word}” would run into their code ${clash.code}.`);
  // A word they had before: its code is still on (use it again), or it was switched off on purpose (leave it off).
  const before = own.find((l) => l.postNumber === null && l.slug === slugFor(word) && !l.disabledAt) ?? null;
  if (!before) {
    if (own.some((l) => l.code === code)) return no(`Not changed. ${code} was their code before and is switched off. Pick another word.`);
    if (await isWordTakenOnStorefront(word)) return no(`Not changed. ${STOREFRONT_TAKEN_MESSAGE}`);
    // A discount someone made by hand (or in another app) would win at checkout with its own terms.
    const find = deps.findDiscount !== undefined ? deps.findDiscount : keyShopify().live ? findDiscountByCode : null;
    if (find) {
      const found = await find(code);
      if (!found.ok) return no(`Not changed. Couldn't check ${code} in Shopify just now. Try again.`);
      if (found.id && !madeByTheKey(found.title)) return no(`Not changed. Shopify already has a different discount called ${code}. Pick another word.`);
    }
  }

  // One guarded move: only from the word we checked, so a double tap (or two people) changes it once.
  const move = async (a: string, b: string) => {
    const moved = await db.update(keyMembers).set({ vanity: b }).where(and(eq(keyMembers.id, member.id), eq(keyMembers.vanity, a))).returning({ id: keyMembers.id });
    return moved.length === 1;
  };
  let moved: boolean;
  try {
    moved = await move(from, word);
  } catch {
    return no(`Not changed. “${word}” is taken.`);
  }
  if (!moved) return no("Not changed. Their word changed a moment ago. Look again.");

  let link = before;
  if (!link) {
    try {
      link = await issueLink({ memberId: member.id, slug: slugFor(word), code, postNumber: null });
    } catch {
      link = null;
    }
    if (!link) {
      // The code may have been saved before the failure: then it is theirs and only Shopify is missing.
      const [saved] = await db.select().from(keyLinks).where(and(eq(keyLinks.code, code), eq(keyLinks.memberId, member.id), isNull(keyLinks.disabledAt))).limit(1);
      link = saved ?? null;
    }
    if (!link) {
      await move(word, from);
      return no(`Not changed. “${word}” is taken.`);
    }
  }
  const at = deps.now ?? new Date();
  // The record of who changed what. The change is already made, so a failed note never undoes or hides it.
  await db.insert(events).values({ type: "key.member.word_changed", payload: { memberId: member.id, from, to: word, code: link.code, by, at: at.toISOString() }, ts: at }).catch(() => {});

  const notYet = !link.shopifyDiscountId && !link.carriedFrom ? ` ${link.code} isn't in Shopify yet, so shoppers can't use it: open Shopify and tap Make codes real.` : "";
  return { ok: true, word, code: link.code, message: `${handleOf(member)} is now /${word} with code ${link.code}.${notYet} Their old link /${from} and its code still work and still pay them.` };
}

/** Members & Keys: the earlier words each member still earns on (live main links that are not their word now). */
export async function earlierWords(): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ memberId: keyLinks.memberId, slug: keyLinks.slug })
    .from(keyLinks)
    .innerJoin(keyMembers, eq(keyLinks.memberId, keyMembers.id))
    .where(and(isNull(keyLinks.postNumber), isNull(keyLinks.disabledAt), ne(keyLinks.slug, sql`coalesce(${keyMembers.vanity}, '')`)));
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.memberId, [...new Set([...(out.get(r.memberId) ?? []), r.slug])]);
  return out;
}
