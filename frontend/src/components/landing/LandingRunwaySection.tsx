import { useNavigate } from "react-router-dom";
import { PlaneLanding, ArrowRight } from "lucide-react";

interface LandingRunwaySectionProps {
  initialPrompt?: string;
}

export function LandingRunwaySection({ initialPrompt }: LandingRunwaySectionProps) {
  const navigate = useNavigate();

  const handlePlanClick = () => {
    const trimmed = initialPrompt?.trim();
    navigate("/plan", {
      state: trimmed ? { initialPrompt: trimmed } : undefined,
    });
  };

  return (
    <section
      id="touchdown"
      className="relative z-20 min-h-screen flex flex-col justify-end pb-16 pt-72 px-6 max-w-4xl mx-auto"
    >
      {/* Centered high-contrast CTA card positioned cleanly below LandingPad */}
      <div className="glass-dark rounded-[2rem] p-7 sm:p-10 text-center border border-blue-500/30 shadow-2xl">
        <div
          aria-hidden="true"
          className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border-2 border-blue-500/70 bg-blue-600/20 text-blue-400"
        >
          <PlaneLanding className="h-6 w-6" />
        </div>

        <span className="font-mono text-xs uppercase tracking-widest text-orange-400">
          Chapter 05 · Touchdown Complete
        </span>

        <h2 className="mt-3 text-3xl sm:text-5xl font-bold tracking-tight text-white">
          Ready for takeoff?
        </h2>

        <p className="mt-4 text-slate-300 max-w-lg mx-auto text-sm sm:text-base leading-relaxed">
          Your route is cleared and your holds are staged. Step onto the deck
          to customize dates, travelers, and fare classes.
        </p>

        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
          <button
            type="button"
            onClick={handlePlanClick}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-blue-600 px-8 py-4 text-sm sm:text-base font-semibold text-white shadow-lg shadow-blue-600/35 hover:bg-blue-500 active:scale-[0.99] transition-all cursor-pointer"
          >
            <span>Plan My Trip</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          <span className="font-mono text-xs text-slate-400">
            ₹0 planning fee · 24h hold protection
          </span>
        </div>
      </div>

      {/* Footer kept centered so bottom-right stays completely clear for Spline watermark */}
      <footer className="mt-10 text-center font-mono text-[11px] text-slate-500">
        VOYAGEMIND · AUTONOMOUS TRAVEL ENGINE
      </footer>
    </section>
  );
}
