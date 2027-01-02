import { type ClipboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { CloudErrorKind } from '../../game/profile/cloudTypes';
import { accountView } from '../../game/profile/connect';
import { isUser } from '../../game/profile/local';
import { profile } from '../../game/profile/profile';
import { ago } from '../../game/profile/status';
import { useInputDevice } from '../../game/input/device';
import { isTouchDevice } from '../../game/render/quality';
import { CHARACTERS } from '../../game/render/characterFactory';
import { type ActiveOpen, nextPlayerBout, opponentIn, STAGE_NAME, STAGE_OF } from '../../game/tournament/tournament';
import { applyConnect, completeGoogleReturn, googleSignIn, looksLikeEmail, sendCode, signOut, stayGuest, switchAccount, useFlow, verifyCode } from '../../store/accountFlow';
import { type MenuPanel, useGameStore } from '../../store/useGameStore';
import { useAccount } from '../../store/useAccount';
import { GroupLabel, OptionGroup, OptionRow, PrimaryButton, QuietButton, ScreenShell } from '../kit';
import { LEVEL_NAME } from '../levels';
import { SaveStatus } from '../SaveStatus';
import './account.css';

/**
 * Phase 14 sign-in and account screens (handoff §4.3–4.10). Lazy-loaded.
 * Back from any sign-in screen returns to Progress; every error says the
 * player's progress is safe; nothing here ever blocks play.
 */
const go = (p: MenuPanel) => useGameStore.getState().setMenuPanel(p);

export const ERROR_COPY: Record<CloudErrorKind, string> = {
  'invalid-email': 'That doesn’t look like an email address. Check it and try again.',
  offline: 'You’re offline. Your progress is safe on this device; try again when you’re connected.',
  rate: 'Please wait a minute before asking for another code.',
  'wrong-code': 'That code didn’t match. Check the latest email and try again.',
  'expired-code': 'That code has expired.',
  attempts: 'Too many tries. Ask for a new code in 5 minutes.',
  unavailable: 'Sign-in isn’t available right now. Your progress is safe on this device; try again later.',
  refused: 'Sign-in isn’t available right now. Your progress is safe on this device; try again later.',
  auth: 'Sign-in isn’t available right now. Your progress is safe on this device; try again later.',
  conflict: 'Sign-in isn’t available right now. Your progress is safe on this device; try again later.',
  missing: 'Sign-in isn’t available right now. Your progress is safe on this device; try again later.',
  cancelled: 'Google sign-in was cancelled. Nothing changed; your progress is still on this device.',
};

/** Seconds left until `at` (re-renders every second while counting). */
function useCountdown(at: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!at || at <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [at]);
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : 0;
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const framed = () => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

/* ── AuthField ─────────────────────────────────────────────────────── */
function AuthField({ label, value, onChange, error, inputRef, autoFocus, note }: { label: string; value: string; onChange(v: string): void; error?: string | null; inputRef?: React.RefObject<HTMLInputElement | null>; autoFocus?: boolean; note?: ReactNode }) {
  const id = useId();
  return (
    <div className={`auth-field ${error ? 'err' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={inputRef}
        type="email"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="you@example.com"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        data-testid="auth-email"
      />
      {error && (
        <p className="field-error" id={`${id}-err`} role="alert">
          {error}
        </p>
      )}
      {note}
    </div>
  );
}

/* ── Google button (official mark; dark theme per Google's branding guidelines) ── */
function GoogleButton({ onClick, disabled, buttonRef }: { onClick(): void; disabled?: boolean; buttonRef?: React.RefObject<HTMLButtonElement | null> }) {
  return (
    <button type="button" className="gsi-button" onClick={onClick} disabled={disabled} ref={buttonRef} data-testid="google">
      <svg className="gsi-logo" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
      <span className="gsi-text">Continue with Google</span>
    </button>
  );
}

/* ── Connect (“Save your progress”) ───────────────────────────────── */
export function Connect() {
  const f = useFlow();
  const [email, setEmail] = useState(f.email);
  const googleRef = useRef<HTMLButtonElement>(null);
  const dev = useInputDevice();
  const wait = useCountdown(f.error === 'rate' ? f.resendAt : null);
  const touch = isTouchDevice();
  const back = () => {
    useFlow.getState().set({ error: null, notice: null });
    go('progress');
  };
  useEffect(() => {
    // After a cancelled Google sign-in, focus returns to the Google button.
    if (f.notice) googleRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const valid = looksLikeEmail(email);
  const sending = f.busy === 'sending';
  const fieldError = f.error && f.error !== 'cancelled' ? ERROR_COPY[f.error] : null;
  return (
    <ScreenShell
      title="Save your progress"
      titleId="t-connect"
      onBack={back}
      backLabel="Progress"
      className="auth-screen"
      footer={
        <QuietButton onClick={back} testid="keep-guest">
          Keep playing as a guest
        </QuietButton>
      }
    >
      {f.notice && (
        <p className="status-line" role="status" data-testid="connect-notice">
          {f.notice}
        </p>
      )}
      <p className="body-copy">Connect an account to keep your belt, records and achievements on any device. No password, and nothing changes in the game.</p>
      <form
        className="auth-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !sending && !wait) void sendCode(email);
          else if (!valid) useFlow.getState().set({ error: 'invalid-email' });
        }}
      >
        <AuthField
          label="Email"
          value={email}
          onChange={(v) => {
            setEmail(v);
            if (f.error === 'invalid-email') useFlow.getState().set({ error: null });
          }}
          error={fieldError}
          autoFocus={!touch}
          note={dev.device === 'gamepad' ? <p className="caption">Use the keyboard or touch to enter your email.</p> : undefined}
        />
        <PrimaryButton onClick={() => (valid ? void sendCode(email) : useFlow.getState().set({ error: 'invalid-email' }))} hint={wait ? mmss(wait) : 'Enter'} disabled={!valid || sending || wait > 0} testid="send-code">
          {sending ? 'Sending code…' : 'Send code'}
        </PrimaryButton>
      </form>
      {!framed() && (
        <>
          <p className="or-divider" aria-hidden>
            <span>or</span>
          </p>
          <GoogleButton onClick={() => void googleSignIn()} disabled={f.busy === 'google'} buttonRef={googleRef} />
        </>
      )}
      <p className="caption">We use your email only to sign you in. Google shares your name and email with DOJANG; nothing else.</p>
    </ScreenShell>
  );
}

/* ── OtpInput ──────────────────────────────────────────────────────── */
const clean = (s: string) => s.replace(/[\s-]/g, '').replace(/\D/g, '').slice(0, 6);

function OtpInput({ value, onChange, onComplete, error, disabled, inputRef, describedBy }: { value: string; onChange(v: string): void; onComplete(v: string): void; error: boolean; disabled: boolean; inputRef: React.RefObject<HTMLInputElement | null>; describedBy?: string }) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const set = (raw: string) => {
    const v = clean(raw);
    onChange(v);
    if (v.length === 6) onComplete(v);
  };
  return (
    <div className="otp-field">
      <label htmlFor={id} className="otp-label">
        Verification code
      </label>
      <div className={`otp ${error ? 'err' : ''} ${focused ? 'focus' : ''}`}>
        <input
          id={id}
          ref={inputRef}
          value={value}
          onChange={(e) => set(e.target.value)}
          onPaste={(e: ClipboardEvent<HTMLInputElement>) => {
            e.preventDefault();
            set(e.clipboardData.getData('text'));
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          maxLength={6}
          aria-label="Verification code, 6 digits"
          aria-invalid={error}
          aria-describedby={describedBy}
          disabled={disabled}
          data-testid="otp"
        />
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={`cell ${i === Math.min(value.length, 5) && focused ? 'current' : ''} ${i === 3 ? 'gap' : ''}`} aria-hidden>
            {value[i] ?? ''}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── Code (“Check your email”) ────────────────────────────────────── */
export function Code() {
  const f = useFlow();
  const [code, setCode] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const resendIn = useCountdown(f.resendAt);
  const verifying = f.busy === 'verifying' || f.busy === 'connecting';
  const errId = useId();
  useEffect(() => {
    // Focus the code field (on phones this brings up the numeric keyboard).
    ref.current?.focus();
  }, []);
  useEffect(() => {
    // A wrong code keeps focus and selects everything, ready to type again.
    if (f.error === 'wrong-code') {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [f.error]);
  const blocked = f.error === 'attempts';
  const submit = (v: string) => {
    if (v.length === 6 && !verifying && !blocked) void verifyCode(v);
  };
  const toEmail = () => {
    useFlow.getState().set({ error: null, notice: null });
    go('connect');
  };
  return (
    <ScreenShell title="Check your email" titleId="t-code" onBack={toEmail} backLabel="Email" className="auth-screen code-screen">
      <p className="body-copy">
        We sent a 6-digit code to <strong data-testid="code-email">{f.email}</strong>. Enter it here; you can paste it too.
      </p>
      <div className="code-entry">
        <OtpInput value={code} onChange={setCode} onComplete={submit} error={f.error === 'wrong-code' || f.error === 'expired-code' || blocked} disabled={verifying} inputRef={ref} describedBy={errId} />
        <div id={errId} className="code-msg">
          {f.error ? (
            <p className="field-error" role="alert" data-testid="code-error">
              {ERROR_COPY[f.error]}
            </p>
          ) : f.notice ? (
            <p className="caption" role="status" data-testid="code-notice">
              {f.notice}
            </p>
          ) : (
            <p className="caption">The code works for 10 minutes.</p>
          )}
        </div>
        <div className="code-actions">
          {f.error === 'expired-code' ? (
            <QuietButton onClick={() => void sendCode(f.email, true)} testid="send-new-code">
              Send a new code
            </QuietButton>
          ) : (
            <button type="button" className="btn-quiet" disabled={resendIn > 0 || f.busy === 'sending'} onClick={() => void sendCode(f.email, true)} data-testid="resend">
              <span>Resend code</span>
              {resendIn > 0 && <kbd className="hint-key">{mmss(resendIn)}</kbd>}
            </button>
          )}
          <QuietButton onClick={toEmail} testid="different-email">
            Use a different email
          </QuietButton>
        </div>
        <div className="code-primary">
          <PrimaryButton onClick={() => submit(code)} hint="Enter" disabled={code.length !== 6 || verifying || blocked} testid="verify">
            {verifying ? 'Verifying…' : 'Verify'}
          </PrimaryButton>
        </div>
      </div>
    </ScreenShell>
  );
}

/* ── Google return (“Signing you in”) ─────────────────────────────── */
export function AuthReturn() {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void completeGoogleReturn();
  }, []);
  return (
    <ScreenShell title="Signing you in" titleId="t-auth-return" className="auth-screen auth-return">
      <p className="body-copy signing">
        <i className="ring" aria-hidden />
        Finishing with Google, then back to Progress. Your progress on this device is safe.
      </p>
    </ScreenShell>
  );
}

/* ── Bring your progress together (reconciliation) ────────────────── */
function openLine(o: ActiveOpen) {
  const b = nextPlayerBout(o);
  const opp = b ? opponentIn(o, b) : null;
  const stage = b ? `${STAGE_NAME[STAGE_OF[b.id]]} next` : 'In progress';
  return `No. ${o.number} · ${stage}${opp ? `, v ${CHARACTERS[opp].name}` : ''} · ${LEVEL_NAME[o.difficulty]}`;
}

export function Merge() {
  const f = useFlow();
  const m = f.pending;
  const [legacy, setLegacy] = useState<'max' | 'add'>('max');
  const [keep, setKeep] = useState<'account' | 'device'>(m?.decision.open?.default ?? 'account');
  useEffect(() => {
    if (!m) go('progress');
  }, [m]);
  if (!m) return null;
  const q = (m.decision.legacy ? 1 : 0) + (m.decision.open ? 1 : 0);
  const av = accountView(m.account);
  const belt = [av.progress.belt, m.device.view.progress.belt].sort((a, b) => ['white', 'yellow', 'green'].indexOf(b) - ['white', 'yellow', 'green'].indexOf(a))[0];
  const L = m.decision.legacy;
  const busy = f.busy === 'connecting';
  const auto = ['Every completed training activity', 'Every achievement earned', 'Best accuracy, times and combos (the best of each)', `Belt: ${belt[0].toUpperCase() + belt.slice(1)}, the higher one earned`, 'Matches played since this update (each counted once)', 'Dojang Open history from both'];
  return (
    <ScreenShell
      title="Bring your progress together"
      titleId="t-merge"
      onBack={() => void stayGuest()}
      backLabel="Cancel"
      className="wide merge-screen"
      footer={
        <div className="merge-foot">
          <PrimaryButton onClick={() => void applyConnect(m, { legacy, open: keep })} hint="Enter" disabled={busy} testid="combine">
            {busy ? 'Combining…' : 'Combine progress'}
          </PrimaryButton>
          <QuietButton onClick={() => void stayGuest()} testid="stay-guest">
            Stay a guest
          </QuietButton>
        </div>
      }
    >
      <p className="body-copy">
        This device and your account both have progress. Most of it combines on its own; {q === 1 ? 'one thing needs' : 'two things need'} your choice.
      </p>
      {f.error && (
        <p className="field-error" role="alert">
          {ERROR_COPY[f.error]}
        </p>
      )}
      <GroupLabel>Combined automatically</GroupLabel>
      <ul className="auto-list" data-testid="merge-auto">
        {auto.map((t, i) => (
          <li key={t} className={i >= 3 ? 'more' : ''}>
            {t}
          </li>
        ))}
      </ul>
      {L && (
        <section data-testid="merge-legacy">
          <GroupLabel>Your earlier match totals</GroupLabel>
          <p className="merge-explain">
            Totals from before accounts existed can’t be matched up game by game. This device: {L.device.played} played, {L.device.won} won. Your account: {L.account.played} played, {L.account.won} won.
          </p>
          <OptionGroup label="Your earlier match totals">
            <OptionRow group="legacy" name="max" checked={legacy === 'max'} onSelect={() => setLegacy('max')} title="Keep the larger of each (recommended)" description={`${L.max.played} played · ${L.max.won} won. Safe if one device copied the other.`} testid="legacy-max" />
            <OptionRow group="legacy" name="add" checked={legacy === 'add'} onSelect={() => setLegacy('add')} title="Add them together" description={`${L.add.played} played · ${L.add.won} won. Only if you played separately on both.`} testid="legacy-add" />
          </OptionGroup>
        </section>
      )}
      {m.decision.open && (
        <section data-testid="merge-open">
          <GroupLabel>Both have a Dojang Open in progress. Keep one:</GroupLabel>
          <OptionGroup label="Both have a Dojang Open in progress. Keep one">
            <OptionRow group="open" name="account" checked={keep === 'account'} onSelect={() => setKeep('account')} title="The Open in your account" description={openLine(m.decision.open.account)} testid="open-account" />
            <OptionRow group="open" name="device" checked={keep === 'device'} onSelect={() => setKeep('device')} title="The Open on this device" description={openLine(m.decision.open.device)} testid="open-device" />
          </OptionGroup>
          <p className="caption">The other Open is kept in history as abandoned at its best round. This device’s progress stays backed up until the combined version is saved.</p>
        </section>
      )}
    </ScreenShell>
  );
}

/* ── Account ───────────────────────────────────────────────────────── */
function deviceLabel() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'this device';
  return `${browser} on ${os}`;
}

function downloadProgress() {
  const p = profile();
  const data = { exportedAt: new Date().toISOString(), progress: p.view.progress, tournament: p.tournament(), statistics: p.view.stats, achievements: p.view.earned };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'dojang-progress.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Account() {
  const acct = useAccount();
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!isUser(acct.owner.owner)) go('connect');
  }, [acct.owner.owner]);
  if (!isUser(acct.owner.owner)) return null;
  const pending = acct.facts.queue;
  return (
    <ScreenShell title="Account" titleId="t-account" onBack={() => go('progress')} backLabel="Progress" className="account-screen">
      <p className="body-copy muted">Your belt, records, achievements and Open history follow you to any device where you sign in. Settings and your fighter choice stay with each device.</p>
      <dl className="account-rows" data-testid="account-rows">
        <div>
          <dt>Signed in as</dt>
          <dd data-testid="account-email">{acct.owner.email}</dd>
        </div>
        <div>
          <dt>Sign-in method</dt>
          <dd>{acct.owner.method === 'google' ? 'Google' : 'Email code'}</dd>
        </div>
        <div>
          <dt>Save status</dt>
          <dd>
            <SaveStatus status={acct.status} suffix={acct.status === 'synced' ? ago(acct.lastSyncedAt) : pending > 0 ? `${pending} change${pending === 1 ? '' : 's'} waiting` : undefined} testid="account-status" />
          </dd>
        </div>
        <div>
          <dt>This device</dt>
          <dd>
            {deviceLabel()}
            {acct.owner.connectedAt && ` · connected ${new Date(acct.owner.connectedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`}
          </dd>
        </div>
      </dl>
      {confirming ? (
        <SignOutConfirm onCancel={() => setConfirming(false)} />
      ) : (
        <div className="account-actions">
          <QuietButton onClick={() => setConfirming(true)} testid="sign-out">
            Sign out
          </QuietButton>
          <QuietButton onClick={() => void switchAccount()} testid="switch-account">
            Switch account
          </QuietButton>
          <QuietButton onClick={downloadProgress} testid="download-progress">
            Download my progress
          </QuietButton>
        </div>
      )}
    </ScreenShell>
  );
}

function SignOutConfirm({ onCancel }: { onCancel(): void }) {
  const acct = useAccount();
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stayRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const pending = acct.facts.queue;
  const online = acct.facts.online;
  // Removing this device's copy is allowed only when nothing would be lost (pending changes are pushed first).
  const canRemove = pending === 0 || online;
  useEffect(() => {
    opener.current = document.activeElement;
    stayRef.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', k, true);
    return () => {
      window.removeEventListener('keydown', k, true);
      // Focus goes back to whatever opened the confirm (the Sign out button is re-rendered; find it).
      (document.querySelector('[data-testid=sign-out]') as HTMLElement | null)?.focus();
    };
  }, [onCancel]);
  return (
    <div className="signout-confirm" role="alertdialog" aria-labelledby="signout-q" aria-describedby="signout-more" data-testid="signout-confirm">
      <p id="signout-q" className="q">
        <strong>Sign out of {acct.owner.email}?</strong> <span id="signout-more">You’ll play as a new guest on this device. Your progress stays in your account and comes back when you sign in.</span>
      </p>
      {pending > 0 && (
        <p className="feedback warn" data-testid="signout-pending">
          {pending} change{pending === 1 ? '' : 's'} haven’t synced yet. They stay on this device and sync next time you sign in here.
        </p>
      )}
      <label className={`check-row ${canRemove ? '' : 'disabled'}`}>
        <input type="checkbox" checked={remove && canRemove} disabled={!canRemove} onChange={(e) => setRemove(e.target.checked)} data-testid="signout-remove" />
        <span>Also remove my progress from this device (shared computer)</span>
      </label>
      {!canRemove && <p className="caption">Connect to the internet first so nothing is lost.</p>}
      {error && (
        <p className="feedback warn" role="alert">
          {error}
        </p>
      )}
      <div className="account-actions">
        <QuietButton
          onClick={() => {
            if (busy) return;
            setBusy(true);
            signOut({ removeLocal: remove && canRemove })
              .then(() => go('progress'))
              .catch(() => {
                setBusy(false);
                setError('Connect to the internet first so nothing is lost.');
              });
          }}
          testid="signout-confirm-yes"
        >
          Sign out
        </QuietButton>
        <button type="button" className="btn-quiet" ref={stayRef} onClick={onCancel} data-testid="signout-stay">
          <span>Stay signed in</span>
        </button>
      </div>
    </div>
  );
}

