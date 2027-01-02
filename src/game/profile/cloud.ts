import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type { ActiveOpen } from '../tournament/tournament';
import { CloudError, type CloudApi, type CloudSession, type ServerEvent } from './cloudTypes';
import type { Baseline, ProgressEvent } from './types';

/**
 * Supabase implementation of the cloud (Auth: email OTP and Google with
 * PKCE; Postgres with RLS). This module and @supabase/supabase-js load only
 * when a player opens Connect or already has a session.
 */
const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

function mapError(e: unknown, fallback: CloudError['kind'] = 'unavailable'): CloudError {
  if (e instanceof CloudError) return e;
  if (e && typeof e === 'object' && (e as { name?: string }).name === 'Error' && typeof (e as { kind?: unknown }).kind === 'string') return e as CloudError;
  const err = e as { status?: number; code?: string; message?: string; name?: string };
  if (offline() || err?.name === 'AuthRetryableFetchError' || /fetch|network/i.test(err?.message ?? '')) return new CloudError('offline', err?.message);
  if (err?.status === 429 || err?.code === 'over_email_send_rate_limit' || err?.code === 'over_request_rate_limit') return new CloudError('rate', err?.message);
  if (err?.status === 401 || err?.code === 'PGRST301' || /JWT/i.test(err?.message ?? '')) return new CloudError('auth', err?.message);
  if (err?.code === '42501' || err?.status === 403) return new CloudError('refused', err?.message);
  // The table isn't on the server yet (its migration hasn't been applied).
  if (err?.code === 'PGRST205' || err?.code === '42P01') return new CloudError('missing', err?.message);
  if (typeof err?.status === 'number' && err.status >= 500) return new CloudError('unavailable', err?.message);
  return new CloudError(fallback, err?.message);
}

function toSession(s: Session | null): CloudSession | null {
  if (!s?.user) return null;
  const provider = (s.user.app_metadata?.provider as string | undefined) ?? 'email';
  return { userId: s.user.id, email: s.user.email ?? '', method: provider === 'google' ? 'google' : 'email' };
}

