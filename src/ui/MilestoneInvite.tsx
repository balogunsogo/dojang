import { useEffect, useRef, useState } from 'react';
import { dismissInvite, type InviteTrigger, shouldInvite } from '../game/profile/invite';
import { isUser } from '../game/profile/local';
import { profile } from '../game/profile/profile';
import { useGameStore } from '../store/useGameStore';
import { QuietButton } from './kit';

/**
 * “Keep your progress across devices”: inline, under the promotion note or on
 * the Champion screen. Quiet actions only; the screen's own primary stays the
 * primary. Shown once per trigger, to guests; dismissed for good on any
 * choice or when the player leaves the screen.
 */
export function MilestoneInvite({ trigger, first }: { trigger: InviteTrigger; first: boolean }) {
  const [show] = useState(() => shouldInvite(trigger, { signedIn: isUser(profile().owner.owner), dismissed: profile().store.readInvite().dismissed, first }));
  const handled = useRef(false);
  const dismiss = () => {
    if (handled.current) return;
    handled.current = true;
    dismissInvite(profile().store, trigger);
  };
  const [gone, setGone] = useState(false);
  useEffect(() => () => {
    if (show) dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!show || gone) return null;
  return (
    <div className="milestone-invite" data-testid={`invite-${trigger}`}>
      <p className="invite-title">Keep your progress across devices</p>
      <p className="caption">{trigger === 'championship' ? 'Your title and records are saved on this device. Connect an account to take them anywhere.' : 'Your belts and records are saved on this device. Connect an account to take them anywhere.'}</p>
      <div className="foot-row">
        <QuietButton
          onClick={() => {
            dismiss();
            const s = useGameStore.getState();
            if (s.screen === 'match') s.toMenu('connect');
            else s.setMenuPanel('connect');
          }}
          testid="invite-save"
        >
          Save my progress
        </QuietButton>
        <QuietButton
          className="danger"
          onClick={() => {
            dismiss();
            setGone(true);
          }}
          testid="invite-not-now"
        >
          Not now
        </QuietButton>
      </div>
    </div>
  );
}
