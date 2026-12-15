// Sign-in for the real game (Supabase Auth, email and password). Hand-written, not generated.
// Signed out: the sign-in screen, styled like the design's Welcome screen. Signed in: the game with saved data.
import React, { useEffect, useState } from 'react';
import RealGame from '../RealGame.jsx';
import { ensureProfile, message, sb } from '../backend/data.js';

const ORANGE = '#ff5b1f';
const here = () => `${location.origin}${location.pathname}`;

/** The design's phone frame (full screen on a real phone, see global.css). */
export function Device({ children }) {
  return (
    <div className="stage" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>
      <div className="device" style={{ width: 390, height: 844, borderRadius: 56, background: '#050505', padding: 10, boxShadow: '0 40px 90px rgba(0,0,0,.22),0 0 0 1.5px #2a2a2a', flex: 'none' }}>
        <div className="screen" style={{ position: 'relative', width: '100%', height: '100%', borderRadius: 46, overflow: 'hidden', background: '#111', color: '#f5f5f4' }}>
          {children}
        </div>
      </div>
    </div>
  );
}

const field = {
  height: 56, borderRadius: 18, border: '1.5px solid #262626', background: '#1a1a1a', color: '#f5f5f4',
  padding: '0 18px', font: '500 16px Geist,sans-serif', width: '100%',
};
const label = { font: '500 13px Geist,sans-serif', color: '#9a9a97' };
const linkBtn = { border: 0, background: 'transparent', color: '#c9c9c6', font: '500 14px Geist,sans-serif', cursor: 'pointer', padding: 8 };

function Field({ name, ...rest }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={label}>{name}</span>
      <input style={field} {...rest} />
    </label>
  );
}

/** mode: signin | signup | reset (send a reset link) | newpass (after following the link) */
function AuthScreen({ initialMode = 'signin', joinCode }) {
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { text, bad }
  useEffect(() => setMode(initialMode), [initialMode]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      if (mode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else if (mode === 'signup') {
        if (!name.trim()) throw new Error('Add your name. It’s what other players see.');
        const { data, error } = await sb.auth.signUp({
          email: email.trim(), password,
          options: { data: { display_name: name.trim().slice(0, 40) }, emailRedirectTo: location.href },
        });
        if (error) throw error;
        if (!data.session) setNote({ text: `Check ${email.trim()} for a link to confirm your account, then come back and sign in.` });
      } else if (mode === 'reset') {
        const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: here() });
        if (error) throw error;
        setNote({ text: `If there's an account for ${email.trim()}, a reset link is on its way.` });
      } else if (mode === 'newpass') {
        const { error } = await sb.auth.updateUser({ password });
        if (error) throw error;
        history.replaceState(null, '', here());
        location.reload();
      }
    } catch (err) {
      setNote({ text: message(err), bad: true });
    } finally {
      setBusy(false);
    }
  };

  const title = { signin: ['Welcome', 'Back'], signup: ['Make Your', 'Account'], reset: ['Reset Your', 'Password'], newpass: ['Choose A New', 'Password'] }[mode];
  const cta = { signin: 'Sign In', signup: 'Create Account', reset: 'Send Reset Link', newpass: 'Save Password' }[mode];
  const ready = (mode === 'reset' || email.trim()) && (mode === 'reset' || password.length >= 8) && (mode !== 'signup' || name.trim());
  const go = (m) => { setMode(m); setNote(null); };

  return (
    <Device>
      <form onSubmit={submit} style={{
        position: 'absolute', inset: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, padding: '62px 24px 34px',
        background: 'radial-gradient(120% 60% at 70% 85%,rgba(255,91,31,.16),transparent 60%),#111',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ width: 48, height: 48, borderRadius: 24, background: '#1c1c1c', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 30px rgba(255,91,31,.35)' }}>
            <div style={{ width: 18, height: 18, borderRadius: 9, border: `3px solid ${ORANGE}` }} />
          </div>
          <div style={{ font: '700 17px Geist,sans-serif', letterSpacing: '0.02em' }}>LMS</div>
          <div style={{ width: 48 }} />
        </div>
        <div style={{ marginTop: 18, font: '400 15px/1.5 Geist,sans-serif', color: '#9a9a97' }}>
          {joinCode ? `Sign in or make an account to join league ${joinCode}.` : 'Premier League survivor games with your mates.'}
        </div>
        <div style={{ font: '700 42px/1.02 Geist,sans-serif', letterSpacing: '-0.03em', marginBottom: 10 }}>
          {title[0]} <span style={{ color: ORANGE }}>{title[1]}</span>
        </div>
        {mode === 'signup' && <Field name="Your name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Jamie Moss" autoComplete="name" maxLength={40} />}
        {mode !== 'newpass' && <Field name="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />}
        {mode !== 'reset' && (
          <Field name={mode === 'newpass' ? 'New password' : 'Password'} type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} />
        )}
        {note && <div style={{ font: '400 14px/1.45 Geist,sans-serif', color: note.bad ? '#e5734d' : '#ff7a47' }}>{note.text}</div>}
        <div style={{ flex: 1 }} />
        <button type="submit" disabled={!ready || busy} style={{
          height: 60, borderRadius: 20, border: 0, cursor: 'pointer', font: '600 17px Geist,sans-serif',
          background: ready && !busy ? ORANGE : '#222', color: ready && !busy ? '#fff' : '#55554f',
        }}>{busy ? 'One moment…' : cta}</button>
        <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap' }}>
          {mode === 'signin' && <><button type="button" style={linkBtn} onClick={() => go('signup')}>New here? Make an account</button>
            <button type="button" style={linkBtn} onClick={() => go('reset')}>Forgot password</button></>}
          {(mode === 'signup' || mode === 'reset') && <button type="button" style={linkBtn} onClick={() => go('signin')}>I have an account. Sign in</button>}
        </div>
        <a href="#demo" style={{ textAlign: 'center', font: '400 13px Geist,sans-serif', color: '#77776f' }}>Look around the demo first</a>
      </form>
    </Device>
  );
}

function SignOut({ name }) {
  return (
    <button onClick={() => sb.auth.signOut()} title={`Signed in as ${name}`} style={{
      position: 'fixed', top: 12, right: 12, zIndex: 50, height: 32, padding: '0 14px', borderRadius: 16,
      border: '1px solid #2a2a2a', background: '#1a1a1a', color: '#c9c9c6', font: '500 13px Geist,sans-serif', cursor: 'pointer',
    }}>Sign out</button>
  );
}

export default function AuthGate() {
  const [session, setSession] = useState(undefined); // undefined while we check
  const [profile, setProfile] = useState(null);
  const [recovering, setRecovering] = useState(false);
  const [err, setErr] = useState(null);
  const joinCode = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || null;

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const uid = session?.user?.id;
  useEffect(() => {
    setProfile(null);
    setErr(null);
    if (session?.user) ensureProfile(session.user).then(setProfile, (e) => setErr(message(e)));
  }, [uid]);

  if (session === undefined) return <Device />;
  if (!session || recovering) return <AuthScreen initialMode={recovering ? 'newpass' : 'signin'} joinCode={joinCode} />;
  if (err) return <Device><div style={{ padding: '80px 24px', font: '400 15px/1.5 Geist,sans-serif' }}>{err} <a href="" onClick={() => location.reload()}>Try again</a></div></Device>;
  if (!profile) return <Device />;
  return (
    <>
      <SignOut name={profile.display_name} />
      <RealGame key={uid} user={session.user} profile={profile} joinCode={joinCode} deadline="Before deadline" darts="Entries open" />
    </>
  );
}
