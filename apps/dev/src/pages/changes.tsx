import type { Change } from '../api';
import { changes } from '../built';
import { useCopy, useLang } from '../content';
import { useLater } from '../later';
import { Page, SOURCE, Waiting } from './kit';

export const ChangeList = ({ of }: { of: Change[] }) => {
  const { changes: words } = useCopy();
  return (
    <ul className="board changes">
      {of.map(({ kind, part, text, pull }) => {
        const told = (
          <>
            <small>{words.kinds[kind]}</small>
            <b>{text[0]!.toUpperCase() + text.slice(1)}</b>
            <small>{part}</small>
          </>
        );
        return (
          <li key={`${part} ${text}`}>
            {pull ? <a href={`${SOURCE}/pull/${pull}`}>{told}</a> : <div>{told}</div>}
          </li>
        );
      })}
    </ul>
  );
};

export const Changes = () => {
  const lang = useLang();
  const { changes: words, foot } = useCopy();
  const all = useLater(changes);
  const day = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-Hans' : 'en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  return (
    <Page title={words.title} lead={words.lead} tab={foot.changes}>
      {!all && <Waiting of={all} />}
      {Object.entries(Object.groupBy(all ?? [], (change) => change.day)).map(([date, list]) => (
        <section key={date} className="part">
          <h2 className="t-heading">{day.format(Date.parse(date))}</h2>
          <ChangeList of={list!} />
        </section>
      ))}
    </Page>
  );
};
