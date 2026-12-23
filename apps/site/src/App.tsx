import { calm, Stage } from '@tupa/controls';
import { useLayoutEffect, useState } from 'react';
import { type Lang, LangContext } from './content';
import { spoken, useSpoken } from './language';
import { Apps } from './sections/Apps';
import { Footer } from './sections/Footer';
import { HeroSection } from './sections/HeroSection';
import { Hosts } from './sections/Hosts';
import { Nav } from './sections/Nav';
import { Start } from './sections/Start';
import { What } from './sections/What';

const PARTS = ['top', 'what', 'home', 'agents', 'apps', 'start'] as const;
export type Part = (typeof PARTS)[number];

/** Goes to a part of this page, and starts at the one in the address. */
const useParts = () => {
  const [, setThere] = useState(false);
  // Someone who comes to a part of this page, or back to where they were, is there from the first
  // frame. The first screen would otherwise turn everything dark for a moment.
  useLayoutEffect(() => {
    const { documentElement: html } = document;
    const { below } = html.dataset;
    if (below === undefined) return;
    if (below) scrollTo({ top: Number(below), behavior: 'instant' });
    else {
      const wanted = PARTS.find((id) => location.hash === `#${id}`);
      document.getElementById(wanted ?? '')?.scrollIntoView({ behavior: 'instant' });
    }
    // The first picture is far above, so there is nothing to wait for.
    html.setAttribute('data-drawn', '');
    delete html.dataset['below'];
    // A change here makes React run the effects of all parts before it paints. Otherwise the dark first
    // screen could show for a moment, until its effect knows the place.
    setThere(true);
  }, []);
  return (next: Part) =>
    document.getElementById(next)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
};

/** The home page. `first` is the language of the first picture. */
export const App = ({ first = spoken }: { first?: () => Lang }) => {
  const lang = useSpoken(first);
  const open = useParts();
  return (
    <LangContext value={lang}>
      <Stage dock={<Nav onHome={() => open('top')} />}>
        <HeroSection />
        <What />
        <Hosts />
        <Apps />
        <Start />
        <Footer onOpen={open} />
      </Stage>
    </LangContext>
  );
};
