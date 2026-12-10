import { lazy, Suspense, useState } from "react";
import { AgentEngineSection } from "../components/landing/AgentEngineSection";
import { GuardrailsSection } from "../components/landing/GuardrailsSection";
import { HeroSection } from "../components/landing/HeroSection";
import { ItinerarySection } from "../components/landing/ItinerarySection";
import { LandingRunwaySection } from "../components/landing/LandingRunwaySection";
import { Navbar } from "../components/landing/Navbar";

const PaperplaneStage = lazy(() =>
  import("../components/3d/PaperplaneStage").then((module) => ({
    default: module.PaperplaneStage,
  }))
);

export default function HomePage() {
  const [heroPrompt, setHeroPrompt] = useState("5 days in Kyoto under ₹1.2L");

  return (
    <main className="landing-aerospace relative min-h-screen overflow-x-clip">
      <Navbar />
      <Suspense fallback={<div className="fixed inset-0 z-0 bg-[#F7F9FC]" aria-hidden="true" />}>
        <PaperplaneStage />
      </Suspense>
      <HeroSection prompt={heroPrompt} onPromptChange={setHeroPrompt} />
      <AgentEngineSection />
      <ItinerarySection />
      <GuardrailsSection />
      <LandingRunwaySection initialPrompt={heroPrompt} />
    </main>
  );
}
