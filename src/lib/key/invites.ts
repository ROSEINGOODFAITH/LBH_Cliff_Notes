/**
 * Pure invite logic: one-time tokens, validity, the inviter kicker, and fresh
 * Keys at milestones. Unit tested in tests/key-invites.test.ts.
 */
import { randomBytes } from "node:crypto";
import { KEY_CONFIG } from "./config";
import { roundCents } from "./money";

export type InviteStatus = "open" | "used" | "revoked";

/** URL-safe random token (base64url, ~32 chars for 24 bytes). */
export function generateInviteToken(bytes: number = KEY_CONFIG.invites.tokenBytes): string {
  return randomBytes(bytes).toString("base64url");
}

export function inviteExpiry(createdAt: Date, days: number = KEY_CONFIG.invites.expiryDays): Date {
  return new Date(createdAt.getTime() + days * 86_400_000);
}

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

export function isWellFormedToken(token: string | null | undefined): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

export type InviteValidity = "ok" | "malformed" | "not_found" | "used" | "revoked" | "expired";

export function inviteValidity(
  invite: { status: InviteStatus | string; expiresAt: Date; usedAt?: Date | null } | null | undefined,
  now: Date = new Date(),
): Exclude<InviteValidity, "malformed"> {
  if (!invite) return "not_found";
  if (invite.status === "revoked") return "revoked";
  if (invite.status === "used" || invite.usedAt) return "used";
  if (now.getTime() >= invite.expiresAt.getTime()) return "expired";
  return "ok";
}

/**
 * Inviter kicker on one invitee sale: kickerRate × invitee commission, only
 * while the sale falls inside the window after the invitee joined, and never
 * pushing the invite's lifetime kicker past the cap. One level only — callers
 * pass the invitee's direct inviter, never the inviter's inviter.
 */
export function kickerCents(args: {
  inviteeCommissionCents: number;
  inviteeJoinedAt: Date;
  saleAt: Date;
  alreadyEarnedCents: number;
  rate?: number;
  windowDays?: number;
  capCents?: number;
}): number {
  const rate = args.rate ?? KEY_CONFIG.invites.kickerRate;
  const windowDays = args.windowDays ?? KEY_CONFIG.invites.kickerWindowDays;
  const cap = args.capCents ?? KEY_CONFIG.invites.kickerCapCents;
  if (args.inviteeCommissionCents <= 0) return 0;
  const elapsed = args.saleAt.getTime() - args.inviteeJoinedAt.getTime();
  if (elapsed < 0 || elapsed >= windowDays * 86_400_000) return 0;
  const room = Math.max(0, cap - Math.max(0, args.alreadyEarnedCents));
  return Math.min(room, roundCents(args.inviteeCommissionCents * rate));
}

/**
 * Fresh Keys owed for crossing milestones. `grantedMilestones` are the bottle
 * thresholds already paid out, so each milestone grants exactly once.
 */
export function freshKeysDue(
  lifetimeBottles: number,
  grantedMilestones: number[],
  milestones: ReadonlyArray<{ bottles: number; keys: number }> = KEY_CONFIG.invites.freshKeyMilestones,
): { keys: number; milestones: number[] } {
  const due = milestones.filter((m) => lifetimeBottles >= m.bottles && !grantedMilestones.includes(m.bottles));
  return { keys: due.reduce((s, m) => s + m.keys, 0), milestones: due.map((m) => m.bottles) };
}
