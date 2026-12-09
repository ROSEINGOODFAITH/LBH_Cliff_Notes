/**
 * Pre-built accounts — the server actions' entry points (server only).
 * Rules: prebuilt.ts / rates.ts (pure, unit tested). Database: prebuilt-store.ts.
 * This file only wires them to the existing approval flow and code issuing.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { keyMembers } from "@/db/schema";
import { clerkInvite, keyEmail } from "./adapters";
import { approveWaitlistEntry } from "./approval";
import { addPrebuilt, byHandMailer, claimPreset, parsePrebuiltForm, type AddPrebuiltResult, type PrebuiltFormFields } from "./prebuilt";
import { notePrebuild, prebuiltStore, presetForMember, withdrawPrebuild } from "./prebuilt-store";
import { approvalStore, assignVanity, issueLink, wordTaken, type KeyMember } from "./service";
import { isWordTakenOnStorefront } from "./storefront-words";
import { slugFor } from "./vanity";

/**
 * "Add a creator": a pre-approved entry, exactly as if they had applied and
 * the admin had tapped Approve (same one-time link, same email adapter with
 * its fallbacks, same short sign-up), plus what was pre-set for them. With
 * "Email them now" off, nothing is sent and the link is the admin's to send.
 */
export async function addPrebuiltCreator(fields: PrebuiltFormFields, by: string, origin: string): Promise<AddPrebuiltResult> {
  const parsed = parsePrebuiltForm(fields);
  if (!parsed.ok) return parsed;
  return addPrebuilt(parsed.value, by, {
    store: prebuiltStore,
    storefrontTaken: (word) => isWordTakenOnStorefront(word),
    approve: (waitlistId, expectedInviteId, emailNow) => approveWaitlistEntry({ waitlistId, expectedInviteId, origin }, { store: approvalStore, mailer: emailNow ? keyEmail() : byHandMailer, clerk: clerkInvite() }),
  });
}

/**
 * Onboarding, when the member is given their word and code. A pre-built member
 * gets what was set up for them (their link word, and the code they already
 * use as their main code: recorded here, never created in Shopify). Everyone
 * else, and a pre-built member whose preset could not be given, gets the usual
 * automatic pick.
 */
export async function assignPresetOrVanity(member: KeyMember): Promise<string | null> {
  if (member.vanity) return member.vanity;
  const preset = await presetForMember(member.id).catch(() => null);
  if (preset) {
    const got = await claimPreset(member, preset, {
      wordTaken: async (word) => (await wordTaken(word, member.id)) || (await isWordTakenOnStorefront(word)),
      async setWord(word) {
        try {
          await db.update(keyMembers).set({ vanity: word }).where(eq(keyMembers.id, member.id));
          return true;
        } catch {
          return false; // the unique index on the word: someone else got it first
        }
      },
      issueMainLink: (v) => issueLink({ memberId: member.id, slug: slugFor(v.word), code: v.code, postNumber: null, carried: v.carried }),
      note: (text) => notePrebuild(preset.prebuildId, text),
    });
    if (got) return got.word;
  }
  return assignVanity(member);
}

/** Take back a pre-built Key before the person has joined. Their Clerk invitation (if any) is revoked too. */
export async function withdrawPrebuiltCreator(prebuildId: string): Promise<{ ok: boolean; message: string }> {
  const res = await withdrawPrebuild(prebuildId);
  const clerk = clerkInvite();
  if (res.ok && clerk.live) for (const id of res.clerkInvitationIds) await clerk.revoke(id).catch(() => {});
  return { ok: res.ok, message: res.message };
}
