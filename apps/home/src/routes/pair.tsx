import { createFileRoute } from '@tanstack/react-router';
import { Arches, Brand, WelcomePage } from '@tupa/account/react';
import { useEffect } from 'react';
import { Footer } from '../frame';
import { useMessages } from '../messages';
import { Picture } from '../picture';

export const Route = createFileRoute('/pair')({ component: Pair });

/** Where the phone's own camera app lands. The code is for a Tupa app, not for this browser. */
function Pair() {
  const text = useMessages();
  useEffect(() => {
    // The code still works, so keep it out of the browser history.
    history.replaceState(history.state, '', '/pair');
  }, []);
  return (
    <WelcomePage
      header={<Brand />}
      footer={<Footer />}
      artwork={
        <>
          <Arches />
          <Picture scene="arch" />
        </>
      }
    >
      <header>
        <h1>{text.pairTitle}</h1>
        <p>{text.pairIntro}</p>
      </header>
    </WelcomePage>
  );
}
