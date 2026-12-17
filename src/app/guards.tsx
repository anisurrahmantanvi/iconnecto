import { activateIconnecto } from '@/services/profiles'
import { amIDeactivated, cancelAccountDeletion, myDeletionDate, reactivateAccount } from '@/services/deactivation'
import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from './AuthProvider'
import { Button } from '@/components/ui/Button'
import { GlassPanel } from '@/components/ui/GlassPanel'
import { Logo } from '@/components/ui/Logo'
import { env, missingEnv, unsafeKey } from '@/lib/env'
import { MfaChallenge } from '@/components/auth/MfaChallenge'
import { EmailChallenge } from '@/components/auth/EmailChallenge'
import { emailStepOn, isSessionChecked, pendingMfaFactor, sessionIdOf } from '@/services/security'

export function Splash({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="splash" role="status" aria-live="polite">
      <div className="col center" style={{ alignItems: 'center', gap: 16 }}>
        <Logo size={88} decorative className="logo--pulse" />
        <strong style={{ letterSpacing: '-0.02em', fontSize: 20 }}>iConnecto</strong>
        <span className="sr-only">{label}</span>
      </div>
    </div>
  )
}

/** Shown instead of the app when required configuration is missing, with exact instructions. */
export function ConfigGate({ children }: { children: React.ReactNode }) {
  if (unsafeKey) {
    return (
      <div className="auth">
        <GlassPanel className="auth__card" role="alert">
          <ShieldAlert size={32} color="var(--danger)" aria-hidden />
          <h1>Unsafe key detected</h1>
          <p className="muted">
            VITE_SUPABASE_PUBLISHABLE_KEY looks like a service-role / secret key. Anything starting with VITE_ is shipped to every
            visitor's browser. Replace it with the project's <strong>publishable (anon)</strong> key, rotate the leaked key in the
            Supabase dashboard, then restart the dev server.
          </p>
        </GlassPanel>
      </div>
    )
  }
  if (missingEnv.length) {
    return (
      <div className="auth">
        <GlassPanel className="auth__card" role="alert">
          <ShieldAlert size={32} color="var(--accent)" aria-hidden />
          <h1>Finish setup</h1>
          <p className="muted">iConnecto needs your Supabase project settings before it can start.</p>
          <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
            <li>Copy <code>.env.example</code> to <code>.env</code></li>
            <li>Fill in: <code>{missingEnv.join(', ')}</code></li>
            <li>Restart <code>npm run dev</code></li>
          </ol>
          <p className="small faint">Find them in Supabase → Project Settings → API. Use the publishable key, never the service-role key.</p>
        </GlassPanel>
      </div>
    )
  }
  void env
  return <>{children}</>
}

/** Redirects to /login when signed out; waits for session restore so a refresh does not flash the login page. */
export function ProtectedRoute() {
  const { session, loading, profile, profileError, retryProfile, signOut } = useAuth()
  const location = useLocation()
  const [activating, setActivating] = useState(false)
  const [activateError, setActivateError] = useState<string | null>(null)
  // null = not checked yet, '' = no second step needed, otherwise the factor to ask for.
  const [mfa, setMfa] = useState<string | null>(null)
  const uid = session?.user.id ?? ''
  const sid = sessionIdOf(session)
  const [emailDone, setEmailDone] = useState(0)
  const [off, setOff] = useState<boolean | null>(null)
  const [delDate, setDelDate] = useState<string | null>(null)
  const needEmail = !!session && emailStepOn(session.user) && !isSessionChecked(sid) && !!session.user.email
  useEffect(() => {
    if (!uid) { setMfa(null); return }
    let on = true
    setMfa(null)
    void pendingMfaFactor().then((f) => on && setMfa(f ?? '')).catch(() => on && setMfa(''))
    return () => { on = false }
  }, [uid, sid])

  useEffect(() => {
    if (!uid) { setOff(null); setDelDate(null); return }
    if (mfa !== '') return
    let on = true
    void amIDeactivated(uid).then((d) => on && setOff(d))
    void myDeletionDate().then((d) => on && setDelDate(d))
    return () => { on = false }
  }, [uid, mfa])

  if (loading) return <Splash />
  if (session && needEmail) return <EmailChallenge key={emailDone} email={session.user.email as string} onDone={() => setEmailDone((n) => n + 1)} />
  if (session && mfa === null) return <Splash />
  if (session && mfa) return <MfaChallenge factorId={mfa} onDone={() => setMfa('')} />
  if (session && delDate) {
    return (
      <div className="auth">
        <GlassPanel className="auth__card" role="alert">
          <h1>Your account is scheduled for deletion</h1>
          <p className="muted">It will be permanently deleted on <strong>{new Date(delDate).toLocaleDateString()}</strong>. Until then your profile is hidden. Cancel to keep your account.</p>
          <Button variant="primary" onClick={() => void cancelAccountDeletion().then(() => { setDelDate(null); setOff(false) }).catch(() => undefined)}>Cancel deletion and keep my account</Button>
          <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>
        </GlassPanel>
      </div>
    )
  }
  if (session && off) {
    return (
      <div className="auth">
        <GlassPanel className="auth__card" role="alert">
          <h1>Your account is deactivated</h1>
          <p className="muted">Reactivate to show your profile again and use iConnecto.</p>
          <Button variant="primary" onClick={() => void reactivateAccount().then(() => setOff(false)).catch(() => undefined)}>Reactivate</Button>
          <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>
        </GlassPanel>
      </div>
    )
  }
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (profileError) {
    return (
      <div className="auth">
        <GlassPanel className="auth__card" role="alert">
          <h1>We couldn't load your profile</h1>
          <p className="muted">{profileError}</p>
          <Button variant="primary" onClick={retryProfile}>Try again</Button>
          <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>
        </GlassPanel>
      </div>
    )
  }
  if (session && profile?.icell_only) {
    return (
      <div className="auth">
        <GlassPanel className="auth__card" role="region" aria-label="Switch on iConnecto">
          <h1>Switch on iConnecto?</h1>
          <p className="muted">This account was made in iCell, so it is hidden here. Switching on iConnecto lets people find you, and gives you posts, friends and messages. You keep the same username and your iCell contacts.</p>
          {activateError ? <p role="alert" className="small" style={{ color: 'var(--danger)' }}>{activateError}</p> : null}
          <Button
            variant="primary"
            disabled={activating}
            onClick={() => {
              setActivating(true)
              setActivateError(null)
              void activateIconnecto()
                .then(() => retryProfile())
                .catch(() => setActivateError('Could not switch it on. Please try again.'))
                .finally(() => setActivating(false))
            }}
          >
            {activating ? 'Switching on…' : 'Switch on iConnecto'}
          </Button>
          <Button variant="ghost" onClick={() => void signOut()}>Not now, sign out</Button>
        </GlassPanel>
      </div>
    )
  }
  return <Outlet />
}

/** Login / signup pages bounce signed-in users to the app. */
export function PublicOnlyRoute() {
  const { session, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Splash />
  if (session) {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from && from.startsWith('/') ? from : '/'} replace />
  }
  return <Outlet />
}
