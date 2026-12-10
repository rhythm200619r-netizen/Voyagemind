import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'

type RedirectState = {
  from?: {
    pathname?: string
  }
  notice?: string
}

export default function LoginPage() {
  const { signIn, isConfigured } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const redirectPath = useMemo(() => {
    const state = location.state as RedirectState | null
    return state?.from?.pathname || '/my-trips'
  }, [location.state])

  const notice = useMemo(() => {
    const state = location.state as RedirectState | null
    return state?.notice ?? null
  }, [location.state])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)

    if (!isConfigured) {
      setError('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
      return
    }

    setIsSubmitting(true)
    try {
      await signIn(email.trim(), password)
      navigate(redirectPath, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="theme-surface-strong mx-auto w-full max-w-md rounded-3xl border p-6 sm:p-7 shadow-[0_20px_50px_rgba(15,23,42,0.08)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.38)]">
      <div className="mb-6 grid gap-2">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
          Crew Access
        </div>
        <h1 className="display text-2xl font-bold text-[color:var(--page-text)]">Log in</h1>
        <p className="text-sm text-[color:var(--body-muted)]">Access your saved trips and run history.</p>
      </div>

      <form className="grid gap-4" onSubmit={handleSubmit}>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-[color:var(--body-muted)]">Email</span>
          <input
            id="login-email"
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
            id="login-password"
            name="password"
            className="vm-field px-4 py-3"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        <div className="-mt-1 text-right text-sm">
          <Link
            className="font-medium text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
            to="/forgot-password"
          >
            Forgot password?
          </Link>
        </div>

        {error ? <div className="vm-alert-error p-3 text-sm">{error}</div> : null}

        <button type="submit" className="vm-primary-button py-3 text-sm font-semibold" disabled={isSubmitting}>
          {isSubmitting ? 'Logging in...' : 'Log in'}
        </button>
      </form>

      {notice ? <div className="vm-alert-success mt-4 p-3 text-sm">{notice}</div> : null}

      <div className="mt-5 text-sm text-[color:var(--body-muted)]">
        New here?{' '}
        <Link
          className="font-medium text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
          to="/signup"
        >
          Create an account
        </Link>
      </div>
    </div>
  )
}
