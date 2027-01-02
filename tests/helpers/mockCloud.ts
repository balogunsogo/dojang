import { CloudError, type CloudApi, type CloudErrorKind, type CloudSession, type ServerEvent } from '../../src/game/profile/cloudTypes';
import type { Baseline, ProgressEvent } from '../../src/game/profile/types';
import type { ActiveOpen } from '../../src/game/tournament/tournament';

/**
 * In-memory stand-in for Supabase with the same guarantees the migration
 * gives: event ids are unique (duplicates ignored), one baseline per
 * (user, install), open_state version must advance by one. No network.
 */
export class MockCloud implements CloudApi {
  configured = true;
  session: CloudSession | null = null;
  users = new Map<string, string>();
  code = '482193';
  rows: (ServerEvent & { userId: string })[] = [];
  baselines = new Map<string, Baseline & { userId: string }>();
  open = new Map<string, { active: ActiveOpen | null; version: number }>();
  /** Make the next calls fail with this kind (then clear when `failTimes` runs out). */
  fail: CloudErrorKind | null = null;
  failTimes = 0;
  pushes = 0;
  /** Tables the server doesn't have yet (their migration isn't applied). */
  missing = new Set<'wardrobe' | 'rivals'>();
  private need(t: 'wardrobe' | 'rivals') {
    if (this.missing.has(t)) throw new CloudError('missing');
  }
  private clock = Date.parse('2026-12-06T12:00:00Z');

  private check() {
    if (this.fail && this.failTimes > 0) {
      this.failTimes--;
      throw new CloudError(this.fail);
    }
  }
  private uid(email: string) {
    if (!this.users.has(email)) this.users.set(email, `${(this.users.size + 1).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`);
    return this.users.get(email)!;
  }
  signInAs(email: string, method: 'email' | 'google' = 'email'): CloudSession {
    this.session = { userId: this.uid(email), email, method };
    return this.session;
  }
  eventsOf(userId: string) {
    return this.rows.filter((r) => r.userId === userId);
  }

  async getSession() {
    this.check();
    return this.session;
  }
  async sendCode() {
    this.check();
  }
  async verifyCode(email: string, token: string) {
    this.check();
    if (token !== this.code) throw new CloudError('wrong-code');
    return this.signInAs(email);
  }
  async googleRedirect() {
    this.check();
  }
  async signOut() {
    this.session = null;
  }
  async pushEvents(userId: string, events: ProgressEvent[]) {
    this.check();
    this.pushes++;
    for (const e of events) {
      if (this.rows.some((r) => r.id === e.id)) continue; // on conflict (id) do nothing
      this.rows.push({ id: e.id, kind: e.kind, payload: JSON.parse(JSON.stringify(e.payload)), at: e.at, deviceId: e.deviceId, acked: true, receivedAt: new Date((this.clock += 1000)).toISOString(), userId });
    }
  }
  async pullEvents(userId: string, cursor: string | null) {
    this.check();
    return this.eventsOf(userId)
      .filter((r) => !cursor || r.receivedAt >= cursor)
      .map(({ userId: _u, ...e }) => ({ ...e }));
  }
  async listBaselines(userId: string) {
    this.check();
    return [...this.baselines.values()].filter((b) => b.userId === userId).map(({ userId: _u, ...b }) => b);
  }
  async insertBaseline(userId: string, b: Baseline) {
    this.check();
    const k = `${userId}|${b.installId}`;
    if (!this.baselines.has(k)) this.baselines.set(k, { ...b, userId });
  }
  async getOpenState(userId: string) {
    this.check();
    return this.open.get(userId) ?? { active: null, version: 0 };
  }
  async putOpenState(userId: string, active: ActiveOpen | null, version: number) {
    this.check();
    const cur = this.open.get(userId) ?? { active: null, version: 0 };
    if (cur.version !== version) throw new CloudError('conflict');
    this.open.set(userId, { active, version: version + 1 });
    return version + 1;
  }
  wardrobes = new Map<string, { wardrobe: unknown; version: number }>();
  async getWardrobe(userId: string) {
    this.check();
    this.need('wardrobe');
    const w = this.wardrobes.get(userId);
    return w ? { wardrobe: JSON.parse(JSON.stringify(w.wardrobe)), version: w.version } : { wardrobe: null, version: 0 };
  }
  async putWardrobe(userId: string, wardrobe: unknown, version: number) {
    this.check();
    this.need('wardrobe');
    const cur = this.wardrobes.get(userId) ?? { wardrobe: null, version: 0 };
    if (cur.version !== version) throw new CloudError('conflict');
    this.wardrobes.set(userId, { wardrobe: JSON.parse(JSON.stringify(wardrobe)), version: version + 1 });
    return version + 1;
  }
  rivals = new Map<string, { rivals: unknown; version: number }>();
  async getRivals(userId: string) {
    this.check();
    this.need('rivals');
    const r = this.rivals.get(userId);
    return r ? { rivals: JSON.parse(JSON.stringify(r.rivals)), version: r.version } : { rivals: null, version: 0 };
  }
  async putRivals(userId: string, rivals: unknown, version: number) {
    this.check();
    this.need('rivals');
    const cur = this.rivals.get(userId) ?? { rivals: null, version: 0 };
    if (cur.version !== version) throw new CloudError('conflict');
    this.rivals.set(userId, { rivals: JSON.parse(JSON.stringify(rivals)), version: version + 1 });
    return version + 1;
  }
  onAuthChange() {
    return () => undefined;
  }
}
