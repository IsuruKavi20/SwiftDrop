import { useEffect, useState, type FormEvent } from 'react';
import lockIcon from '../../../assets/auth/icon-lock.svg';
import mailIcon from '../../../assets/auth/icon-mail.svg';
import { navigate, routes } from '../../../app/router';
import { AuthError, logIn, startGoogleLogin } from '../api/authApi';
import { forgetNext, landingPage, rememberNextFromUrl, withNext } from '../lib/landing';
import { AuthLayout } from '../components/AuthLayout';
import { Alert, Divider, EntryPoints, GoogleButton, PrimaryButton, TextField } from '../components/FormControls';
import styles from '../components/FormControls.module.css';

/** Figma "SwiftDrop desktop login" / "mobile login". */
export function LoginPage() {
  const [email, setEmail] = useState('');
  const nextParam = new URLSearchParams(window.location.search).get('next');
  const isCourierNext = nextParam === routes.courierApply;
  // "?next=" (e.g. from "Sell with SwiftDrop" or "Register as a courier") is remembered for after login, also across Google login
  useEffect(rememberNextFromUrl, [nextParam]);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await logIn(email, password);
      navigate(landingPage());
    } catch (failure) {
      // The service answers wrong email and wrong password the same way (no hint which one was wrong)
      setError(failure instanceof AuthError ? failure.message : 'Cannot reach SwiftDrop. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      headline="Welcome back."
      tagline="Your parcels are waiting for you. Log in to track, manage and deliver."
      eyebrow={isCourierNext ? 'COURIER REGISTRATION' : 'LOG IN'}
      title={isCourierNext ? 'Log in to apply as a courier' : 'Log in to your account'}
      subtitle={
        isCourierNext
          ? 'Sign in with your SwiftDrop account to continue to the courier application.'
          : 'Enter your details to continue.'
      }
    >
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        {error && <Alert kind="error">{error}</Alert>}
        <TextField id="email" label="Email" icon={mailIcon} type="email" autoComplete="email" required
          placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField id="password" label="Password" icon={lockIcon} type="password" autoComplete="current-password"
          required placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} />
        <p className={styles.forgot}><a href={routes.forgotPassword} onClick={(e) => { e.preventDefault(); navigate(routes.forgotPassword); }}>Forgot password?</a></p>
        <PrimaryButton type="submit" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</PrimaryButton>
      </form>

      <Divider>or continue with</Divider>
      <GoogleButton onClick={() => void startGoogleLogin()} />

      <EntryPoints items={[
        { icon: 'user', title: 'Create an account', text: 'New here?', onClick: () => { forgetNext(); navigate(routes.signup); } },
        { icon: 'truck', title: 'Register as a courier', text: 'Want to deliver?',
          onClick: () => navigate(withNext(routes.signup, routes.courierApply)) },
        { icon: 'store', title: 'Sell with SwiftDrop', text: 'Are you a business?',
          onClick: () => navigate(withNext(routes.signup, routes.merchantApply)) },
        { icon: 'search', title: 'Track without logging in', text: 'Just tracking a parcel?',
          onClick: () => navigate(routes.publicTrack) },
      ]} />
    </AuthLayout>
  );
}
