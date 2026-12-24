import type { Metadata } from "next";
import { CargoShip } from "@/components/home/cargo-ship";
import { CommandDoors } from "@/components/home/command-doors";
import { Hero } from "@/components/home/hero";
import { InstallStory } from "@/components/home/install-story";
import { Limits } from "@/components/home/limits";
import limits from "@/components/home/limits.module.css";
import { Section } from "@/components/home/section";
import { JsonLd } from "@/components/json-ld";
import { HOME_DESCRIPTION, HOME_SHARE_IMAGE, HOME_TITLE } from "@/lib/home";
import { pageMetadata } from "@/lib/metadata";
import { homeJsonLd } from "@/lib/structured-data";

export const metadata: Metadata = pageMetadata({
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  path: "/",
  image: HOME_SHARE_IMAGE,
  type: "website",
});

export default function HomePage() {
  return (
    <>
      <JsonLd data={homeJsonLd()} />
      <Hero />
      <Section
        id="install"
        surface="sea"
        title="One command, four lifts"
        intro="The command opens a setup page on your own machine. You answer a few questions there, and it does the lifting."
      >
        <InstallStory />
      </Section>
      <Section
        surface="quay"
        title="Six more, for the days after"
        intro={
          <>
            Your settings stay in <code>~/.stackberth</code>. Run{" "}
            <code>npx stackberth</code> again to change them.
          </>
        }
      >
        <CommandDoors />
      </Section>
      <Section
        id="features"
        surface="sky"
        title="What comes aboard"
        intro="All of this is in version 0.1. The docs list the limits of each part."
      >
        <CargoShip />
      </Section>
      <div className={limits.hazard} />
      <Section
        surface="sea"
        title="Before you cast off"
        intro="Stackberth is new. Know these limits before you depend on it."
      >
        <Limits />
      </Section>
    </>
  );
}
