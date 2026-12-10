import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { AerospaceNavbar } from '../components/AerospaceNavbar'
import FloatingAssistant from '../components/FloatingAssistant'
import { PageTransition } from '../components/PageTransition'
import { useTheme } from '../hooks/useTheme'
import { supabaseConfigError } from '../supabase'

export default function Shell({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme()

  return (
    <div className="relative isolate flex min-h-screen flex-col overflow-x-clip bg-[var(--page-bg)] text-[color:var(--page-text)] transition-colors duration-300">
      {/* Dual-theme Airy Aerospace atmospheric backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
        {theme === 'dark' ? (
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 82% 8%, rgba(37, 99, 235, 0.16), transparent 48%), radial-gradient(circle at 14% 24%, rgba(59, 130, 246, 0.08), transparent 42%), #0B1221',
            }}
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 82% 8%, rgba(37, 99, 235, 0.1), transparent 48%), radial-gradient(circle at 12% 20%, rgba(249, 115, 22, 0.05), transparent 40%), #F7F9FC',
            }}
          />
        )}
      </div>

      <div className="relative z-10 flex min-h-screen flex-col">
        <AerospaceNavbar theme={theme} onToggleTheme={toggleTheme} showMoreMenu />

        {supabaseConfigError ? (
          <div className="mt-20 border-b border-[var(--coral-border)] bg-[var(--coral-soft)]">
            <div className="mx-auto max-w-6xl px-6 py-3 text-sm text-[color:var(--page-text)]">{supabaseConfigError}</div>
          </div>
        ) : null}

        <main className={`mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 pb-12 ${supabaseConfigError ? 'pt-8' : 'pt-24'}`}>
          <PageTransition>{children}</PageTransition>
        </main>

        <footer className="border-t border-[var(--surface-border)] bg-[var(--surface)] backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 pr-24 text-xs text-[color:var(--body-muted)]">
            <span className="font-mono tracking-wide">VOYAGEMIND · AUTONOMOUS TRAVEL ENGINE</span>
            <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5 font-medium">
              <Link to="/flights" className="transition-colors hover:text-blue-600 dark:hover:text-blue-400">
                Flights
              </Link>
              <Link to="/stays" className="transition-colors hover:text-blue-600 dark:hover:text-blue-400">
                Stays
              </Link>
              <Link to="/offers" className="transition-colors hover:text-blue-600 dark:hover:text-blue-400">
                Offers
              </Link>
              <Link to="/support" className="transition-colors hover:text-blue-600 dark:hover:text-blue-400">
                Support
              </Link>
              <Link to="/about" className="transition-colors hover:text-blue-600 dark:hover:text-blue-400">
                About
              </Link>
            </nav>
          </div>
        </footer>

        <FloatingAssistant />
      </div>
    </div>
  )
}
