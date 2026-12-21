import { Assets, Hero, Nav } from "@/components/landing/Top";
import { Flow, Pay, Showcase, Stats, Uses } from "@/components/landing/Product";
import { Rentals } from "@/components/landing/Rentals";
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
        <Rentals />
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
