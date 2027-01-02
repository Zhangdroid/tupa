import { Copies } from './copies';
import { useAccount } from '@tupa/account/react';
import { showable } from '@tupa/app-web/photo/readable';
import {
  AsyncButton,
  Button,
  HoldButton,
  Icon,
  type IconName,
  Menu,
  Segmented,
  TextField,
  toast,
} from '@tupa/controls';
import { Link } from '@tanstack/react-router';
import type { AssistantState } from '@tupa/schemas/assistant';
import type { CloudRecord } from '@tupa/schemas';
import type { InventoryItem, InventoryZone } from '@tupa/schemas/inventory';
import type { TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import { fileTypes, type FileType } from '@tupa/app-web/uploads/formats';
import { isFile } from '@tupa/app-web/uploads/refile';
import { sniff } from '@tupa/app-web/uploads/sniff';
import { factsOf, opensInBrowser, startOf, withCharset } from '../../core/data/facts';
import { readyPicture, saveAs } from '../../core/data/files';
import { describeType, type Kind } from '../../core/data/kinds';
import type { Reader } from '../../core/data/readers';
import type { Words } from '../../core/data/words';

/** Counts the versions on the first page of the history. More than these are "30+". */
const firstPage = 30;

const useVersions = ({ record: { zoneId, id, updatedAt } }: InventoryItem) => {
  const { account } = useAccount();
  // Without a connection nobody can count them.
  const [count, setCount] = useState<number | null>();
  useEffect(() => {
    let current = true;
    account?.client.zoneHistory(zoneId, id).then(
      ({ items }) => current && setCount(items.length),
      () => current && setCount(null),
    );
    return () => {
      current = false;
    };
  }, [account, id, updatedAt, zoneId]);
  return typeof count !== 'number' ? count : `${count}${count < firstPage ? '' : '+'}`;
};

type Loaded = { data: ArrayBuffer; type?: string; url?: string };
/** Photos load by themselves. Any other file waits until the person wants it. */
/** A larger text is read when someone asks for it. */
const readAtMost = 1_000_000;

const useFile = (item: InventoryItem) => {
  const { record } = item;
  const { account } = useAccount();
  const { zoneId, type } = record;
  const hash = typeof record.payload.assetId === 'string' ? record.payload.assetId : undefined;
  const isPhoto = type === 'tupa.photo';
  const small =
    account && isPhoto && typeof hash === 'string'
      ? readyPicture(account.client, zoneId, hash)
      : undefined;
  const login = account?.client.sessionKey;
  const key = `${zoneId}/${hash}`;
  const [image, setImage] = useState<{ login: symbol; key: string; file: Loaded }>();
  const file = image && image.login === login && image.key === key ? image.file : undefined;
  const load = async (): Promise<Loaded> => {
    if (!account || account.client.sessionKey !== login) throw Error('session_changed');
    const data = await account.client.zoneFile(zoneId, hash as string);
    const mime = sniff(new Uint8Array(data));
    return { data, ...(mime ? { type: mime } : {}) };
  };
  useEffect(() => {
    if (!account || !login || !isPhoto || typeof hash !== 'string') return;
    let current = true;
    let url: string | undefined;
    account.client
      .zoneFile(zoneId, hash)
      .then(async (data) => {
        const mime = sniff(new Uint8Array(data));
        if (!current || !mime?.startsWith('image/')) return;
        const shown = await showable(new Blob([data], { type: mime }));
        if (!current || account.client.sessionKey !== login) return;
        url = URL.createObjectURL(shown);
        setImage({ login, key, file: { data, type: mime, url } });
      })
      .catch(() => {});
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [account, hash, isPhoto, key, login, zoneId]);
  const isText = record.payload.mime === 'text/plain' && (item.bytes ?? 0) <= readAtMost;
  const [preview, setPreview] = useState<{ login: symbol; key: string; text: string }>();
  const start = preview && preview.login === login && preview.key === key ? preview.text : '';
  useEffect(() => {
    if (!account || !login || !isText || typeof hash !== 'string') return;
    let current = true;
    account.client
      .zoneFile(zoneId, hash)
      .then((data) => {
        if (current && account.client.sessionKey === login)
          setPreview({ login, key, text: startOf(data) });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [account, hash, isText, key, login, zoneId]);
  return { has: typeof hash === 'string', isPhoto, small, file, load, start };
};

/** Another kind makes a new record, which still says when the file came. */
const addedOf = ({ payload, createdAt }: CloudRecord) =>
  typeof payload.addedAt === 'string' ? payload.addedAt : createdAt;

const Line = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

/** A link and a token work for anyone who holds them, like a key. */
export const readerIcons = {
  person: 'person',
  link: 'key',
  app: 'assistant',
  token: 'key',
} as const satisfies Record<Reader['kind'], IconName>;

/** A count that opens a filtered list shares its target with the name.
 * Waiting invitations and the rights on a single item are just facts. */
export function ReaderLabel({
  icon,
  name,
  children,
  filter,
}: {
  icon: IconName;
  name: string;
  children: React.ReactNode;
  filter?: { label: string; open: () => void } | undefined;
}) {
  const label = (
    <>
      <Icon name={icon} />
      <span>
        {name}
        <small>
          {children}
          {filter && <Icon name="right" />}
        </small>
      </span>
    </>
  );
  return filter ? (
    <button type="button" className="thd-reader" aria-label={filter.label} onClick={filter.open}>
      {label}
    </button>
  ) : (
    <span className="thd-reader">{label}</span>
  );
}

/** A single assistant grant can be edited. Ending access can cover several grants at once. */
export function ReaderActions({
  reader,
  words,
  grant,
  ending,
  onEnd,
}: {
  reader: Reader;
  words: Words;
  grant?: string | undefined;
  ending: boolean;
  onEnd: () => void;
}) {
  const { text } = words;
  return (
    <div className="thd-manage">
      {grant && reader.kind === 'app' && reader.name !== reader.id && (
        <Link
          className="thd-place-in"
          to="/connect"
          search={{ change: grant }}
          aria-label={`${text.narrow}: ${words.reader(reader)}`}
        >
          <Icon name="edit" />
          {text.narrow}
        </Link>
      )}
      <HoldButton
        icon={false}
        disabled={ending}
        aria-label={`${text.holdToEnd}: ${words.reader(reader)}`}
        onConfirm={onEnd}
      >
        {text.holdToEnd}
      </HoldButton>
    </div>
  );
}

/** What a person's end takes along, so that it is said before and not after. */
const takesAlong = (
  { via }: Reader,
  readers: readonly Reader[],
  { endsLinks, endsEverywhere, endsWhole }: Words['text'],
  whole: string | undefined,
) => {
  if (!via) return [endsEverywhere];
  const links = via === 'member' && readers.some((one) => one.via === 'link');
  return [...(whole ? [endsWhole(whole)] : []), ...(links ? [endsLinks] : [])];
};

/** Ends what an app, an assistant or a token can open, everywhere at once. */
export const endAccess = (client: TupaClient, kind: Reader['kind'], id: string) =>
  kind === 'token' ? client.revokePersonalToken(id) : client.revokeApplication(id);

const Readers = ({
  zoneId,
  whole,
  readers,
  assistant,
  onEnded,
  words,
}: {
  zoneId: string;
  /** What this is a part of, such as the trip of a plan. People are let into all of it. */
  whole: string | undefined;
  onEnded: () => void;
  readers: readonly Reader[];
  assistant: AssistantState['settings'] | undefined;
  words: Words;
}) => {
  const { text } = words;
  const { account } = useAccount();
  const [ending, setEnding] = useState<Reader>();
  const end = async (reader: Reader) => {
    const { client } = account!;
    const { via, kind, id } = reader;
    setEnding(reader);
    try {
      if (via === 'member') await client.removeMember(zoneId, id);
      else if (via === 'link') await client.revokeInvite(zoneId, id);
      else if (via === 'guest') await client.revoke(id, zoneId);
      else await endAccess(client, kind, id);
      toast(via === 'link' ? text.endedLink : text.ended(words.reader(reader)));
      onEnded();
    } catch {
      toast(text.notEnded);
    } finally {
      setEnding(undefined);
    }
  };
  return (
    <section>
      <h3 className="t-heading">{text.who}</h3>
      {readers.length === 0 && (
        <p className="th-hint">{assistant ? text.isPrivateButAssistant : text.isPrivate}</p>
      )}
      <ul className="thd-readers">
        {readers.map((reader) => (
          <li key={`${reader.kind} ${reader.id}`}>
            <ReaderLabel icon={readerIcons[reader.kind]} name={words.reader(reader)}>
              {reader.waiting
                ? text.notYet
                : reader.can === 'fields' && reader.fields
                  ? text.only(reader.fields.map(words.word).join(words.comma))
                  : text.can[reader.can]}
              {reader.until && ` · ${text.until(words.date(reader.until))}`}
              {takesAlong(reader, readers, text, whole).map((line) => (
                <span key={line}>{line}</span>
              ))}
            </ReaderLabel>
            <ReaderActions
              reader={reader}
              words={words}
              grant={reader.id}
              ending={ending !== undefined}
              onEnd={() => void end(reader)}
            />
          </li>
        ))}
        {assistant && (
          <li>
            <ReaderLabel icon="chat" name={text.assistant}>
              {text.assistantHint(assistant.host)}
            </ReaderLabel>
          </li>
        )}
      </ul>
    </section>
  );
};

export interface DetailProps {
  item: InventoryItem;
  zone: InventoryZone;
  readers: readonly Reader[];
  assistant: AssistantState['settings'] | undefined;
  /** The kinds inside, when this stands for a whole zone. */
  inside: readonly Kind[] | undefined;
  onInside: () => void;
  /** After someone lost their access. */
  onEnded: () => void;
  /** Missing for what is deleted in its own app, such as a plan inside a trip. */
  onDelete: (() => void) | undefined;
  /** Missing for what is not a file of its own. */
  onRefile?: ((type: FileType) => void) | undefined;
  /** Missing for what has its name from its app. Says whether it worked. */
  onRename?: ((title: string) => Promise<boolean>) | undefined;
  /** It is in the bin, so nobody opens it now. */
  isDeleted?: boolean;
  words: Words;
}

/** One thing: what it says, who can open it, how it is kept, and exactly what the server has. */
export const Detail = (props: DetailProps) => {
  const { item, words } = props;
  const { text } = words;
  const [view, setView] = useState<'details' | 'original'>('details');
  return (
    <div className="thd-detail">
      <Segmented
        aria-label={text.view}
        value={view}
        onValueChange={setView}
        items={[
          { value: 'details', label: text.details },
          { value: 'original', label: text.original },
        ]}
      />
      <div key={view} className="thd-arrive">
        {view === 'details' ? <Readable {...props} /> : <Original item={item} words={words} />}
      </div>
    </div>
  );
};

/** The name of a file, which counts as soon as someone leaves the field or presses Enter. */
const Name = ({
  name,
  onRename,
  words: { text },
}: {
  name: string;
  onRename: (title: string) => Promise<boolean>;
  words: Words;
}) => {
  const [value, setValue] = useState(name);
  const save = async () => {
    const title = value.trim();
    if (title === name) return;
    if (!title || !(await onRename(title))) setValue(name);
  };
  return (
    <TextField
      label={text.nameOf}
      value={value}
      maxLength={200}
      onChange={(event) => setValue(event.currentTarget.value)}
      onBlur={() => void save()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
};

const Readable = ({
  item,
  zone,
  readers,
  assistant,
  inside,
  onInside,
  onEnded,
  onDelete,
  onRefile,
  onRename,
  isDeleted,
  words,
}: DetailProps) => {
  const { text } = words;
  const { record } = item;
  const { has, isPhoto, small, file, load, start } = useFile(item);
  const versions = useVersions(item);
  const [problem, setProblem] = useState(false);
  const name = words.title(record);
  const facts = factsOf(record.payload, words.comma).filter(({ value }) => value !== name);
  const known = (name: string) => {
    const value = facts.find(({ path }) => path.at(-1) === name)?.value;
    return typeof value === 'string' ? value : undefined;
  };
  const [currency, timeZone] = [known('currency'), known('timeZone')];
  const zones = { timeZone, endTimeZone: known('endTimeZone') ?? timeZone };
  const mime = record.payload.mime;
  // Someone may have put a PDF under Photos. There it is no picture to look at.
  const isShown = isPhoto && !(typeof mime === 'string' && !mime.startsWith('image/'));
  const canOpen = !isShown && typeof mime === 'string' && opensInBrowser(mime);
  // Chrome on Linux has no sheet to share with, and Firefox has none for files.
  const shareType = typeof mime === 'string' ? mime : isPhoto ? 'image/jpeg' : '';
  const canShare =
    has && navigator.canShare?.({ files: [new File([], name, { type: shareType })] });
  const open = async () => {
    // Opened before the wait, because a browser blocks a window that comes later.
    const page = window.open('', '_blank');
    if (page) page.opener = null;
    try {
      const { data, type = mime === 'text/plain' ? mime : undefined } = await load();
      // Only what the bytes really are may open. A page dressed as a PDF is saved instead.
      if (!page || !type || !opensInBrowser(type)) {
        page?.close();
        return saveAs(data, name);
      }
      const url = URL.createObjectURL(new Blob([data], { type: withCharset(type, data) }));
      page.location.replace(url);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      page?.close();
      throw error;
    }
  };
  // A trip is known by what is in it and who can open it, not by its fields.
  const list = facts.length > 0 && (
    <dl className="thd-facts">
      {facts.map((fact, index) => (
        <Line key={index} label={words.field(fact)}>
          {words.value(fact, currency, zones)}
        </Line>
      ))}
    </dl>
  );
  return (
    <>
      {has && (
        <div className="thd-file">
          {isShown && (
            <div className="thd-photo" style={small && { aspectRatio: small.ratio }}>
              {small && <img src={small.url} alt="" />}
              {file?.url ? <img src={file.url} alt={name} /> : !small && <Icon name="photo" />}
            </div>
          )}
          {start && <p className="thd-start">{start}</p>}
          <div className="thd-actions">
            {canOpen && (
              <AsyncButton
                action={open}
                busy={text.loading}
                done={text.done}
                onError={() => setProblem(true)}
              >
                {text.openFile}
              </AsyncButton>
            )}
            <AsyncButton
              action={async () => {
                const { data, type } = file ?? (await load());
                saveAs(data, fileName(name, type), type);
              }}
              busy={text.loading}
              done={text.done}
              onError={() => setProblem(true)}
            >
              {text.saveFile}
            </AsyncButton>
            {canShare && (
              <AsyncButton
                action={async () => {
                  const { data, type = shareType } = file ?? (await load());
                  const files = [new File([data], fileName(name, type), { type })];
                  // The person may close the sheet of the system again, which is no failure.
                  await navigator.share({ files }).catch((error: unknown) => {
                    if (!(error instanceof DOMException && error.name === 'AbortError'))
                      throw error;
                  });
                }}
                busy={text.loading}
                done={text.share}
                onError={() => setProblem(true)}
              >
                {text.share}
              </AsyncButton>
            )}
          </div>
          {problem && (
            <p className="th-hint" role="alert">
              {text.fileFailed}
            </p>
          )}
        </div>
      )}
      {onRename && <Name key={name} name={name} onRename={onRename} words={words} />}
      {onRefile && (
        <div className="thd-kind">
          <span>{text.kindOf}</span>
          <Menu
            aria-label={text.kindOf}
            value={record.type as FileType}
            onValueChange={onRefile}
            items={fileTypes.map((value) => {
              const { kind, icon } = describeType(value);
              return { value, icon, label: words.kind({ id: kind }) };
            })}
          />
        </div>
      )}
      {!inside && list}
      {inside && inside.length > 0 && (
        <section>
          <h3 className="t-heading">{text.inside}</h3>
          <ul className="thd-inside">
            {inside.map((kind) => (
              <li key={kind.id}>
                <Icon name={kind.icon} />
                {words.kind(kind)} <b>{kind.count.toLocaleString(words.language)}</b>
              </li>
            ))}
          </ul>
          <Button onClick={onInside}>{text.showInside}</Button>
        </section>
      )}
      {isDeleted && readers.length > 0 && (
        <p className="th-hint">{text.opensAgain(words.list(words.readers(readers)))}</p>
      )}
      {!isDeleted && (
        <Readers
          zoneId={zone.id}
          whole={zone.header && zone.header.id !== record.id ? words.title(zone.header) : undefined}
          readers={readers}
          assistant={assistant}
          onEnded={onEnded}
          words={words}
        />
      )}
      {inside && list}
      <section>
        <h3 className="t-heading">{text.state}</h3>
        <dl className="thd-facts">
          <Line label={text.where}>{location.host}</Line>
          {isFile(record) && typeof record.payload.folder === 'string' && (
            <Line label={text.folder}>{record.payload.folder}</Line>
          )}
          <Line label={text.added}>{words.moment(addedOf(record))}</Line>
          <Line label={isDeleted ? text.deletedOn : text.changed}>
            {words.moment(Number(record.updatedAt.slice(0, 13)))}
          </Line>
          {versions !== null && (
            <Line label={text.versions}>{versions ? text.versionCount(versions) : '\u00a0'}</Line>
          )}
          {item.bytes !== null && <Line label={text.size}>{words.bytes(item.bytes)}</Line>}
        </dl>
      </section>
      <Copies key={record.zoneId + record.id} record={record} words={words} />
      {onDelete && (
        <section>
          <p className="th-hint">
            {text.binHint(inside !== undefined, words.list(words.readers(readers)))}
          </p>
          <div className="thd-actions">
            <Button onClick={onDelete}>
              <Icon name="trash" />
              {text.toBin}
            </Button>
          </div>
        </section>
      )}
      {isDeleted && <p className="th-hint">{text.eraseHint(!zone.personal)}</p>}
    </>
  );
};

const endings: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
};
const fileName = (name: string, type?: string) =>
  /\.\w{2,5}$/.test(name) || !type || !endings[type] ? name : `${name}.${endings[type]}`;

const Original = ({ item: { record }, words }: { item: InventoryItem; words: Words }) => {
  const { text } = words;
  const json = JSON.stringify(record, null, 2);
  return (
    <>
      <p className="th-hint">{text.originalHint}</p>
      <pre className="thd-json" tabIndex={0}>
        {json}
      </pre>
      <div className="thd-actions">
        <AsyncButton
          action={() => navigator.clipboard.writeText(json)}
          busy={text.copy}
          done={text.copied}
        >
          {text.copy}
        </AsyncButton>
        <Button
          onClick={() =>
            saveAs(json, `${describeType(record.type).kind}-${record.id}.json`, 'application/json')
          }
        >
          {text.save}
        </Button>
      </div>
    </>
  );
};
