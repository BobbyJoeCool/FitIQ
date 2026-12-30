import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router'
import { LoadingScreen } from '../../components/common/LoadingScreen'
import { useAuth } from './AuthContext'
import { DEMO_ERROR, DEMO_LOGIN } from './demo'
import { AuthCard } from './PasswordPages'
import styles from './SignInPage.module.css'

/**
 * /demo: opens the shared demo account without a login, for links from the
 * README. Someone already signed in keeps their own account. Signs in as a side
 * effect of opening the page.
 *
 * @returns A loading screen, then the dashboard, or an error with a retry button.
 */
export function DemoPage() {
  const { user, signIn } = useAuth()
  const [failed, setFailed] = useState(false)
  // Effects can run twice for one visit (React's StrictMode does it on purpose).
  const started = useRef(false)

  const open = useCallback(async () => {
    try {
      await signIn(DEMO_LOGIN.email, DEMO_LOGIN.password)
    } catch {
      setFailed(true)
    }
  }, [signIn])

  useEffect(() => {
    // undefined means a stored session is still being read, so wait: it could be theirs.
    if (user !== null || started.current) return
    started.current = true
    void open()
  }, [user, open])

  if (user) return <Navigate to="/" replace />
  if (!failed) return <LoadingScreen />
  return (
    <AuthCard lede="Try the demo.">
      <p className={styles.error} role="alert">
        {DEMO_ERROR}
      </p>
      <button
        type="button"
        className={styles.demo}
        onClick={() => {
          setFailed(false)
          void open()
        }}
      >
        Try again
      </button>
      <p className={styles.note}>
        <Link to="/sign-in">Back to sign in</Link>
      </p>
    </AuthCard>
  )
}
