import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { backToApp, leavePage, stepBack } from '@tupa/app-web/app/back';
import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useSettling } from '@tupa/app-web/moment';
import { Empty, SyncNote } from '@tupa/app-web/parts';
import { useArrived, useRecords } from '@tupa/app-web/records';
import { useClient } from '@tupa/app-web/world';
import { Icon, toast } from '@tupa/controls';
import { Node as Doc, Slice } from '@tiptap/pm/model';
import { undoDepth } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isBlank, longestTitle, removeNote, saveNote, setStar, type Draft } from '../core/actions';
import { parse, serialize } from '../core/markdown';
import { mentions, besides, noteType, type Note } from '../core/model';
import type { Thing } from '../core/things';
import { extensionsFor, goToEnd, insertThing, leaveCard, takeFiles, type Asks } from './editor';
import { InsertSheet } from './insert-sheet';
import { useKeyboardRoom } from './keyboard';
import { keep } from './keep';
import { rowsOf } from './glide';
import { canMove, moveLine } from './lines';
import { keepTyping, writeOn } from './typed';
import { setMade } from './made';
import { useLibrary } from './library';
import { VersionsSheet } from './versions-sheet';
import { useWords } from './words';
import { useWriting } from './writing';
import { addPicture } from './bring';
import { shotOf } from './pictures';
import { smallPicture } from '@tupa/app-web/photo/small';
import { SendSheet } from './send-sheet';
import { Heard, useSpeaking } from './speak';
import { insertTable, removeColumn, removeRow } from './tables';
import { canTurn, insertLine, kindAt } from './blocks';
import { onScreen } from './fold';
import { Handle } from './handle';
import { KindPicker } from './kind-picker';
import { Outline } from './outline';
import { SuggestMenu, type Makes } from './suggest-menu';
import { WordsBar } from './words-bar';

/** A new note gets its address with its first words. The page stays the same one. */
const begun = new Map<string, string>();
/** Notes that were begun inside another one, and whether they still wait for their name. */
const within = new Map<string, boolean>();
let next = 1;
export const pageOf = (noteId: string) =>
  noteId === 'new' ? `new-${next}` : (begun.get(noteId) ?? noteId);

/** Whether the page of a note is a sheet to write on. The note may be deleted meanwhile. */
export const isSheet = (noteId: string, notes: readonly Note[]) =>
  noteId === 'new' || begun.has(noteId) || notes.some(({ id }) => id === noteId);

/** On a wide screen it stands beside the words, sticks there, and nothing pushes it. */
const belowWords = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1200px)').matches
    ? '.n-page aside:empty'
    : '.n-page aside';

export function NotePage({ noteId }: { noteId: string }) {
  const { notes } = useLibrary();
  const t = useTranslations();
  const navigate = useNavigate();
  const note = notes.find(({ id }) => id === noteId);
  const arrived = useArrived();
  if (!isSheet(noteId, notes) && !arrived) return <div className="n-page" aria-busy="true" />;
  if (!isSheet(noteId, notes))
    return (
      <div className="n-page">
        <div className="a-main" data-page>
          <Empty
            title={t('note.missing')}
            action={t('common.back')}
            onAction={() => void navigate({ to: '/', replace: true })}
          />
        </div>
      </div>
    );
  return <Page note={note} isNew={noteId === 'new'} />;
}

/** How long a pause in the writing is, and how long someone may write without one. */
const pause = 1200;
const longest = 10_000;

