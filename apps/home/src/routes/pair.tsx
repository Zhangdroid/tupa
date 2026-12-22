import { createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { Doorway } from '../doorway';
import { useMessages } from '../messages';

export const Route = createFileRoute('/pair')({ component: Pair });

/** Where the phone's own camera app lands. The code is for a Tupa app, not for this browser. */
function Pair() {
  const text = useMessages();
  useEffect(() => {
    // The code still works, so keep it out of the browser history.
    history.replaceState(history.state, '', '/pair');
  }, []);
  return (
    <div className="ta-page th-setup">
      <Doorway open={0.35} />
      <div className="ta-form">
        <header>
          <h1>{text.pairTitle}</h1>
          <p>{text.pairIntro}</p>
        </header>
      </div>
    </div>
  );
}
