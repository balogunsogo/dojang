import { describe, expect, it } from 'vitest';
import { dismissInvite, shouldInvite } from '../src/game/profile/invite';
import { KEYS, LocalStore } from '../src/game/profile/local';
import { MemKV } from './helpers/memkv';

describe('milestone invitation (once per trigger)', () => {
  const none = { promotion: false, championship: false };
  it('shows to guests on the first promotion and first title only', () => {
    expect(shouldInvite('promotion', { signedIn: false, dismissed: none, first: true })).toBe(true);
    expect(shouldInvite('promotion', { signedIn: false, dismissed: none, first: false })).toBe(false);
    expect(shouldInvite('championship', { signedIn: true, dismissed: none, first: true })).toBe(false);
  });
  it('a dismissal is permanent and per trigger', () => {
    const kv = new MemKV();
    const store = new LocalStore(kv);
    dismissInvite(store, 'promotion');
    const d = store.readInvite().dismissed;
    expect(shouldInvite('promotion', { signedIn: false, dismissed: d, first: true })).toBe(false);
    expect(shouldInvite('championship', { signedIn: false, dismissed: d, first: true })).toBe(true);
    // Survives a reload (a new store on the same storage).
    expect(new LocalStore(kv).readInvite().dismissed).toEqual({ promotion: true, championship: false });
    expect(JSON.parse(kv.getItem(KEYS.invite)!)).toEqual({ dismissed: { promotion: true, championship: false } });
  });
});
