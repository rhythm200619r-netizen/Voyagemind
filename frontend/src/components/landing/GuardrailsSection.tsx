import { RefreshCw, BadgeIndianRupee, ShieldCheck } from "lucide-react";

const GUARDRAILS = [
  {
    icon: RefreshCw,
    code: "GRD-01",
    title: "Instant Delay Rebooking",
    desc: "If an inbound flight slips past your connection window, VoyageMind holds the next seat and notifies your hotel automatically.",
    accent: "text-blue-400 bg-blue-500/15",
  },
  {
    icon: BadgeIndianRupee,
    code: "GRD-02",
    title: "Zero Hidden Markups",
    desc: "Direct GDS & airline fare transparency with exact ₹ breakdowns—taxes, seat selection, and baggage shown upfront.",
    accent: "text-orange-400 bg-orange-500/15",
  },
  {
    icon: ShieldCheck,
    code: "GRD-03",
    title: "Approval-Before-Pay Guardrails",
    desc: "Agents stage 24-hour holds and draft checkouts, but never charge your card without one explicit biometric confirmation.",
    accent: "text-emerald-400 bg-emerald-500/15",
  },
];

export function GuardrailsSection() {
  return (
    <section
      id="approach"
      className="relative z-20 min-h-screen flex flex-col justify-center py-24 px-6 max-w-6xl mx-auto"
    >
      <div className="max-w-xl mb-12">
        <span className="font-mono text-xs uppercase tracking-widest text-blue-400">
          Chapter 04 · Final Approach
        </span>
        <h2 className="mt-3 text-3xl sm:text-5xl font-bold tracking-tight text-white">
          Autonomy with aerospace guardrails.
        </h2>
        <p className="mt-4 text-slate-300 text-base sm:text-lg">
          Wings level, speed checked. Every booking stays reversible,
          transparent, and strictly under your approval.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {GUARDRAILS.map((item) => {
          const Icon = item.icon;
          return (
            <article
              key={item.code}
              className="glass-dark rounded-3xl p-6 flex flex-col justify-between hover:border-blue-400/40 transition-colors"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-2xl ${item.accent}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {item.code}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-bold text-white">
                  {item.title}
                </h3>
                <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
