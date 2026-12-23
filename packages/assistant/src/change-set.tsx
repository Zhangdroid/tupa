import { preferences, regional } from '@tupa/account/preferences';
import { AsyncButton, Button, Card } from '@tupa/controls';
import type { ChangeSet } from '@tupa/schemas/change-sets';
import { CloudError } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import { useAssistantContext } from './context';

const few = 5;

/** The server writes 2027-02-13 and 15:30. People read them in their own way. */
const readable = (detail: string, language: string) => {
  const locale = regional(language, preferences.values);
  const days = detail.replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (_, year, month, day) =>
    new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString(locale, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }),
  );
  return days.replace(/\b([01]\d|2[0-3]):([0-5]\d)\b/g, (_, hour, minute) =>
    new Date(2027, 0, 15, Number(hour), Number(minute)).toLocaleTimeString(locale, {
      timeStyle: 'short',
    }),
  );
};

/** What the assistant suggests, line by line. Only the button here saves it. */
export const ChangeSetCard = ({ id, newest }: { id: string; newest: string | undefined }) => {
  const { client, text, language, app, onSaved } = useAssistantContext();
  const [set, setSet] = useState<ChangeSet>();
  const [problem, setProblem] = useState('');
  const [all, setAll] = useState(false);
  useEffect(() => {
    let current = true;
    client.changeSet(id).then(
      (found) =>
        current &&
        setSet((old) => (old && !found.items.length ? { ...found, items: old.items } : found)),
      (error: unknown) =>
        current &&
        setProblem(error instanceof CloudError && error.status === 404 ? text.gone : text.offline),
    );
    return () => {
      current = false;
    };
    // A newer suggestion may have taken the place of this one.
  }, [client, id, newest, text]);

  const decide = async (action: 'apply' | 'dismiss' | 'undo') => {
    setProblem('');
    try {
      const next = await {
        apply: () => client.applyChangeSet(id),
        dismiss: () => client.dismissChangeSet(id),
        undo: () => client.undoChangeSet(id),
      }[action]();
      if (action !== 'dismiss') onSaved(next);
      // The list stays readable after it was refused, when the server has already forgotten it.
      const update = () => setSet({ ...next, items: next.items.length ? next.items : set!.items });
      if (action === 'dismiss') update();
      else setTimeout(update, 900); // The button confirms first.
    } catch (error) {
      const refused = error instanceof CloudError && error.status < 500;
      setProblem(
        !refused && !(error instanceof CloudError)
          ? text.offline
          : refused && error.message === 'changed_since'
            ? action === 'undo'
              ? text.changedUndo
              : text.changedSince
            : text.changeFailed,
      );
      // Another window may have decided already.
      if (refused) client.changeSet(id).then(setSet, () => {});
      throw error;
    }
  };

  if (!set) return <p className="ts-quiet">{problem || text.loading}</p>;
  const { items, status, title } = set;
  // The server calls a generated app `app.herbs`. Its address is /herbs/.
  const path = set.app.replace(/^app\./, '');
  const shown = all || items.length <= few + 1 ? items : items.slice(0, few);
  // One word in front of every line only matters when the lines do different things.
  const mixed = items.some(({ action }) => action !== 'create');
  return (
    <Card as="section" className="ts-changes" aria-label={title}>
      <h3 className="t-heading">{title}</h3>
      <ul data-off={status === 'proposed' || status === 'applied' ? undefined : ''}>
        {shown.map((item, index) => (
          <li key={index}>
            {mixed && <small>{text.action[item.action]}</small>}
            <span>
              {item.title}
              {item.detail && <small>{readable(item.detail, language)}</small>}
              {item.type === 'tupa.participant' && !item.detail && <small>{text.person}</small>}
            </span>
          </li>
        ))}
      </ul>
      {shown.length < items.length && (
        <Button variant="ghost" onClick={() => setAll(true)}>
          {text.more(items.length - shown.length)}
        </Button>
      )}
      <p className="ts-quiet" role="status">
        {problem || (status === 'proposed' ? text.waiting : text.status[status])}
      </p>
      {status === 'proposed' && (
        <div>
          <Button onClick={() => void decide('dismiss').catch(() => {})}>{text.dismiss}</Button>
          <AsyncButton
            key="accept"
            variant="primary"
            action={() => decide('apply')}
            busy={text.accepting}
            done={text.accepted}
          >
            {text.accept}
          </AsyncButton>
        </div>
      )}
      {status === 'applied' && (
        <div>
          <AsyncButton
            key="undo"
            action={() => decide('undo')}
            busy={text.undoing}
            done={text.undo}
          >
            {text.undo}
          </AsyncButton>
          {app !== path && <OpenApp path={path} />}
        </div>
      )}
    </Card>
  );
};

interface InstalledApp {
  path: string;
  name: string;
}
/** Records can belong to an app that this server does not have. */
const OpenApp = ({ path }: { path: string }) => {
  const { text } = useAssistantContext();
  const [name, setName] = useState<string>();
  useEffect(() => {
    let current = true;
    fetch('/apps.json')
      .then((response) => (response.ok ? (response.json() as Promise<InstalledApp[]>) : []))
      .then(
        (apps) => current && setName(apps.find((one) => one.path === path)?.name),
        () => {},
      );
    return () => {
      current = false;
    };
  }, [path]);
  if (!name) return null;
  return (
    <Button variant="primary" onClick={() => location.assign(`/${path}/`)}>
      {text.openApp(name)}
    </Button>
  );
};
