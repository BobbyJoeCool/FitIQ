import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as data from '../../lib/data'
import { AuthContext, type AuthState } from './AuthContext'
import { isDemoAccount } from './demo'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthState['user']>(undefined)

  useEffect(() => {
    let active = true
    data
      .getCurrentUser()
      .then((current) => {
        if (active) setUser(current)
      })
      .catch(() => {
        if (active) setUser(null)
      })
    const unsubscribe = data.onAuthChange((next) => {
      if (active) setUser(next)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    setUser(await data.signIn(email, password))
  }, [])

  const signOut = useCallback(async () => {
    // Many visitors share the demo account, so signing out of it ends only this
    // visitor's session. For everyone else it ends the account's sessions everywhere.
    await data.signOut(isDemoAccount(user?.email) ? 'local' : 'global')
    // The sign-in screen can appear before the server has answered, so someone may
    // already be signed in again. Read who that is instead of assuming nobody.
    setUser(await data.getCurrentUser().catch(() => null))
  }, [user])

  const value = useMemo(() => ({ user, signIn, signOut }), [user, signIn, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