export function createCloud(): CloudApi {
  const configured = !!(URL_ && KEY);
  const sb: SupabaseClient | null = configured
    ? createClient(URL_, KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true, storageKey: 'dojang.auth' } })
    : null;
  const need = () => {
    if (!sb) throw new CloudError('unavailable', 'not configured');
    return sb;
  };
  return {
    configured,
    async getSession() {
      if (!sb) return null;
      const { data, error } = await sb.auth.getSession();
      if (error) throw mapError(error, 'auth');
      return toSession(data.session);
    },
    async sendCode(email) {
      if (offline()) throw new CloudError('offline');
      const { error } = await need().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (error) throw mapError(error);
    },
    async verifyCode(email, token) {
      if (offline()) throw new CloudError('offline');
      const { data, error } = await need().auth.verifyOtp({ email, token, type: 'email' });
      if (error) {
        const status = (error as { status?: number }).status;
        if (status === 429) throw new CloudError('attempts', error.message);
        const m = mapError(error, 'wrong-code');
        if (m.kind === 'offline' || (typeof status === 'number' && status >= 500)) throw m;
        // Supabase reports wrong and expired codes alike (otp_expired); the screen tells them apart by the code's age.
        throw new CloudError('wrong-code', error.message);
      }
      const s = toSession(data.session);
      if (!s) throw new CloudError('unavailable', 'no session');
      return s;
    },
    async googleRedirect(redirectTo) {
      if (offline()) throw new CloudError('offline');
      const { error } = await need().auth.signInWithOAuth({ provider: 'google', options: { redirectTo, scopes: 'openid email profile' } });
      if (error) throw mapError(error);
    },
    async signOut() {
      if (!sb) return;
      // Local scope: this device only; other devices stay signed in.
      await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
    },
    async pushEvents(userId, events) {
      if (!events.length) return;
      const rows = events.map((e) => ({ id: e.id, user_id: userId, device_id: e.deviceId, kind: e.kind, payload: e.payload, occurred_at: e.at }));
      const { error } = await need().from('progress_events').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw mapError(error);
    },
    async pullEvents(userId, cursor) {
      const out: ServerEvent[] = [];
      let from = cursor;
      for (let page = 0; page < 50; page++) {
        let q = need().from('progress_events').select('id,kind,payload,occurred_at,device_id,received_at').eq('user_id', userId).order('received_at', { ascending: true }).order('id', { ascending: true }).limit(1000);
        if (from) q = q.gte('received_at', from);
        const { data, error } = await q;
        if (error) throw mapError(error);
        const rows = (data ?? []) as { id: string; kind: string; payload: unknown; occurred_at: string; device_id: string; received_at: string }[];
        for (const r of rows) out.push({ id: r.id, kind: r.kind as ProgressEvent['kind'], payload: r.payload as never, at: r.occurred_at, deviceId: r.device_id, acked: true, receivedAt: r.received_at });
        if (rows.length < 1000) break;
        const last = rows[rows.length - 1].received_at;
        if (last === from) break; // a page of identical timestamps: the next page would repeat it
        from = last;
      }
      return out;
    },
    async listBaselines(userId) {
      const { data, error } = await need().from('legacy_baselines').select('install_id,content_hash,payload,policy,imported_at').eq('user_id', userId);
      if (error) throw mapError(error);
      return ((data ?? []) as { install_id: string; content_hash: string; payload: Baseline['payload']; policy: Baseline['policy']; imported_at: string }[]).map((r) => ({ installId: r.install_id, hash: r.content_hash, payload: r.payload, policy: r.policy, importedAt: r.imported_at }));
    },
    async insertBaseline(userId, b) {
      const { error } = await need()
        .from('legacy_baselines')
        .upsert([{ user_id: userId, install_id: b.installId, content_hash: b.hash, payload: b.payload, policy: b.policy }], { onConflict: 'user_id,install_id', ignoreDuplicates: true });
      if (error) throw mapError(error);
    },
    async getOpenState(userId) {
      const { data, error } = await need().from('open_state').select('active,version').eq('user_id', userId).maybeSingle();
      if (error) throw mapError(error);
      return { active: (data?.active as ActiveOpen | null) ?? null, version: (data?.version as number | undefined) ?? 0 };
    },
    async putOpenState(userId, active, version) {
      const c = need();
      if (version === 0) {
        const { error } = await c.from('open_state').insert([{ user_id: userId, active, version: 1 }]);
        if (error) throw (error as { code?: string }).code === '23505' ? new CloudError('conflict') : mapError(error);
        return 1;
      }
      const { data, error } = await c.from('open_state').update({ active, version: version + 1 }).eq('user_id', userId).eq('version', version).select('version');
      if (error) throw (error as { code?: string }).code === '40001' ? new CloudError('conflict') : mapError(error);
      if (!data || data.length === 0) throw new CloudError('conflict');
      return version + 1;
    },
    async getWardrobe(userId) {
      const { data, error } = await need().from('player_cosmetics').select('wardrobe,version').eq('user_id', userId).maybeSingle();
      if (error) throw mapError(error);
      return { wardrobe: data?.wardrobe ?? null, version: (data?.version as number | undefined) ?? 0 };
    },
    async putWardrobe(userId, wardrobe, version) {
      const c = need();
      if (version === 0) {
        const { error } = await c.from('player_cosmetics').insert([{ user_id: userId, wardrobe, version: 1 }]);
        if (error) throw (error as { code?: string }).code === '23505' ? new CloudError('conflict') : mapError(error);
        return 1;
      }
      const { data, error } = await c.from('player_cosmetics').update({ wardrobe, version: version + 1 }).eq('user_id', userId).eq('version', version).select('version');
      if (error) throw (error as { code?: string }).code === '40001' ? new CloudError('conflict') : mapError(error);
      if (!data || data.length === 0) throw new CloudError('conflict');
      return version + 1;
    },
    async getRivals(userId) {
      const { data, error } = await need().from('player_rivalries').select('rivals,version').eq('user_id', userId).maybeSingle();
      if (error) throw mapError(error);
      return { rivals: data?.rivals ?? null, version: (data?.version as number | undefined) ?? 0 };
    },
    async putRivals(userId, rivals, version) {
      const c = need();
      if (version === 0) {
        const { error } = await c.from('player_rivalries').insert([{ user_id: userId, rivals, version: 1 }]);
        if (error) throw (error as { code?: string }).code === '23505' ? new CloudError('conflict') : mapError(error);
        return 1;
      }
      const { data, error } = await c.from('player_rivalries').update({ rivals, version: version + 1 }).eq('user_id', userId).eq('version', version).select('version');
      if (error) throw (error as { code?: string }).code === '40001' ? new CloudError('conflict') : mapError(error);
      if (!data || data.length === 0) throw new CloudError('conflict');
      return version + 1;
    },
    onAuthChange(cb) {
      if (!sb) return () => undefined;
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_IN') cb(toSession(session), 'signed-in');
        else if (event === 'TOKEN_REFRESHED') cb(toSession(session), 'refreshed');
        else if (event === 'SIGNED_OUT') cb(null, session ? 'signed-out' : 'expired');
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
