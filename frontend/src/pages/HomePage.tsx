import { useState } from "react";
import { PaperplaneStage } from "../components/3d/PaperplaneStage";
import { AgentEngineSection } from "../components/landing/AgentEngineSection";
import { GuardrailsSection } from "../components/landing/GuardrailsSection";
import { HeroSection } from "../components/landing/HeroSection";
import { ItinerarySection } from "../components/landing/ItinerarySection";
import { LandingRunwaySection } from "../components/landing/LandingRunwaySection";
import { Navbar } from "../components/landing/Navbar";

export default function HomePage() {
  const [heroPrompt, setHeroPrompt] = useState("5 days in Kyoto under ₹1.2L");

  return (
    <main className="landing-aerospace relative min-h-screen overflow-x-clip">
      <Navbar />
      <PaperplaneStage />
      <HeroSection prompt={heroPrompt} onPromptChange={setHeroPrompt} />
      <AgentEngineSection />
      <ItinerarySection />
      <GuardrailsSection />
      <LandingRunwaySection initialPrompt={heroPrompt} />
    </main>
  );
}
