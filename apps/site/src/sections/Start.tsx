import { useRef } from 'react';
import { pageHref } from '../address';
import { useCopy } from '../content';
import still from '../models/letter.webp';
import { Headline } from './Headline';
import { Letter } from './Letter';
import { Words } from './Lines';
import { useModel } from './useModel';

const LETTER = 5;

/** The way in. The page Install tells the rest. */
export const Start = () => {
  const { start } = useCopy();
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useModel(canvas, still, { name: '__letter', first: LETTER, facing: -0.3 });
  return (
    <section className="wide" id="start">
      <div className="start">
        <div>
          <Headline of={start.title} />
          <p className="t-lead">
            <Words of={start.lead} />
          </p>
          <Letter>{start.prompt}</Letter>
          <p className="self">
            <a href={pageHref('install')}>{start.more}</a>
          </p>
        </div>
        <canvas ref={canvas} role="img" aria-label={start.picture} {...model.lean} />
      </div>
    </section>
  );
};
