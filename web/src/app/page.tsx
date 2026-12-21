import { Navbar } from "@/components/sections/Navbar";
import { MobileDock } from "@/components/sections/MobileDock";
import { Hero } from "@/components/sections/Hero";
import { Bento, HowItWorks, Rails } from "@/components/sections/Product";
import { Marketplace, PayWithAnything } from "@/components/sections/Pricing";
import { Developers } from "@/components/sections/Developers";
import { Earn, Receipts } from "@/components/sections/Earn";
import { Compare, FAQ, FinalCTA, Footer } from "@/components/sections/Closing";

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        <Hero />
        <Rails />
        <HowItWorks />
        <Bento />
        <PayWithAnything />
        <Marketplace />
        <Developers />
        <Earn />
        <Receipts />
        <Compare />
        <FAQ />
        <FinalCTA />
      </main>
      <Footer />
      <MobileDock />
    </>
  );
}