/** Keeps what is written at every pause, and takes over what changed elsewhere while nobody writes. */
function useSaving(note: Note | undefined, read: () => Draft, show: (draft: Draft) => void) {
  const t = useTranslations('common');
  const store = useRecords();
  const navigate = useNavigate();
  const { history } = useRouter();
  const openedAt = useRef(history.location.pathname);
  const known = useRef<{ id: string; zoneId: string } | undefined>(note);
  const own = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const since = useRef(0);
  const running = useRef<Promise<void>>(undefined);
  const isOpen = useRef(true);
  const keyOf = ({ title, content }: Draft) => `${title}\n${content}`;

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    // One after the other, so that a new note is made once.
    await running.current;
    if (!since.current) return;
    const draft = read();
    since.current = 0;
    if (!known.current && isBlank(draft)) return;
    own.current.add(keyOf(draft));
    running.current = saveNote(store, known.current, draft).then(
      (saved) => {
        // Not before the note has it, or it would look as if another device had taken it out.
        if (known.current) return keep(saved.id, draft);
        known.current = saved;
        begun.set(saved.id, `new-${next++}`);
        setMade(saved.id);
        // Back changes the address before the departing editor unmounts.
        // Finish saving, but never replace the page the person just returned to.
        if (isOpen.current && history.location.pathname === openedAt.current)
          void navigate({
            to: '/$noteId',
            params: { noteId: saved.id },
            ...{ replace: true, viewTransition: false, resetScroll: false },
          });
      },
      (error: unknown) => {
        // The words stay on the page, and the next pause tries again.
        console.error(error);
        since.current ||= Date.now();
        toast(t('saveFailed'));
      },
    );
    await running.current;
  }, [history, navigate, read, store, t]);

  const touch = useCallback(() => {
    const now = Date.now();
    since.current ||= now;
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => void save(),
      Math.max(0, Math.min(pause, since.current + longest - now)),
    );
  }, [save]);

  useEffect(() => {
    isOpen.current = true;
    const leave = () => document.visibilityState === 'hidden' && void save();
    document.addEventListener('visibilitychange', leave);
    addEventListener('pagehide', save as () => void);
    return () => {
      isOpen.current = false;
      document.removeEventListener('visibilitychange', leave);
      removeEventListener('pagehide', save as () => void);
      void save();
    };
  }, [save]);

  const written = note && keyOf({ title: note.named ? note.title : '', content: note.content });
  useEffect(() => {
    if (!note || since.current || own.current.has(written!)) return;
    own.current.add(written!);
    const now = read();
    if (keyOf(now) !== written)
      show({ title: note.named ? note.title : '', content: note.content });
  }, [note, written, read, show]);
  return { touch, save, forget: () => ((since.current = 0), clearTimeout(timer.current)) };
}

