import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import { supabase, supabaseConfigError } from '../supabase'

type RunStats = {
  total: number
  completed: number
  running: number
  failed: number
}

export default function PersonalInfoPage() {
  const { user, updatePassword, signOut, isConfigured } = useAuth()
  const navigate = useNavigate()

  const [stats, setStats] = useState<RunStats>({ total: 0, completed: 0, running: 0, failed: 0 })
  const [preferenceCount, setPreferenceCount] = useState(0)
  const [isLoadingStats, setIsLoadingStats] = useState(false)

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null)

  const memberSince = useMemo(() => {
    if (!user?.created_at) return 'Unknown'
    return new Date(user.created_at).toLocaleDateString()
  }, [user?.created_at])

  useEffect(() => {
    async function loadSummary() {
      if (!user || !supabase || supabaseConfigError) return

      setIsLoadingStats(true)
      try {
        const { data: runRows, error: runError } = await supabase
          .from('agent_runs')
          .select('status')
          .eq('user_id', user.id)

        if (!runError && runRows) {
          const nextStats: RunStats = { total: runRows.length, completed: 0, running: 0, failed: 0 }
          for (const row of runRows) {
            const status = String(row.status ?? '').toLowerCase()
            if (status === 'completed' || status === 'complete') nextStats.completed += 1
            else if (status === 'running') nextStats.running += 1
            else if (status === 'failed') nextStats.failed += 1
          }
          setStats(nextStats)
        }

        const { data: prefRows, error: prefError } = await supabase
          .from('user_preferences')
          .select('preference_key')
          .eq('user_id', user.id)

        if (!prefError && prefRows) {
          setPreferenceCount(new Set(prefRows.map((row) => row.preference_key)).size)
        }
      } finally {
        setIsLoadingStats(false)
      }
    }

    loadSummary()
  }, [user])

  async function handlePasswordUpdate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPasswordError(null)
    setPasswordNotice(null)

    if (!isConfigured) {
      setPasswordError('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
      return
    }

    if (newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters long.')
      return
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.')
      return
    }

    setIsUpdatingPassword(true)
    try {
      await updatePassword(newPassword)
      await signOut()
      navigate('/login', {
        replace: true,
        state: { notice: 'Password changed successfully. Please log in again.' },
      })
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsUpdatingPassword(false)
    }
  }

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">
          Pilot Profile
        </div>
        <h1 className="display text-3xl font-bold text-[color:var(--page-text)]">Personal Info</h1>
        <p className="max-w-2xl text-sm text-[color:var(--body-muted)]">
          Manage your account profile and security settings here. For travel history and plan results, use My Trips.
        </p>
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <article className="theme-surface-strong rounded-3xl border p-5 shadow-[0_12px_32px_rgba(15,23,42,0.05)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">Email</div>
          <div className="mt-2 break-all text-sm font-medium text-[color:var(--page-text)]">{user?.email ?? 'Unknown'}</div>
        </article>
        <article className="theme-surface-strong rounded-3xl border p-5 shadow-[0_12px_32px_rgba(15,23,42,0.05)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">Member Since</div>
          <div className="mt-2 text-sm font-medium text-[color:var(--page-text)]">{memberSince}</div>
        </article>
        <article className="theme-surface-strong rounded-3xl border p-5 shadow-[0_12px_32px_rgba(15,23,42,0.05)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">Account ID</div>
          <div className="mt-2 break-all font-mono text-xs text-[color:var(--body-muted)]">{user?.id ?? 'Unknown'}</div>
        </article>
      </section>

      <section className="grid gap-3 md:grid-cols-4">
        <article className="theme-surface-strong rounded-3xl border p-5">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">Total Trips</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[color:var(--page-text)]">{isLoadingStats ? '...' : stats.total}</div>
        </article>
        <article className="theme-surface-strong rounded-3xl border p-5">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">Completed</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[color:var(--page-text)]">{isLoadingStats ? '...' : stats.completed}</div>
        </article>
        <article className="theme-surface-strong rounded-3xl border p-5">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-orange-600 dark:text-orange-400">Running</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[color:var(--page-text)]">{isLoadingStats ? '...' : stats.running}</div>
        </article>
        <article className="theme-surface-strong rounded-3xl border p-5">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">Preference Keys</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[color:var(--page-text)]">{isLoadingStats ? '...' : preferenceCount}</div>
        </article>
      </section>

      <section className="theme-surface-strong rounded-3xl border p-6 shadow-[0_14px_40px_rgba(15,23,42,0.06)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.3)]">
        <div className="mb-4 grid gap-1">
          <h2 className="display text-2xl font-bold text-[color:var(--page-text)]">Security</h2>
          <p className="text-sm text-[color:var(--body-muted)]">Change your password and secure your account.</p>
        </div>

        <form className="grid gap-4 md:max-w-xl" onSubmit={handlePasswordUpdate}>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-[color:var(--body-muted)]">New password</span>
            <input
              id="profile-new-password"
              name="newPassword"
              className="vm-field px-4 py-3"
              type="password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </label>

          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-[color:var(--body-muted)]">Confirm new password</span>
            <input
              id="profile-confirm-password"
              name="confirmPassword"
              className="vm-field px-4 py-3"
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </label>

          {passwordError ? <div className="vm-alert-error p-3 text-sm">{passwordError}</div> : null}
          {passwordNotice ? <div className="vm-alert-success p-3 text-sm">{passwordNotice}</div> : null}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="vm-primary-button px-5 py-3 text-sm font-semibold" disabled={isUpdatingPassword}>
              {isUpdatingPassword ? 'Updating password...' : 'Update password'}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-soft)] px-4 py-2.5 text-sm font-semibold text-[color:var(--page-text)] transition hover:border-blue-400/50 hover:text-blue-600 dark:hover:text-blue-400"
            >
              Sign out
            </button>

            <Link
              to="/my-trips"
              className="text-sm font-medium text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
            >
              Back to My Trips
            </Link>
          </div>
        </form>
      </section>
    </div>
  )
}
