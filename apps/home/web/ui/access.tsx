import type { AccountUser } from '@tupa/account';
import { Checkbox, Icon, type IconName, usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useId, useMemo } from 'react';
import {
  canWrite,
  type Choice,
  give,
  hasAll,
  hasSome,
  type Part,
  parts,
  topics,
} from '../core/connect-topics';
import { useDataMessages } from '../core/data/messages';
import { useOverview } from '../core/data/use-data';
import { type Messages, useMessages } from '../core/messages';
import { useLanguage } from '../core/preferences';

const icons = {
  trip: 'suitcase',
  plans: 'calendar',
  tasks: 'check',
  notes: 'notebook',
  people: 'person',
  media: 'photo',
  messages: 'letter',
  fitness: 'kettlebell',
} as const satisfies Record<Part, IconName>;
export const wordsOf = (part: Part, text: Messages) =>
  part === 'trip' ? { title: 'Trip', detail: text.connectTripDetail } : text.topics[part];

interface AccessProps {
  choice: Choice;
  onChoice: (next: Choice) => void;
}

/**
 * What an assistant may read and edit, one line for each part and all of it on the first line. A tick
 * is what it may do now, never what a press would do.
 */
export const AccessTable = ({ choice, onChoice }: AccessProps) => {
  const text = useMessages();
  const id = useId();
  const words: Record<string, string> = useDataMessages().word;
  const list = new Intl.ListFormat(useLanguage(), { style: 'narrow', type: 'conjunction' });
  const box = (name: string, mode: 'read' | 'write', of: readonly Part[]) => {
    return (
      <td>
        <Checkbox
          id={`${id}-${of.length > 1 ? 'all' : of[0]}-${mode}`}
          aria-label={`${name}: ${text.connectModes[mode]}`}
          checked={hasAll(choice, mode, of)}
          mixed={hasSome(choice, mode, of)}
          // One that has a part of it loses that part first. A press that meant to narrow it
          // must never open the rest. The line for everything fills up as such a box always does.
          onCheckedChange={(on) =>
            onChoice(give(choice, mode, on && !(of.length === 1 && hasSome(choice, mode, of)), of))
          }
        />
      </td>
    );
  };
  const line = (key: string, name: string, detail: string, of: readonly Part[]) => (
    <tr key={key}>
      <th scope="row">
        <label htmlFor={`${id}-${key}-read`}>
          {name}
          <small>{detail}</small>
        </label>
      </th>
      {box(name, 'read', of)}
      {of.some(canWrite) ? box(name, 'write', of) : <td />}
    </tr>
  );
  return (
    <div className="th-access">
      <table>
        <thead>
          <tr>
            <th scope="col">{text.connectMay}</th>
            <th scope="col">{text.connectModes.read}</th>
            <th scope="col">{text.connectModes.write}</th>
          </tr>
        </thead>
        <tbody>
          {line('all', text.connectEverything, text.connectLater, parts)}
          {parts.map((part) => {
            const { title, detail } = wordsOf(part, text);
            const some = choice.held?.[part]?.map(({ type }) => {
              const name = type.split('.').at(-1)!;
              return words[name] ?? name;
            });
            const only = some && text.connectPart(list.format(some));
            return line(part, title, only ?? detail, [part]);
          })}
        </tbody>
      </table>
      <small>{text.connectOnlyTrip}</small>
      {choice.modes.trip === 'write' && <small>{text.connectTripHint}</small>}
    </div>
  );
};

/**
 * The same choice as the windows of a house. A window with its light on is open to the assistant,
 * and everything that is kept behind it is one small lit window. Pressing a window opens or closes
 * it. It is a second way for the eye and the mouse, so readers of the page get only the table.
 */
export const AccessWall = ({
  user,
  choice,
  still,
  onChoice,
}: AccessProps & {
  user: AccountUser;
  /** Nothing can be changed any more. */
  still: boolean;
}) => {
  const text = useMessages();
  const dark = usePrefersDark();
  const { overview } = useOverview(user.id, 0);
  const things = useMemo(() => {
    const zones = overview?.inventory.zones ?? [];
    const own = zones.filter(({ id }) => id === user.zoneId).flatMap(({ types }) => types);
    return parts.map((part) => {
      if (part === 'trip') return zones.filter(({ header }) => header?.type === 'tupa.trip').length;
      const names = topics[part].map((name) => `tupa.${name}`);
      return own.reduce((sum, { type, count }) => sum + (names.includes(type) ? count : 0), 0);
    });
  }, [overview, user.zoneId]);
  const lamps = useMemo(
    () => parts.map((part) => (choice.modes[part] === 'none' ? 0 : 1)),
    [choice],
  );
  return (
    <Wall className="th-windows" dark={dark} lamps={lamps} things={things} bright={lamps}>
      <div className="t-arches" aria-hidden="true">
        {parts.map((part) => {
          const mode = choice.modes[part];
          return (
            <button
              key={part}
              type="button"
              tabIndex={-1}
              data-first={mode === 'none' ? undefined : ''}
              disabled={still}
              onClick={() => onChoice(give(choice, 'read', mode === 'none', [part]))}
            >
              <span className="t-opening" data-opening>
                <Icon name={icons[part]} />
              </span>
              <span className="t-band" data-band>
                {wordsOf(part, text).title}
                <small>{mode === 'none' ? '\u2013' : text.connectModes[mode]}</small>
              </span>
            </button>
          );
        })}
      </div>
    </Wall>
  );
};
