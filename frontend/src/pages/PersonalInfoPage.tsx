import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import { getUserPreferences, updateHomeCity, updatePassportCountry } from '../lib/api'
import { detectCurrentCityLabel } from '../lib/nearestCity'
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

  const [homeCityInput, setHomeCityInput] = useState('')
  const [savedHomeCity, setSavedHomeCity] = useState<string | null>(null)
  const [isLoadingHomeCity, setIsLoadingHomeCity] = useState(false)
  const [isSavingHomeCity, setIsSavingHomeCity] = useState(false)
  const [isLocatingHomeCity, setIsLocatingHomeCity] = useState(false)
  const [homeCityError, setHomeCityError] = useState<string | null>(null)
  const [homeCityNotice, setHomeCityNotice] = useState<string | null>(null)

  const [passportInput, setPassportInput] = useState('')
  const [savedPassport, setSavedPassport] = useState<string | null>(null)
  const [isSavingPassport, setIsSavingPassport] = useState(false)
  const [passportError, setPassportError] = useState<string | null>(null)
  const [passportNotice, setPassportNotice] = useState<string | null>(null)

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
          const dnaKeys = prefRows
            .map((row) => row.preference_key)
            .filter((key): key is string => Boolean(key) && key !== 'home_city' && key !== 'passport_country')
          setPreferenceCount(new Set(dnaKeys).size)
        }
      } finally {
        setIsLoadingStats(false)
      }
    }

    loadSummary()
  }, [user])

  useEffect(() => {
    let active = true
    async function loadHomeCity() {
      if (!user) return
      setIsLoadingHomeCity(true)
      try {
        const res = await getUserPreferences()
        if (!active) return
        setSavedHomeCity(res.home_city ?? null)
        setHomeCityInput(res.home_city ?? '')
        setSavedPassport(res.passport_country ?? null)
        setPassportInput(res.passport_country ?? '')
      } catch {
        // Keep form usable even if backend is offline
      } finally {
        if (active) setIsLoadingHomeCity(false)
      }
    }
    void loadHomeCity()
    return () => {
      active = false
    }
  }, [user])

  async function handleSaveHomeCity(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setHomeCityError(null)
    setHomeCityNotice(null)
    const trimmed = homeCityInput.trim()
    setIsSavingHomeCity(true)
    try {
      const updated = await updateHomeCity(trimmed || null)
      setSavedHomeCity(updated.home_city)
      setHomeCityInput(updated.home_city ?? '')
      setHomeCityNotice(updated.home_city ? 'Home city saved.' : 'Home city cleared.')
    } catch (err) {
      setHomeCityError(err instanceof Error ? err.message : 'Unable to update home city.')
    } finally {
      setIsSavingHomeCity(false)
    }
  }

  async function handleClearHomeCity() {
    setHomeCityError(null)
    setHomeCityNotice(null)
    setIsSavingHomeCity(true)
    try {
      await updateHomeCity(null)
      setSavedHomeCity(null)
      setHomeCityInput('')
      setHomeCityNotice('Home city cleared.')
    } catch (err) {
      setHomeCityError(err instanceof Error ? err.message : 'Unable to clear home city.')
    } finally {
      setIsSavingHomeCity(false)
    }
  }

  async function handleUseCurrentLocationForHome() {
    setIsLocatingHomeCity(true)
    setHomeCityError(null)
    setHomeCityNotice(null)
    try {
      const label = await detectCurrentCityLabel()
      setHomeCityInput(label)
    } catch (err) {
      setHomeCityError(
        err instanceof Error ? err.message : 'Unable to detect your location. Please type your city manually.',
      )
    } finally {
      setIsLocatingHomeCity(false)
    }
  }

  async function handleSavePassport(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPassportError(null)
    setPassportNotice(null)
    const trimmed = passportInput.trim()
    setIsSavingPassport(true)
    try {
      const updated = await updatePassportCountry(trimmed || null)
      setSavedPassport(updated.passport_country)
      setPassportInput(updated.passport_country ?? '')
      setPassportNotice(updated.passport_country ? 'Passport country saved.' : 'Passport country cleared.')
    } catch (err) {
      setPassportError(err instanceof Error ? err.message : 'Unable to update passport country.')
    } finally {
      setIsSavingPassport(false)
    }
  }

  async function handleClearPassport() {
    setPassportError(null)
    setPassportNotice(null)
    setIsSavingPassport(true)
    try {
      await updatePassportCountry(null)
      setSavedPassport(null)
      setPassportInput('')
      setPassportNotice('Passport country cleared.')
    } catch (err) {
      setPassportError(err instanceof Error ? err.message : 'Unable to clear passport country.')
    } finally {
      setIsSavingPassport(false)
    }
  }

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
          <h2 className="display text-2xl font-bold text-[color:var(--page-text)]">Travel Defaults</h2>
          <p className="text-sm text-[color:var(--body-muted)]">
            Set an optional default departure city or airport. Used only to prefill trip searches when you omit an origin.
          </p>
        </div>

        <form className="grid gap-4 md:max-w-xl" onSubmit={handleSaveHomeCity}>
          <div className="grid gap-1.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="personal-home-city" className="font-medium text-[color:var(--body-muted)]">
                Home city / airport
              </label>
              <button
                type="button"
                onClick={() => void handleUseCurrentLocationForHome()}
                disabled={isLocatingHomeCity || isSavingHomeCity}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50"
              >
                {isLocatingHomeCity ? 'Locating…' : 'Use my current location'}
              </button>
            </div>
            <input
              id="personal-home-city"
              type="text"
              className="vm-field px-3.5 py-2.5 text-sm"
              value={homeCityInput}
              onChange={(e) => {
                setHomeCityError(null)
                setHomeCityNotice(null)
                setHomeCityInput(e.target.value)
              }}
              placeholder={isLoadingHomeCity ? 'Loading…' : 'e.g. Delhi (DEL) or Mumbai'}
              maxLength={80}
              disabled={isLoadingHomeCity}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isSavingHomeCity || isLoadingHomeCity}
              className="vm-primary-button rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {isSavingHomeCity ? 'Saving…' : 'Save home city'}
            </button>
            {savedHomeCity ? (
              <button
                type="button"
                onClick={() => void handleClearHomeCity()}
                disabled={isSavingHomeCity}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-[color:var(--page-text)] transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Clear
              </button>
            ) : null}
          </div>

          {homeCityError ? (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
              {homeCityError}
            </p>
          ) : null}
          {homeCityNotice ? (
            <p className="text-sm text-emerald-600 dark:text-emerald-400">{homeCityNotice}</p>
          ) : null}
        </form>

        <form className="mt-6 grid gap-4 border-t border-[var(--surface-border)] pt-6 md:max-w-xl" onSubmit={handleSavePassport}>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-[color:var(--body-muted)]">Passport country</span>
            <input
              id="personal-passport-country"
              type="text"
              className="vm-field px-3.5 py-2.5 text-sm"
              value={passportInput}
              onChange={(e) => {
                setPassportError(null)
                setPassportNotice(null)
                setPassportInput(e.target.value)
              }}
              placeholder={isLoadingHomeCity ? 'Loading…' : 'e.g. India, United States, Canada'}
              maxLength={80}
              disabled={isLoadingHomeCity}
            />
            <span className="text-xs text-[color:var(--body-muted)]">
              Optional. Used only to tailor destination visa &amp; entry notes; excluded from Travel DNA.
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isSavingPassport || isLoadingHomeCity}
              className="vm-primary-button rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {isSavingPassport ? 'Saving…' : 'Save passport country'}
            </button>
            {savedPassport ? (
              <button
                type="button"
                onClick={() => void handleClearPassport()}
                disabled={isSavingPassport}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-[color:var(--page-text)] transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Clear
              </button>
            ) : null}
          </div>

          {passportError ? (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
              {passportError}
            </p>
          ) : null}
          {passportNotice ? (
            <p className="text-sm text-emerald-600 dark:text-emerald-400">{passportNotice}</p>
          ) : null}
        </form>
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
