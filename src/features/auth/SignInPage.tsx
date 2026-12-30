import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { useAuth } from './AuthContext'
import { DEMO_ERROR, DEMO_LOGIN } from './demo'
import styles from './SignInPage.module.css'

/**
 * /sign-in: the email and password form, and a one-tap way into the demo.
 * Afterward, returns to the screen the visitor first asked for.
 *
 * @returns The page.
 */
export function SignInPage() {
  const { user, signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Which of the two ways in is under way, if any.
  const [busy, setBusy] = useState<'form' | 'demo' | null>(null)

  // The demo always starts on the dashboard: the screen asked for could be a plan
  // or workout that belongs to another account.
  if (user) return <Navigate to={busy === 'demo' ? '/' : from} replace />

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy('form')
    try {
      await signIn(email.trim(), password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Try again.')
      setBusy(null)
    }
  }

  /** Signs in to the shared demo account. */
  async function openDemo() {
    setError(null)
    setBusy('demo')
    try {
      await signIn(DEMO_LOGIN.email, DEMO_LOGIN.password)
      navigate('/', { replace: true })
    } catch {
      // Not the real message: "wrong password" would make no sense here.
      setError(DEMO_ERROR)
      setBusy(null)
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <h1 className={styles.brand}>FitIQ</h1>
        <p className={styles.lede}>Sign in to your account.</p>
        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <label className={styles.field}>
            Email
            <input
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            Password
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <button
            className={styles.submit}
            type="submit"
            disabled={busy !== null || !email || !password}
          >
            {busy === 'form' ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <button type="button" className={styles.demo} onClick={openDemo} disabled={busy !== null}>
          {busy === 'demo' ? 'Opening the demo…' : 'Try the demo'}
        </button>
        <p className={styles.hint}>Made-up data, no account needed. Resets every week.</p>
        <p className={styles.note}>
          <Link to="/forgot-password">Forgot your password?</Link>
        </p>
        <p className={styles.note}>FitIQ is invite-only. Ask the household owner for an invite.</p>
      </div>
    </main>
  )
}
