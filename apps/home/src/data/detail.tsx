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
  toast,
} from '@tupa/controls';
import type { AssistantState } from '@tupa/schemas/assistant';
import type { CloudRecord } from '@tupa/schemas';
import type { InventoryItem, InventoryZone } from '@tupa/schemas/inventory';
import type { TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import { factsOf, opensInBrowser, sniff } from './facts';
import { fileTypes, type FileType } from './formats';
import { readyPicture, saveAs } from './files';
import { isFile } from '../uploads/refile';
import { describeType, type Kind } from './kinds';
import type { Reader } from './readers';
import type { Words } from './words';

/** Counts the versions on the first page of the history. More than these are "30+". */
const firstPage = 30;

const useVersions = ({ record: { zoneId, id } }: InventoryItem) => {
  const { account } = useAccount();
  const [count, setCount] = useState<number>();
  useEffect(() => {
    let current = true;
    account?.client.zoneHistory(zoneId, id).then(
      ({ items }) => current && setCount(items.length),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [account, id, zoneId]);
  return count === undefined ? undefined : `${count}${count < firstPage ? '' : '+'}`;
};

type Loaded = { data: ArrayBuffer; type?: string; url?: string };
/** Photos load by themselves. Any other file waits until the person wants it. */
const useFile = ({ record }: InventoryItem) => {
  const { account } = useAccount();
  const { zoneId, type } = record;
  const hash = record.payload.assetId;
  const isPhoto = type === 'tupa.photo';
  const [small] = useState(() =>
    isPhoto && typeof hash === 'string' ? readyPicture(zoneId, hash) : undefined,
  );
  const [file, setFile] = useState<Loaded>();
  const load = async (): Promise<Loaded> => {
    const data = await account!.client.zoneFile(zoneId, hash as string);
    const mime = sniff(new Uint8Array(data));
    return { data, ...(mime ? { type: mime } : {}) };
  };
  useEffect(() => {
    if (!account || !isPhoto || typeof hash !== 'string') return;
    let current = true;
    let url: string | undefined;
    account.client
      .zoneFile(zoneId, hash)
      .then(async (data) => {
        const mime = sniff(new Uint8Array(data));
        if (!current || !mime?.startsWith('image/')) return;
        const shown = await showable(new Blob([data], { type: mime }));
        if (!current) return;
        url = URL.createObjectURL(shown);
        setFile({ data, type: mime, url });
      })
      .catch(() => {});
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [account, hash, isPhoto, zoneId]);
  return { has: typeof hash === 'string', isPhoto, small, file, load };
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

/** What a person's end takes along, so that it is said before and not after. */
const takesAlong = (
  { via }: Reader,
  readers: readonly Reader[],
  { endsLinks, endsEverywhere }: Words['text'],
) => {
  if (via === 'member') return readers.some((one) => one.via === 'link') && endsLinks;
  return !via && endsEverywhere;
};

/** Ends what an app, an assistant or a token can open, everywhere at once. */
export const endAccess = (client: TupaClient, kind: Reader['kind'], id: string) =>
  kind === 'token' ? client.revokePersonalToken(id) : client.revokeApplication(id);

const Readers = ({
  zoneId,
  readers,
  assistant,
  onEnded,
  words,
}: {
  zoneId: string;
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
            <Icon name={readerIcons[reader.kind]} />
            <span>
              {words.reader(reader)}
              <small>
                {reader.waiting
                  ? text.notYet
                  : reader.can === 'fields' && reader.fields
                    ? text.only(reader.fields.map(words.word).join(', '))
                    : text.can[reader.can]}
                {reader.until && ` · ${text.until(words.date(reader.until))}`}
                {takesAlong(reader, readers, text) && (
                  <span>{takesAlong(reader, readers, text)}</span>
                )}
              </small>
            </span>
            <HoldButton
              icon={false}
              disabled={ending !== undefined}
              aria-label={`${text.holdToEnd}: ${words.reader(reader)}`}
              onConfirm={() => void end(reader)}
            >
              {text.holdToEnd}
            </HoldButton>
          </li>
        ))}
        {assistant && (
          <li>
            <Icon name="chat" />
            <span>
              {text.assistant}
              <small>{text.assistantHint(assistant.host)}</small>
            </span>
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
  isDeleted,
  words,
}: DetailProps) => {
  const { text } = words;
  const { record } = item;
  const { has, isPhoto, small, file, load } = useFile(item);
  const versions = useVersions(item);
  const [problem, setProblem] = useState(false);
  const name = words.title(record);
  const facts = factsOf(record.payload).filter(({ value }) => value !== name);
  const currency = facts.find(({ path }) => path.at(-1) === 'currency')?.value;
  const mime = record.payload.mime;
  const canOpen = !isPhoto && typeof mime === 'string' && opensInBrowser(mime);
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
      const url = URL.createObjectURL(new Blob([data], { type }));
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
          {words.value(fact, typeof currency === 'string' ? currency : undefined)}
        </Line>
      ))}
    </dl>
  );
  return (
    <>
      {has && (
        <div className="thd-file">
          {isPhoto && (
            <div className="thd-photo" style={small && { aspectRatio: small.ratio }}>
              {small && <img src={small.url} alt="" />}
              {file?.url ? <img src={file.url} alt={name} /> : !small && <Icon name="photo" />}
            </div>
          )}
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
          </div>
          {problem && (
            <p className="th-hint" role="alert">
              {text.fileFailed}
            </p>
          )}
        </div>
      )}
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
      {!isDeleted && (
        <Readers
          zoneId={zone.id}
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
          <Line label={text.versions}>{versions ? text.versionCount(versions) : '\u00a0'}</Line>
          {item.bytes !== null && <Line label={text.size}>{words.bytes(item.bytes)}</Line>}
        </dl>
      </section>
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
