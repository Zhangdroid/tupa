import type { Change } from '../api';
import { useCopy, useLang } from '../content';
import { Page, SOURCE } from './kit';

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

export const Changes = ({ all }: { all: Change[] }) => {
  const lang = useLang();
  const { changes: words, foot } = useCopy();
  const day = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-Hans' : 'en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  return (
    <Page title={words.title} lead={words.lead} tab={foot.changes}>
      {Object.entries(Object.groupBy(all, (change) => change.day)).map(([date, list]) => (
        <section key={date} className="part">
          <h2 className="t-heading">{day.format(Date.parse(date))}</h2>
          <ChangeList of={list!} />
        </section>
      ))}
    </Page>
  );
};
