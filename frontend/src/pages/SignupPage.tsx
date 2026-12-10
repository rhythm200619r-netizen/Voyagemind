import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import { registerNoEmail } from '../lib/api'

export default function SignupPage() {
  const { signIn, isConfigured } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [cooldownUntil])

  const isCooldownActive = cooldownUntil > now
  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntil - now) / 1000))

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)

    if (!isConfigured) {
      setError('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
      return
    }

    if (isCooldownActive) {
      setError(`Too many signup attempts. Please wait ${cooldownSeconds}s and try again.`)
      return
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setIsSubmitting(true)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      await registerNoEmail(normalizedEmail, password)
      await signIn(normalizedEmail, password)
      navigate('/my-trips', { replace: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (/rate limit|too many requests|over_email_send_rate_limit/i.test(message)) {
        const cooldownMs = 60_000
        setCooldownUntil(Date.now() + cooldownMs)
        setNow(Date.now())
        setError('Too many signup attempts. Please wait 60s, then try again.')
      } else {
        setError(message)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="theme-surface-strong mx-auto w-full max-w-md rounded-3xl border p-6 sm:p-7 shadow-[0_20px_50px_rgba(15,23,42,0.08)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.38)]">
      <div className="mb-6 grid gap-2">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
          New Boarding Pass
        </div>
        <h1 className="display text-2xl font-bold text-[color:var(--page-text)]">Create account</h1>
        <p className="text-sm text-[color:var(--body-muted)]">Sign up to keep trips private to your account.</p>
      </div>

      <form className="grid gap-4" onSubmit={handleSubmit}>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-[color:var(--body-muted)]">Email</span>
          <input
            id="signup-email"
            name="email"
            className="vm-field px-4 py-3"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-[color:var(--body-muted)]">Password</span>
          <input
            id="signup-password"
            name="password"
            className="vm-field px-4 py-3"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-[color:var(--body-muted)]">Confirm password</span>
          <input
            id="signup-confirm-password"
            name="confirmPassword"
            className="vm-field px-4 py-3"
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </label>

        {error ? <div className="vm-alert-error p-3 text-sm">{error}</div> : null}

        <button type="submit" className="vm-primary-button py-3 text-sm font-semibold" disabled={isSubmitting || isCooldownActive}>
          {isSubmitting ? 'Creating account...' : isCooldownActive ? `Try again in ${cooldownSeconds}s` : 'Sign up'}
        </button>
      </form>

      <div className="mt-5 text-sm text-[color:var(--body-muted)]">
        Already have an account?{' '}
        <Link
          className="font-medium text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
          to="/login"
        >
          Log in
        </Link>
      </div>
    </div>
  )
}
