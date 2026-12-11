import { useEffect, useRef } from 'react'

type CrossSellModalProps = {
  isOpen: boolean
  mode: 'flights' | 'stays'
  destination: string | null
  dateSummary?: string | null
  isBusy?: boolean
  isOffline?: boolean
  offlineTooltip?: string
  error?: string | null
  onAccept: () => void
  onDismiss: () => void
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'button:not([disabled])',
    '[href]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',')

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  )
}

export default function CrossSellModal({
  isOpen,
  mode,
  destination,
  dateSummary,
  isBusy = false,
  isOffline = false,
  offlineTooltip,
  error,
  onAccept,
  onDismiss,
}: CrossSellModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const acceptBtnRef = useRef<HTMLButtonElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!isOpen) return

    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusTimer = window.setTimeout(() => {
      acceptBtnRef.current?.focus()
    }, 0)

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (!isBusy) {
          event.preventDefault()
          onDismiss()
        }
        return
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = getFocusableElements(dialogRef.current)
        if (focusable.length === 0) {
          event.preventDefault()
          return
        }

        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement

        if (event.shiftKey) {
          if (active === first || !dialogRef.current.contains(active)) {
            event.preventDefault()
            last.focus()
          }
        } else if (active === last || !dialogRef.current.contains(active)) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus()
      }
    }
  }, [isBusy, isOpen, onDismiss])

  if (!isOpen) return null

  const title =
    mode === 'flights'
      ? `✈️ Flight booked! Need a place to stay${destination ? ` in ${destination}` : ''}?`
      : `🏨 Stay booked! Need flights${destination ? ` to ${destination}` : ''}?`

  const subtitle =
    mode === 'flights'
      ? 'We can spin up a matching stay search with your dates and travelers.'
      : 'Jump to flight search prefilled with your destination and dates.'

  const acceptLabel = mode === 'flights' ? 'Find stays' : 'Find flights'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isBusy) {
          onDismiss()
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cross-sell-modal-title"
        className="theme-surface-strong w-full max-w-md rounded-3xl border p-6 shadow-[0_24px_70px_rgba(15,23,42,0.3)] dark:shadow-[0_24px_70px_rgba(0,0,0,0.65)]"
      >
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
          Complete Your Trip
        </div>
        <h2 id="cross-sell-modal-title" className="display mt-2 text-xl font-bold text-[color:var(--page-text)]">
          {title}
        </h2>
        <p className="mt-2 text-sm text-[color:var(--body-muted)]">{subtitle}</p>

        {dateSummary ? (
          <div className="mt-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] px-3.5 py-2.5 font-mono text-xs text-[color:var(--page-text)]">
            {dateSummary}
          </div>
        ) : null}

        {error ? <div className="vm-alert-error mt-3 p-3 text-xs">{error}</div> : null}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            disabled={isBusy || isOffline}
            title={isOffline ? offlineTooltip : undefined}
            onClick={onDismiss}
            className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-soft)] px-4 py-2.5 text-sm font-semibold text-[color:var(--page-text)] transition hover:border-blue-400/50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            No thanks
          </button>
          <button
            ref={acceptBtnRef}
            type="button"
            disabled={isBusy || isOffline}
            title={isOffline ? offlineTooltip : undefined}
            onClick={onAccept}
            className="vm-primary-button px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isBusy ? 'Preparing...' : acceptLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
