import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Cpu, Building2, CalendarCheck2 } from "lucide-react";

gsap.registerPlugin(ScrollTrigger);

const AGENT_PIPELINE = [
  {
    icon: Cpu,
    agent: "AGT-FARES",
    title: "Scanning 400+ fare rules",
    detail: "Cross-checking multi-leg baggage allowances, layover buffers, and refundable classes in real time.",
    metric: "142ms · 418 rules",
    accent: "text-blue-600 bg-blue-50",
  },
  {
    icon: Building2,
    agent: "AGT-STAYS",
    title: "Matching boutique stays",
    detail: "Filtering verified high-speed Wi-Fi, quiet neighborhood scores, and walkability to transit hubs.",
    metric: "98.4% match",
    accent: "text-orange-600 bg-orange-50",
  },
  {
    icon: CalendarCheck2,
    agent: "AGT-VISA",
    title: "Verifying visa timelines",
    detail: "Aligning e-visa processing windows, passport validity buffers, and local holiday closures.",
    metric: "Zero conflicts",
    accent: "text-emerald-600 bg-emerald-50",
  },
];

export function AgentEngineSection() {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.from(".agent-stack-card", {
        x: 36,
        opacity: 0,
        duration: 0.7,
        stagger: 0.12,
        ease: "power3.out",
        scrollTrigger: {
          trigger: sectionRef.current,
          start: "top 72%",
          once: true,
        },
      });
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section
      id="cruise"
      ref={sectionRef}
      className="relative z-20 min-h-screen flex items-center py-24 px-6 max-w-6xl mx-auto"
    >
      <div className="w-full lg:ml-auto lg:max-w-xl">
        <span className="font-mono text-xs uppercase tracking-widest text-blue-600">
          Chapter 02 · Climb &amp; Cruise
        </span>
        <h2 className="mt-3 text-3xl sm:text-5xl font-bold tracking-tight text-slate-900">
          Multi-agent routing at cruising altitude.
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
          While you watch the route take shape, three specialized agents
          negotiate fares, stays, and border rules in parallel.
        </p>

        {/* Live Agent Stack */}
        <div className="mt-8 space-y-4">
          {AGENT_PIPELINE.map((item, index) => {
            const Icon = item.icon;
            return (
              <article
                key={item.agent}
                className="agent-stack-card glass-light rounded-2xl p-5 flex items-start gap-4"
              >
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${item.accent}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-500">
                      0{index + 1} · {item.agent}
                    </span>
                    <span className="rounded-full bg-slate-900/5 px-2.5 py-0.5 font-mono text-[11px] font-medium text-blue-700">
                      {item.metric}
                    </span>
                  </div>
                  <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-900">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
