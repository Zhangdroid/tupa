import { useCopy, useLang } from '../content';
import askEn from '../docs/shots/assistant.en.light.webp';
import askZh from '../docs/shots/assistant.zh.light.webp';
import tripEn from '../docs/shots/trip-plan.en.light.webp';
import tripZh from '../docs/shots/trip-plan.zh.light.webp';
import server from '../models/nas.webp';
import { Headline } from './Headline';
import { Words } from './Lines';

const TRIP = { en: tripEn, zh: tripZh };
const ASK = { en: askEn, zh: askZh };

const Phone = ({ src, alt }: { src: string; alt: string }) => (
  <span className="phone">
    <img src={src} alt={alt} width="390" height="780" loading="lazy" />
  </span>
);

/** What Tupa is: a real app and a real talk, and the server of the person between them. */
export const What = () => {
  const { what } = useCopy();
  const lang = useLang();
  const pictures = [
    <Phone key="app" src={TRIP[lang]} alt={what.pictures[0]!} />,
    <img key="server" className="box" src={server} alt="" loading="lazy" />,
    <Phone key="ai" src={ASK[lang]} alt={what.pictures[1]!} />,
  ];
  return (
    <section className="wide" id="what">
      <Headline of={what.title} />
      <p className="t-lead">
        <Words of={what.lead} />
      </p>
      <ul className="whole">
        {what.parts.map(({ name, text }, i) => (
          <li key={name}>
            {pictures[i]}
            <h3 className="t-heading">{name}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
};
