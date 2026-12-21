import { Assets, Hero, Nav } from "@/components/landing/Top";
import { Flow, Pay, Showcase, Stats, Uses } from "@/components/landing/Product";
import { Cta, Developers, Earn, Faq, Footer, Pricing } from "@/components/landing/Bottom";

export default function Home() {
  return (
    <div className="lp">
      <Nav />
      <main>
        <Hero />
        <Assets />
        <Uses />
        <Showcase />
        <Flow />
        <Stats />
        <Pay />
        <Pricing />
        <Developers />
        <Earn />
        <Faq />
        <Cta />
      </main>
      <Footer />
    </div>
  );
}
