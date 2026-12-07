import type { LocalStore } from './local';

/**
 * The milestone invitation (handoff §4.8): once after the first promotion and
 * once after the first championship, to guests only. “Not now”, “Save my
 * progress” or leaving the screen dismisses that trigger for good
 * (dojang.invite.v1).
 */
export type InviteTrigger = 'promotion' | 'championship';

export function shouldInvite(trigger: InviteTrigger, o: { signedIn: boolean; dismissed: Record<InviteTrigger, boolean>; first: boolean }): boolean {
  return !o.signedIn && o.first && !o.dismissed[trigger];
}

export function dismissInvite(store: LocalStore, trigger: InviteTrigger) {
  const v = store.readInvite();
  if (v.dismissed[trigger]) return;
  store.writeInvite({ dismissed: { ...v.dismissed, [trigger]: true } });
}
