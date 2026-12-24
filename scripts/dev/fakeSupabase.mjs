// Fake Supabase (auth + PostgREST) for Playwright: no network, no real project.
// Shared by every browser context ("device") in a run.
export const SB = 'https://dojang-test.supabase.co';
export const db = { users: new Map(), events: [], baselines: [], open: new Map(), cosmetics: new Map(), rivals: new Map(), clock: Date.parse('2026-12-06T12:00:00Z'), pushes: 0 };
export const CODE = '482193';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function sessionFor(email) {
  if (!db.users.has(email)) db.users.set(email, `0000000${db.users.size + 1}-aaaa-4bbb-8ccc-000000000000`);
  const id = db.users.get(email);
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id, aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: new Date().toISOString() };
  const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, email, role: 'authenticated', aud: 'authenticated', exp, iat: exp - 3600, session_id: 's' })}.sig`;
  return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `r-${id}`, user };
}
const userOf = (req) => {
  const h = req.headers()['authorization'] ?? '';
  try { return JSON.parse(Buffer.from(h.split(' ')[1].split('.')[1], 'base64url').toString()).sub; } catch { return null; }
};
const json = (route, status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
function filterRows(rows, url) {
  const q = url.searchParams;
  let out = rows;
  for (const [k, v] of q) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
    const [op, val] = [v.slice(0, v.indexOf('.')), v.slice(v.indexOf('.') + 1)];
    out = out.filter((r) => (op === 'eq' ? String(r[k]) === val : op === 'gte' ? String(r[k]) >= val : true));
  }
  return out;
}
export async function fakeSupabase(ctx) {
  await ctx.route(`${SB}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    if (path === '/auth/v1/otp') return json(route, 200, {});
    if (path === '/auth/v1/verify') return body.token === CODE ? json(route, 200, sessionFor(body.email)) : json(route, 403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
    if (path === '/auth/v1/user') return json(route, 200, sessionFor([...db.users].find(([, id]) => id === userOf(req))?.[0] ?? 'x@example.com').user);
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    const uid = userOf(req);
    if (path === '/rest/v1/progress_events') {
      if (req.method() === 'POST') {
        db.pushes++;
        for (const r of body) if (!db.events.some((e) => e.id === r.id)) db.events.push({ ...r, received_at: new Date((db.clock += 1000)).toISOString() });
        return json(route, 201, []);
      }
      return json(route, 200, filterRows(db.events.filter((e) => e.user_id === uid), url));
    }
    if (path === '/rest/v1/legacy_baselines') {
      if (req.method() === 'POST') {
        for (const r of body) if (!db.baselines.some((x) => x.user_id === r.user_id && x.install_id === r.install_id)) db.baselines.push({ ...r, imported_at: new Date().toISOString() });
        return json(route, 201, []);
      }
      return json(route, 200, db.baselines.filter((x) => x.user_id === uid));
    }
    if (path === '/rest/v1/open_state') {
      const cur = db.open.get(uid);
      if (req.method() === 'GET') return json(route, 200, cur ? [{ active: cur.active, version: cur.version }] : []);
      if (req.method() === 'POST') { if (cur) return json(route, 409, { code: '23505' }); db.open.set(uid, { active: body[0].active, version: 1 }); return json(route, 201, []); }
      if (req.method() === 'PATCH') {
        const v = Number(url.searchParams.get('version').slice(3));
        if (!cur || cur.version !== v) return json(route, 200, []);
        db.open.set(uid, { active: body.active, version: v + 1 });
        return json(route, 200, [{ version: v + 1 }]);
      }
    }
    if (path === '/rest/v1/player_cosmetics') {
      const cur = db.cosmetics.get(uid);
      if (req.method() === 'GET') return json(route, 200, cur ? [{ wardrobe: cur.wardrobe, version: cur.version }] : []);
      if (req.method() === 'POST') { if (cur) return json(route, 409, { code: '23505' }); db.cosmetics.set(uid, { wardrobe: body[0].wardrobe, version: 1 }); return json(route, 201, []); }
      if (req.method() === 'PATCH') {
        const v = Number(url.searchParams.get('version').slice(3));
        if (!cur || cur.version !== v) return json(route, 200, []);
        db.cosmetics.set(uid, { wardrobe: body.wardrobe, version: v + 1 });
        return json(route, 200, [{ version: v + 1 }]);
      }
    }
    if (path === '/rest/v1/player_rivalries') {
      const cur = db.rivals.get(uid);
      if (req.method() === 'GET') return json(route, 200, cur ? [{ rivals: cur.rivals, version: cur.version }] : []);
      if (req.method() === 'POST') { if (cur) return json(route, 409, { code: '23505' }); db.rivals.set(uid, { rivals: body[0].rivals, version: 1 }); return json(route, 201, []); }
      if (req.method() === 'PATCH') {
        const v = Number(url.searchParams.get('version').slice(3));
        if (!cur || cur.version !== v) return json(route, 200, []);
        db.rivals.set(uid, { rivals: body.rivals, version: v + 1 });
        return json(route, 200, [{ version: v + 1 }]);
      }
    }
    return json(route, 404, { message: `unmocked ${req.method()} ${path}` });
  });
}

