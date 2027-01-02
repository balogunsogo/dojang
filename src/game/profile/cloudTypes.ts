import type { ActiveOpen } from '../tournament/tournament';
import type { SignInMethod } from './local';
import type { Baseline, ProgressEvent } from './types';

/**
 * The cloud as the sync engine and sign-in screens see it. The Supabase
 * implementation lives in cloud.ts (lazy-loaded); tests use a mock.
 */
export interface CloudSession {
  userId: string;
  email: string;
  method: SignInMethod;
}

/** Errors mapped to the copy in handoff §7.2. */
export type CloudErrorKind = 'offline' | 'rate' | 'invalid-email' | 'wrong-code' | 'expired-code' | 'attempts' | 'unavailable' | 'refused' | 'auth' | 'cancelled' | 'conflict' | 'missing';

export class CloudError extends Error {
  constructor(
    readonly kind: CloudErrorKind,
    message: string = kind,
  ) {
    super(message);
  }
}

/** The kind of a cloud error (by shape, so it survives module reloads and bundling). */
export function errorKind(e: unknown): CloudErrorKind {
  const k = e && typeof e === 'object' ? (e as { kind?: unknown }).kind : undefined;
  return typeof k === 'string' ? (k as CloudErrorKind) : 'unavailable';
}

export interface ServerEvent extends ProgressEvent {
  receivedAt: string;
}

export interface CloudApi {
  /** False when the build has no Supabase settings (sign-in unavailable). */
  readonly configured: boolean;
  getSession(): Promise<CloudSession | null>;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, token: string): Promise<CloudSession>;
  /** Full-page redirect to Google (PKCE). Resolves only if the redirect couldn't start. */
  googleRedirect(redirectTo: string): Promise<void>;
  signOut(): Promise<void>;
  /** Insert events; duplicates (same id) are ignored by the server. */
  pushEvents(userId: string, events: ProgressEvent[]): Promise<void>;
  /** Events received at or after the cursor. */
  pullEvents(userId: string, cursor: string | null): Promise<ServerEvent[]>;
  listBaselines(userId: string): Promise<Baseline[]>;
  /** Insert once per (user, install); an existing row is left as it is. */
  insertBaseline(userId: string, b: Baseline): Promise<void>;
  getOpenState(userId: string): Promise<{ active: ActiveOpen | null; version: number }>;
  /** Write the active Open if the server's version still equals `version`; throws 'conflict' otherwise. */
  putOpenState(userId: string, active: ActiveOpen | null, version: number): Promise<number>;
  /** Phase 17A: the account's wardrobe (cosmetics) and its row version (0: no row yet). */
  getWardrobe(userId: string): Promise<{ wardrobe: unknown; version: number }>;
  /** Write the wardrobe if the server's version still equals `version`; throws 'conflict' otherwise. */
  putWardrobe(userId: string, wardrobe: unknown, version: number): Promise<number>;
  /** Phase 17B: the account's rivalry history and its row version (0: no row yet). */
  getRivals(userId: string): Promise<{ rivals: unknown; version: number }>;
  /** Write the rivalry history if the server's version still equals `version`; throws 'conflict' otherwise. */
  putRivals(userId: string, rivals: unknown, version: number): Promise<number>;
  /** Called when the session is refreshed, lost or can't be refreshed. */
  onAuthChange(cb: (s: CloudSession | null, reason: 'signed-in' | 'signed-out' | 'refreshed' | 'expired') => void): () => void;
}
