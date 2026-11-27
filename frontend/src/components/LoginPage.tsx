import { useEffect, useState } from 'react'
import { Spinner } from './Loading'
import LoginBrand from './LoginBrand'
import LoginBackdrop from './LoginBackdrop'
import logo from '../assets/dmi-logo.webp'
import { IS_DEMO, getMe, login, requestPasswordReset, resetPassword } from '../api/client'

// Sign-in tabs. The account decides what someone can see; the tab makes sure each kind of
// user signs in through the right door (and lets you share links like …/#client).
type LoginRole = 'team' | 'partner' | 'client'
const LOGIN_ROLE_KEY = 'vms_login_role'
// Google Form that new staffing partners fill in to apply for empanelment
export const VENDOR_EMPANELMENT_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdkMABUrj0JeAHi2e2FOTsv4MPUwCqarXf9a5iQudsDn-ItTA/viewform'
const LOGIN_TABS: Array<{ role: LoginRole; label: string; intro: string }> = [
  { role: 'team', label: 'Team', intro: 'Sign in to manage jobs, candidates, partners and clients.' },
  { role: 'partner', label: 'Partner', intro: 'Channel partners: sign in to see your assigned requirements and submit candidates.' },
  { role: 'client', label: 'Client', intro: 'Clients: sign in to review the candidates shortlisted for your positions.' },
]
const LOGIN_ROLE_OF: Record<string, LoginRole> = { super_admin: 'team', recruiter: 'team', staff: 'team', partner: 'partner', client: 'client' }

function initialLoginRole(): LoginRole {
  const fromLink = window.location.hash.replace('#', '').toLowerCase()
  if (fromLink === 'team' || fromLink === 'partner' || fromLink === 'client') return fromLink
  try {
    const saved = localStorage.getItem(LOGIN_ROLE_KEY)
    if (saved === 'team' || saved === 'partner' || saved === 'client') return saved
  } catch {
    // storage unavailable: fall back to the Team tab
  }
  return 'team'
}