function Page({ note, isNew }: { note: Note | undefined; isNew: boolean }) {
  const t = useTranslations();
  const store = useRecords();
  const router = useRouter();
  const navigate = useNavigate();
  const show = useSheets();
  const writing = useWriting();
  const words = useWords();
  const { notes } = useLibrary();
  const client = useClient();
  useKeyboardRoom();
  const [title, setTitle] = useState(note?.named ? note.title : '');
  const [star, setOwnStar] = useState(note?.star ?? false);
  useEffect(() => setOwnStar(note?.star ?? false), [note?.star]);
  const titleNow = useRef(title);
  const titleBox = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const hasWritten = useRef(false);
  /** Whoever only reads sees no buttons on the cards. */
  const [isWriting, setWriting] = useState(false);
  const asks = useRef<Asks>({ insert: () => {}, files: () => {}, onKey: () => false });
  const makes = useRef<Makes>(null);
  const onKey = useRef<Asks['onKey']>(() => false);
  const sheet = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const editorNow = useRef<Editor>(null);
  /** The words as they were read, until someone changes them. Then no other app's spelling is lost. */
  const untouched = useRef(note?.content);

  const read = useCallback(
    (): Draft => ({
      title: titleNow.current.trim(),
      content: untouched.current ?? serialize(editorNow.current!.state.doc),
    }),
    [],
  );
  const take = useCallback((draft: Draft) => {
    titleNow.current = draft.title;
    setTitle(draft.title);
    untouched.current = draft.content;
    // Undo is for what was written here, not for what came from another device.
    editorNow.current
      ?.chain()
      .setMeta('addToHistory', false)
      .setContent(parse(draft.content).toJSON(), { emitUpdate: false })
      .run();
    if (editorNow.current) leaveCard(editorNow.current);
  }, []);
  const { touch, save, forget } = useSaving(note, read, take);

  const extensions = useMemo(
    () =>
      extensionsFor(
        // A keyboard on a screen hides the slash, and has the plus beside it.
        {
          placeholder: t(matchMedia('(hover: hover)').matches ? 'note.slash' : 'note.placeholder'),
          box: t('note.box'),
        },
        () => asks.current,
      ),
    [t],
  );
  const [start] = useState(() => parse(note?.content ?? '').toJSON() as object);
  const editor = useEditor({
    extensions,
    content: start,
    editorProps: {
      attributes: {
        class: 'n-text',
        'data-long': '',
        'aria-label': t('note.text'),
        role: 'textbox',
      },
      // What an assistant or another app wrote comes with the signs of Markdown.
      clipboardTextParser: (text, _context, isPlain, view) =>
        isPlain
          ? (undefined as unknown as Slice)
          : Slice.maxOpen(Doc.fromJSON(view.state.schema, parse(text).toJSON()).content),
      handlePaste: (_view, event) => takeFiles(event.clipboardData?.files, asks.current),
      handleDrop: (_view, event, _slice, moved) =>
        !moved && takeFiles(event.dataTransfer?.files, asks.current),
    },
    // A card at the top would be the chosen one as soon as someone ticks a box.
    onCreate: ({ editor }) => leaveCard(editor),
    onFocus: () => {
      hasWritten.current = true;
      setWriting(true);
    },
    onUpdate: ({ editor, transaction }) => {
      // A fold opens for whoever looks, and the note stays as it is.
      if (transaction.getMeta(onScreen)) return;
      // The editor adds an empty last line by itself. Whoever only looks at a note has not changed it.
      const before = untouched.current;
      if (before !== undefined && serialize(editor.state.doc) === serialize(parse(before))) return;
      untouched.current = undefined;
      touch();
    },
    onBlur: () => void save(),
  });
  // What stands below the words glides when a line or a photo comes or goes.
  useSettling(page, belowWords(), editor);
  useLayoutEffect(() => {
    editorNow.current = editor;
  }, [editor]);

  const put = useCallback(
    (thing: Pick<Thing, 'type' | 'zoneId' | 'id'>, name: string) => {
      if (!editor) return;
      if (!hasWritten.current) goToEnd(editor);
      setWriting(true);
      insertThing(editor, thing, name);
    },
    [editor],
  );
  useLayoutEffect(() => {
    // Nothing below an open sheet takes the cursor, so it goes back once the sheet is gone. What
    // someone types meanwhile is kept for the note.
    const goOn = () => {
      const sheet = document.querySelector<HTMLDialogElement>('dialog[open]');
      keepTyping();
      const wait = () => {
        if (sheet?.open && sheet.isConnected) return void requestAnimationFrame(wait);
        if (editor && !editor.isDestroyed) writeOn(editor);
      };
      wait();
    };
    const insert = () =>
      show(({ onClose, ...sheet }) => {
        const make = (run: () => void) => () => {
          onClose();
          if (!editor) return;
          if (!hasWritten.current) goToEnd(editor);
          setWriting(true);
          const settle = rowsOf(editor);
          run();
          settle();
          goOn();
        };
        return (
          <InsertSheet
            {...sheet}
            onClose={onClose}
            without={note?.id}
            onPhoto={() => {
              files.current?.click();
              onClose();
            }}
            onTable={make(() => insertTable(editor!))}
            onLine={make(() => insertLine(editor!))}
            onNote={() => {
              onClose();
              if (editor && !hasWritten.current) goToEnd(editor);
              void begin();
            }}
            onPick={(thing) => {
              put(thing, words.name(thing));
              goOn();
            }}
          />
        );
      });
    const add = async (list: File[]) => {
      for (const file of list)
        try {
          put(await addPicture(store, file), t('kind.photo'));
        } catch (error) {
          console.error(error);
          toast(t('photo.unreadable'));
        }
    };
    /** Another note, whose card stands in this one. Without a name it opens, to get one. */
    const begin = async (name?: string) => {
      const title = name ?? t('note.new');
      const made = await saveNote(store, undefined, { title, content: '' });
      put({ type: noteType, ...made }, title);
      if (name) return;
      await save();
      within.set(made.id, true);
      void navigate({ to: '/$noteId', params: { noteId: made.id } });
    };
    makes.current = {
      photo: () => files.current?.click(),
      table: () => editor && insertTable(editor),
      everything: insert,
      note: (name) =>
        void begin(name).catch((error: unknown) => {
          console.error(error);
          toast(t('common.saveFailed'));
        }),
      put: (thing) => put(thing, words.name(thing)),
    };
    asks.current = {
      insert,
      files: (list) => void add(list),
      onKey: (event) => onKey.current(event),
    };
    writing.current = { insert };
    return () => {
      writing.current = null;
    };
  }, [editor, navigate, note?.id, put, save, show, store, t, words, writing]);

  // A note that was begun inside another one waits for its name.
  useEffect(() => {
    if (!note || !within.get(note.id)) return;
    within.set(note.id, false);
    titleBox.current?.focus();
    titleBox.current?.select();
  }, [note]);
  // A new note is there to be written, so the cursor waits in it.
  useEffect(() => {
    // At once: the command of the editor waits for a frame, and quick first letters would be lost.
    if (isNew && editor) writeOn(editor);
  }, [editor, isNew]);

  const back = () => {
    // A note that was begun inside another one leads back to it.
    if (note && within.has(note.id) && stepBack(router, (href) => /^\/note\/[^?]/.test(href)))
      return void within.delete(note.id);
    if (!stepBack(router, (href) => !/^\/note\/[^?]/.test(href))) void navigate({ to: '/' });
  };
  const remove = async () => {
    forget();
    if (!note) return back();
    await leavePage(router, back);
    const undo = await removeNote(store, note);
    toast(t('common.deleted'), { onUndo: () => void undo() });
  };
  const name = title || note?.title || t('note.new');
  const near = note ? mentions(notes, note.id) : [];
  const { trips, things } = useLibrary();
  /** Beside the words on a wide screen: other notes about the same trip, or else the last ones. */
  const others = useMemo(() => {
    const free = (list: readonly Note[]) =>
      list.filter(({ id }) => id !== note?.id && !near.some((one) => one.id === id)).slice(0, 5);
    const same = note ? free(besides(notes, trips, note)) : [];
    return { isSame: same.length > 0, notes: same.length ? same : free(notes) };
    // Whatever changes `near` changes the notes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, trips, note?.id, note?.content]);
  // Photos are chosen by their picture, so the first ones are there when the list opens.
  useEffect(() => {
    const some = [...things.values()]
      .flatMap((thing) => (thing.kind === 'photo' ? [{ thing, shot: shotOf(thing) }] : []))
      .toSorted((a, b) => (a.thing.record.createdAt < b.thing.record.createdAt ? 1 : -1))
      .slice(0, 3);
    const timer = setTimeout(() => {
      for (const { shot } of some) if (shot) void smallPicture(store, shot);
    }, 600);
    return () => clearTimeout(timer);
  }, [things, store]);

  return (
    <div className="n-page" data-writing={isWriting ? '' : undefined}>
      <Bar title={name} back={t('common.back')} onBack={() => backToApp(router) || back()}>
        {editor && isWriting && <Undo editor={editor} />}
        {note && (
          <>
            <button
              type="button"
              className="round"
              aria-label={t('send.title')}
              onClick={() => show((sheet) => <SendSheet {...sheet} draft={read()} />)}
            >
              <Icon name="share" />
            </button>
            <button
              type="button"
              className="round"
              aria-pressed={star}
              aria-label={t('note.star')}
              onClick={() => {
                setOwnStar(!star);
                void setStar(store, note, !star);
              }}
            >
              <Icon name="star" />
            </button>
            <button
              type="button"
              className="round"
              aria-label={t('common.delete')}
              onClick={() => void remove()}
            >
              <Icon name="trash" />
            </button>
          </>
        )}
      </Bar>
      <div className="a-main" data-page ref={page}>
        <article ref={sheet}>
          <h1
            className="n-title"
            data-value={title || t('note.title')}
            data-empty={title ? undefined : ''}
          >
            <textarea
              ref={titleBox}
              rows={1}
              maxLength={longestTitle}
              value={title}
              placeholder={t('note.title')}
              aria-label={t('note.title')}
              enterKeyHint="next"
              onChange={(event) => {
                const value = event.target.value.replace(/\s*\n\s*/g, ' ');
                titleNow.current = value;
                setTitle(value);
                touch();
              }}
              onBlur={() => void save()}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                editor?.commands.focus('start');
              }}
            />
          </h1>
          <EditorContent editor={editor} />
          {editor && <Handle editor={editor} page={sheet} />}
          {/* The rest of the sheet is paper too. */}
          <div
            className="n-rest"
            aria-hidden="true"
            onClick={() => {
              if (!editor) return;
              goToEnd(editor);
              editor.commands.focus();
            }}
          />
        </article>
        <aside>
          {editor && <Outline editor={editor} />}
          {near.length > 0 && <Beside title={t('note.mentioned')} notes={near} />}
          {others.notes.length > 0 && (
            <Beside
              isWide
              title={t(others.isSame ? 'note.same' : 'note.last')}
              notes={others.notes}
            />
          )}
          {note && (
            <p className="n-changed">
              <span>{t('note.changed', { when: words.moment(note.changed) })}</span>
              {client && (
                <button
                  type="button"
                  onClick={() =>
                    show((sheet) => (
                      <VersionsSheet
                        {...sheet}
                        note={note}
                        onPick={(draft) => {
                          const before = read();
                          const change = (next: Draft) => {
                            take(next);
                            touch();
                            void save();
                          };
                          change(draft);
                          toast(t('versions.back'), { onUndo: () => change(before) });
                        }}
                      />
                    ))
                  }
                >
                  {t('versions.title')}
                </button>
              )}
            </p>
          )}
          <SyncNote />
        </aside>
      </div>
      {editor && (
        <SuggestMenu
          editor={editor}
          makes={{
            photo: () => makes.current?.photo(),
            table: () => makes.current?.table(),
            everything: () => makes.current?.everything(),
            note: (name) => makes.current?.note(name),
            put: (thing) => makes.current?.put(thing),
          }}
          onKey={onKey}
          without={note?.id}
        />
      )}
      {editor && (
        <Tools
          editor={editor}
          onSpeak={() => {
            if (!hasWritten.current) goToEnd(editor);
            hasWritten.current = true;
            setWriting(true);
          }}
        />
      )}
      <input
        ref={files}
        type="file"
        accept="image/*,.heic"
        multiple
        hidden
        onChange={(event) => {
          asks.current.files([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
    </div>
  );
}

function Beside({
  title,
  notes,
  isWide,
}: {
  title: string;
  notes: readonly Note[];
  /** Only where there is room for it beside the words. */
  isWide?: boolean;
}) {
  const words = useWords();
  return (
    <section data-wide={isWide ? '' : undefined}>
      <h2 className="t-heading">{title}</h2>
      <ul>
        {notes.map(({ id, title, changed }) => (
          <li key={id}>
            <Link to="/$noteId" params={{ noteId: id }}>
              <b>{title}</b>
              <small>{words.when(changed)}</small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Bar({
  title,
  back,
  onBack,
  children,
}: {
  title: string;
  back: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const read = () => {
      const heading = document.querySelector('.n-title')?.getBoundingClientRect();
      setScrolled(Boolean(heading && heading.bottom < bar.current!.offsetHeight));
    };
    read();
    addEventListener('scroll', read, { passive: true });
    return () => removeEventListener('scroll', read);
  }, [title]);
  return (
    <div className="n-bar" ref={bar} data-scrolled={scrolled || undefined}>
      <button type="button" className="round" aria-label={back} onClick={onBack}>
        <Icon name="left" />
      </button>
      <b aria-hidden="true">
        <span>{title}</span>
      </b>
      {children}
    </div>
  );
}

/** A keyboard on a screen has no key for it. */
function Undo({ editor }: { editor: Editor }) {
  const t = useTranslations('common');
  const can = useEditorState({ editor, selector: ({ editor }) => undoDepth(editor.state) > 0 });
  if (!can) return null;
  return (
    <button
      type="button"
      className="n-undo"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        const settle = rowsOf(editor);
        editor.chain().undo().scrollIntoView().run();
        settle();
      }}
    >
      {t('undo')}
    </button>
  );
}

/** What the line below the cursor is. Everything here can also be typed as in Markdown. */
function Tools({ editor, onSpeak }: { editor: Editor; onSpeak: () => void }) {
  const t = useTranslations('tools');
  const say = useTranslations('voice');
  const voice = useSpeaking(editor, onSpeak);
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      kind: editor.isFocused ? kindAt(editor.state) : 'text',
      turns: canTurn(editor.state),
      bold: editor.isFocused && editor.isActive('bold'),
      list: editor.isFocused && editor.isActive('listItem') && !editor.isActive('taskItem'),
      numbers: editor.isActive('orderedList'),
      words:
        editor.isFocused &&
        editor.state.selection instanceof TextSelection &&
        !editor.state.selection.empty &&
        !editor.isActive('codeBlock'),
      boxes: editor.isFocused && editor.isActive('taskItem'),
      table: editor.isFocused && editor.isActive('table'),
      up: canMove(editor, -1),
      down: canMove(editor, 1),
    }),
  });
  const tools = [
    {
      ...{ key: 'bold', sign: <b>B</b>, on: on.bold },
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      ...{ key: 'list', sign: <Icon name="list" />, on: on.list },
      run: () =>
        on.numbers
          ? editor.chain().focus().toggleOrderedList().run()
          : editor.chain().focus().toggleBulletList().run(),
    },
    {
      ...{ key: 'boxes', sign: <Icon name="tasks" />, on: on.boxes },
      run: () => editor.chain().focus().toggleTaskList().run(),
    },
  ] as const;
  const change = (run: () => void) => () => {
    const settle = rowsOf(editor);
    run();
    settle();
  };
  const parts = [
    {
      key: 'row',
      less: () => removeRow(editor),
      more: () => editor.chain().focus().addRowAfter().run(),
    },
    {
      key: 'column',
      less: () => removeColumn(editor),
      more: () => editor.chain().focus().addColumnAfter().run(),
    },
  ] as const;
  // Beside the plus, in front of the page, which fades out above both of them.
  return createPortal(
    // The cursor stays in the words, and so does the keyboard of a phone.
    <div className="n-tools" onMouseDown={(event) => event.preventDefault()}>
      <Heard voice={voice} />
      <WordsBar editor={editor} isBusy={voice.isBusy} />
      {on.table && !on.words && !voice.isBusy && (
        <div className="n-strip" role="toolbar" aria-label={t('table')}>
          {parts.map(({ key, less, more }) => (
            <span key={key}>
              <button type="button" aria-label={t(`${key}.less`)} onClick={change(less)}>
                <Icon name="minus" />
              </button>
              <b>{t(`${key}.name`)}</b>
              <button type="button" aria-label={t(`${key}.more`)} onClick={change(more)}>
                <Icon name="plus" />
              </button>
            </span>
          ))}
        </div>
      )}
      {(on.list || on.boxes) && !on.words && !on.table && !voice.isBusy && (
        <div className="n-strip" role="toolbar" aria-label={t('move.name')}>
          <span>
            <button
              type="button"
              className="n-up"
              aria-label={t('move.up')}
              disabled={!on.up}
              onClick={() => moveLine(editor, -1)}
            >
              <Icon name="down" />
            </button>
            <b>{t('move.name')}</b>
            <button
              type="button"
              aria-label={t('move.down')}
              disabled={!on.down}
              onClick={() => moveLine(editor, 1)}
            >
              <Icon name="down" />
            </button>
          </span>
          {on.list && (
            <span>
              <button
                type="button"
                className="n-word"
                aria-pressed={on.numbers}
                onClick={change(() => {
                  const chain = editor.chain().focus();
                  (on.numbers ? chain.toggleBulletList() : chain.toggleOrderedList()).run();
                })}
              >
                {t('numbers')}
              </button>
            </span>
          )}
        </div>
      )}
      <div className="n-tools-bar" role="toolbar" aria-label={t('label')}>
        <KindPicker editor={editor} pressed={!/^(text|list|numbers|boxes)$/.test(on.kind)}>
          {() => <b>H</b>}
        </KindPicker>
        {tools.map(({ key, sign, on: isOn, run }) => (
          <button
            key={key}
            type="button"
            aria-label={t(key)}
            aria-pressed={isOn}
            // A cell holds nothing but a line of words.
            disabled={on.table && key !== 'bold'}
            onClick={change(run)}
          >
            {sign}
          </button>
        ))}
        {voice.able && (
          <button
            type="button"
            className="n-mic"
            aria-label={say(voice.isBusy ? 'stop' : 'listen')}
            data-on={voice.isBusy ? '' : undefined}
            onClick={() => (voice.isBusy ? voice.stop() : voice.start())}
          >
            <Icon name="mic" />
            <i aria-hidden="true" />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
