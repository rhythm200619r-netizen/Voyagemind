import { useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import { createRun } from '../lib/api'

export default function OffersPage() {
  const navigate = useNavigate()
  const { user } = useAuth()

  const offers = [
    {
      title: 'Tokyo flash fare',
      route: 'Roundtrip from major hubs',
      price: '$649',
      duration: '3 nights',
      tags: ['Food', 'Museums', 'City break'],
      prompt: 'Plan a 3-day trip to Tokyo focused on food and museums under $1200',
    },
    {
      title: 'Lisbon slow weekend',
      route: 'Sunset views and coastal cafes',
      price: '$489',
      duration: '4 nights',
      tags: ['Warm weather', 'Walkable', 'Value'],
      prompt: 'Plan a 4-day trip to Lisbon focused on cafes and viewpoints under $1500',
    },
    {
      title: 'Seoul city sprint',
      route: 'Late-night food and shopping',
      price: '$579',
      duration: '3 nights',
      tags: ['Nightlife', 'Food', 'Shopping'],
      prompt: 'Plan a 3-day trip to Seoul for food and shopping under $1000',
    },
  ]

  async function startFromOffer(prompt: string) {
    if (!user) {
      navigate('/login')
      return
    }

    const data = await createRun(prompt, null, null, 'full')
    navigate(`/trips/${data.run_id}`)
  }

  return (
    <div className="grid gap-8">
      <section className="grid gap-3">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">
          Offers
        </div>
        <h1 className="display text-3xl font-bold text-[color:var(--page-text)]">Curated deals you can launch instantly</h1>
        <p className="max-w-2xl text-sm text-[color:var(--body-muted)]">
          This page should feel like a live shortlist: clean prices, trip length, and a one-click path into planning.
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {offers.map((offer) => (
          <article
            key={offer.title}
            className="theme-surface-strong flex flex-col justify-between gap-4 rounded-3xl border p-5 shadow-[0_18px_45px_rgba(15,23,42,0.06)] transition-colors hover:border-blue-400/50 dark:shadow-[0_18px_45px_rgba(0,0,0,0.3)]"
          >
            <div className="grid gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="display text-lg font-bold text-[color:var(--page-text)]">{offer.title}</div>
                  <div className="mt-1 text-xs text-[color:var(--body-muted)]">{offer.route}</div>
                </div>
                <div className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 font-mono text-xs font-semibold text-orange-700 dark:border-orange-400/25 dark:bg-orange-500/15 dark:text-orange-300">
                  {offer.price}
                </div>
              </div>

              <div className="font-mono text-xs text-[color:var(--page-text)]">Trip length: {offer.duration}</div>

              <div className="flex flex-wrap gap-2">
                {offer.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-[var(--surface-border)] bg-[var(--surface-soft)] px-3 py-1 text-xs text-[color:var(--body-muted)]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void startFromOffer(offer.prompt)}
              className="vm-primary-button w-full px-4 py-3 text-sm font-semibold"
            >
              Start from this offer
            </button>
          </article>
        ))}
      </section>

      <section className="theme-surface grid gap-4 rounded-3xl border p-6 shadow-[0_12px_32px_rgba(15,23,42,0.05)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.25)]">
        <h2 className="display text-xl font-bold text-[color:var(--page-text)]">What to add here next</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {[
            'Price tiles with expiry / urgency badges',
            'Filters for budget, duration, and departure city',
            'A compare mode that can open a planning run from any card',
          ].map((item) => (
            <div
              key={item}
              className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4 text-sm text-[color:var(--body-muted)]"
            >
              {item}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