// Sign-in, forgot-password and reset-password screens. `error` is shared with the app so a
// "session expired" message from a signed-in page still shows here after logout.
export default function LoginPage({ error, setError, onSignedIn }: {
  error: string | null
  setError: (message: string | null) => void
  onSignedIn: (token: string, remember: boolean) => void
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const initialResetToken = new URLSearchParams(window.location.search).get('reset_token') || ''
  const [authView, setAuthView] = useState<'login' | 'forgot' | 'reset'>(initialResetToken ? 'reset' : 'login')
  const [resetToken, setResetToken] = useState(initialResetToken)
  const [resetEmail, setResetEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [authMessage, setAuthMessage] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [loginRole, setLoginRole] = useState<LoginRole>(initialLoginRole)
  const [loginNotice, setLoginNotice] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [loginLoading, setLoginLoading] = useState(false)
  // After a few seconds of signing in, explain the wait (a sleeping free server can take up to a minute to wake).
  const [loginSlow, setLoginSlow] = useState(false)
  useEffect(() => {
    if (!loginLoading) return
    const timer = window.setTimeout(() => setLoginSlow(true), 4000)
    return () => {
      window.clearTimeout(timer)
      setLoginSlow(false)
    }
  }, [loginLoading])

  function chooseLoginRole(role: LoginRole) {
    setLoginRole(role)
    try {
      localStorage.setItem(LOGIN_ROLE_KEY, role)
    } catch {
      // not remembered; fine
    }
  }

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoginLoading(true)
    setError(null)

    setLoginNotice(null)

    try {
      const result = await login(email.trim(), password)
      // Make sure the account belongs behind the tab that was used.
      const who = await getMe(result.access_token).catch(() => null)
      const accountRole = who && typeof who.user_type === 'string' ? LOGIN_ROLE_OF[who.user_type] : undefined
      if (accountRole && accountRole !== loginRole) {
        const label = LOGIN_TABS.find((tab) => tab.role === accountRole)?.label ?? 'other'
        chooseLoginRole(accountRole)
        setLoginNotice(`This is a ${label.toLowerCase()} account, so we switched to the ${label} tab. Select Sign in to continue.`)
        return
      }
      onSignedIn(result.access_token, rememberMe)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.')
    } finally {
      setLoginLoading(false)
    }
  }

  async function handleForgotPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAuthBusy(true)
    setError(null)
    setAuthMessage(null)
    try {
      const result = await requestPasswordReset(resetEmail.trim())
      setAuthMessage(result.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request a password reset.')
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleResetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setAuthMessage(null)
    if (newPassword.length < 12) {
      setError('Use at least 12 characters for your new password.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('The passwords do not match.')
      return
    }
    setAuthBusy(true)
    try {
      const result = await resetPassword(resetToken, newPassword)
      setAuthMessage(result.message)
      setNewPassword('')
      setConfirmPassword('')
      window.history.replaceState({}, document.title, window.location.pathname)
      setResetToken('')
      setAuthView('login')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.')
    } finally {
      setAuthBusy(false)
    }
  }

  return (
    <main className="login-page lp-page">
      <LoginBrand />

      <section className="lp-side">
        <LoginBackdrop />
        <div className="lp-card">
          {IS_DEMO && (
            <p className="demo-banner lp-demo" role="note">
              <strong>DEMO</strong> Test environment with sample data. Use the login details your team lead shared.
            </p>
          )}
          <img className="lp-logo" src={logo} alt="DM&I Technologies" width={178} height={192} />
          <h1>{authView === 'login' ? 'Welcome Back' : authView === 'forgot' ? 'Forgot your password?' : 'Set a new password'}</h1>
          <p className="lp-subtitle">
            {authView === 'login'
              ? 'Please enter your details to sign in'
              : authView === 'forgot'
                ? 'Enter your email address and we’ll send you a reset link.'
                : 'Choose a new password for your account (at least 12 characters).'}
          </p>

          {authView === 'login' && (
          <div className="login-tabs" role="tablist" aria-label="Sign in as">
            {LOGIN_TABS.map((tab) => (
              <button
                key={tab.role}
                type="button"
                role="tab"
                id={`login-tab-${tab.role}`}
                aria-selected={loginRole === tab.role}
                aria-controls="login-panel"
                className={loginRole === tab.role ? 'active' : ''}
                onClick={() => {
                  chooseLoginRole(tab.role)
                  setLoginNotice(null)
                  setError(null)
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

          {authView === 'login' && (
            <p className="lp-intro">{LOGIN_TABS.find((tab) => tab.role === loginRole)?.intro}</p>
          )}
          {authView === 'login' && loginRole === 'partner' && (
            <p className="lp-apply">
              Not a DM&amp;I partner yet?{' '}
              <a href={VENDOR_EMPANELMENT_FORM} target="_blank" rel="noopener noreferrer">Apply for vendor empanelment</a>
            </p>
          )}
          {authView === 'login' && loginNotice && (
            <p className="login-notice" role="status">{loginNotice}</p>
          )}
          {error && (
            <p className="error-message" role="alert">{error}</p>
          )}
          {authMessage && (
            <p className="success-message" role="status">{authMessage}</p>
          )}

          {authView === 'login' && (
            <form onSubmit={handleLogin} className="auth-form" id="login-panel" role="tabpanel" aria-labelledby={`login-tab-${loginRole}`}>
              <label htmlFor="email">Email address</label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                placeholder="Email address"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <label htmlFor="password">Password</label>
              <div className="lp-password">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  type="button"
                  className="lp-eye"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                    {!showPassword && <path d="M3 3l18 18" />}
                  </svg>
                </button>
              </div>
              <div className="lp-row">
                <button
                  type="button"
                  className="lp-link"
                  onClick={() => {
                    setAuthView('forgot')
                    setError(null)
                    setAuthMessage(null)
                  }}
                >
                  Forgot password?
                </button>
              </div>
              <button type="submit" className="lp-primary" disabled={loginLoading} aria-busy={loginLoading}>
                {loginLoading ? <><span className="lp-spinner" aria-hidden="true" />Signing in…</> : 'Sign in'}
              </button>
              {loginLoading && loginSlow && (
                <p className="lp-slow" role="status">Still working… the server may be waking up. This can take up to a minute, please wait.</p>
              )}
              <label className="lp-remember">
                <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
                Remember me
              </label>
              <p className="lp-account">Don’t have an account? <span>Ask your administrator to create one for you.</span></p>
            </form>
          )}
            {authView === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="auth-form">
              <label htmlFor="reset-email">Email address</label>
              <input
                id="reset-email"
                type="email"
                autoComplete="email"
                required
                value={resetEmail}
                onChange={(event) => setResetEmail(event.target.value)}
              />
              <button type="submit" className="lp-primary" disabled={authBusy}>
                {authBusy ? <><span className="lp-spinner" aria-hidden="true" />Sending…</> : 'Send reset link'}
              </button>
              <button type="button" className="lp-link lp-back" onClick={() => { setAuthView('login'); setError(null); setAuthMessage(null) }}>
                ← Back to sign in
              </button>
            </form>
        )}

        {authView === 'reset' && (
          <form onSubmit={handleResetPassword} className="auth-form">
            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <label htmlFor="confirm-password">Confirm new password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
            <button type="submit" className="lp-primary" disabled={authBusy}>
              {authBusy ? <><Spinner />Resetting…</> : 'Reset password'}
            </button>
            <button type="button" className="lp-link lp-back" onClick={() => { setAuthView('login'); setError(null); setAuthMessage(null) }}>
              ← Back to sign in
            </button>
          </form>
        )}
        </div>
      </section>
    </main>
  )
}
