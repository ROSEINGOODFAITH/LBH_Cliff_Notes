/**
 * Pure invite logic: one-time tokens and their validity. Each member gets 3
 * Keys (config); the admin can grant more. Links are single use and expire
 * after 7 days. Unit tested in tests/key-invites.test.ts.
 */
import { randomBytes } from "node:crypto";
import { KEY_CONFIG } from "./config";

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

/** Full check for a token straight off a URL. */
export function tokenValidity(
  token: string | null | undefined,
  invite: { status: InviteStatus | string; expiresAt: Date; usedAt?: Date | null } | null | undefined,
  now: Date = new Date(),
): InviteValidity {
  return isWellFormedToken(token) ? inviteValidity(invite, now) : "malformed";
}

/** "In 6 days" / "In 1 day" / "Today" for the invite landing page. */
export function expiresInLabel(expiresAt: Date, now: Date = new Date()): string {
  const ms = expiresAt.getTime() - now.getTime();
  if (ms <= 0) return "Expired";
  const days = Math.floor(ms / 86_400_000);
  if (days < 1) return "Today";
  return `In ${days} day${days === 1 ? "" : "s"}`;
}

/** Keys after an admin grant (never negative, whole numbers only). */
export function keysAfterGrant(current: number, grant: number): number {
  return Math.max(0, Math.floor(current) + Math.floor(grant));
}

/**
 * Share Key: a Key used by a friend's request (David, Dec 9 2026). "Requested by @handle · waiting
 * for approval", then where their application stands. `joined` once they have an account.
 */
export function keyRequestLine(handle: string, status: string): string {
  const r = KEY_CONFIG.invites.request;
  const state = status === "trial" ? r.inTrial : status === "invited" ? r.approved : status === "declined" ? r.notNow : r.waiting;
  return `Requested by ${handle} · ${state}`;
}

/** A member's Key opens the request form, not the sign-up (inviterId set = a member's Key). */
export function needsRequest(invite: { inviterId?: string | null } | null | undefined): boolean {
  return Boolean(invite?.inviterId);
}
