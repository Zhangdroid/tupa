import { createTranslator } from 'use-intl/core';
import en from '../../shared/messages/en.json';
import zhHans from '../../shared/messages/zh-Hans.json';
import { useLanguage } from '../preferences';
import { texts } from '../texts';

/** The iPhone app reads the same files, so each text is written and translated once. */
const messages = texts(en, zhHans, {
  'zh-Hant': () => import('../../shared/messages/zh-Hant.json'),
  ja: () => import('../../shared/messages/ja.json'),
  ko: () => import('../../shared/messages/ko.json'),
  fr: () => import('../../shared/messages/fr.json'),
  de: () => import('../../shared/messages/de.json'),
  es: () => import('../../shared/messages/es.json'),
});

function build(language: string, own: typeof en) {
  const t = createTranslator({ locale: language, messages: own });
  type Key = Parameters<typeof t>[0];
  type Values = Record<string, string | number>;
  const say = (key: Key, values: Values = {}) => t(key, values as never);
  /** The main words stand between asterisks, as `Words` of the controls reads them. */
  const strong = (key: Key, values: Values = {}) =>
    t.markup(key, { ...values, b: (words: string) => `*${words}*` } as never);
  /** Sentences follow each other without a space in Chinese and Japanese. */
  const gap = /^(zh|ja)/.test(language) ? '' : ' ';
  const { home, nav, kind, item, who, bin, upload, common, web, word } = own;
  return {
    gap,
    word,
    kind,
    back: web.back,
    close: web.close,
    undo: web.undo,
    title: home.headline,
    total: (count: number, size: string) => strong('home.total', { count, size }),
    /** The same for a card, where it is a line and not a sentence. */
    kept: (count: number, size?: string) =>
      (size ? say('home.total', { count, size }) : say('home.totalOnly', { count })).replace(
        /[.。]$/,
        '',
      ),
    /** Without files there is no size worth a word. */
    totalOnly: (count: number) => strong('home.totalOnly', { count }),
    onlyYou: (count: number) => strong('home.onlyYou', { count }),
    openTo: (names: string, count: number) =>
      strong('home.openTo', { names, count: count.toLocaleString(language) }),
    openToAll: (names: string, count: number) => strong('home.openToAll', { names, count }),
    andMore: (first: string, count: number) => say('home.more', { first, count }),
    /** The time stands between asterisks, because it leads to what changed. */
    lastChange: (when: string) => say('web.lastChange', { when: `*${when}*` }),
    noConnection: (when: string) => say('web.noConnection', { when }),
    justNow: common.justNow,
    kinds: nav.kinds,
    moreKinds: nav.more,
    access: nav.access,
    all: nav.all,
    who: who.title,
    anyone: nav.all,
    shared: nav.people,
    apps: nav.apps,
    search: nav.search,
    clear: item.clear,
    insideOf: (name: string) => say('web.insideOf', { name }),
    leave: web.leave,
    you: web.you,
    entries: (count: number) => say('item.entries', { count }),
    empty: home.empty,
    emptyHint: home.emptyBody,

    add: web.add,
    letGo: web.letGo,
    adding: (at: number, all: number) => strong('upload.adding', { at, all }),
    left: (size: string) => say('web.left', { size }),
    mayClose: web.mayClose,
    stayOpen: web.stayOpen,
    waitsOffline: (count: number) => strong('upload.offline', { count }),
    waitsHint: web.offlineBody,
    isFull: strong('upload.full'),
    fullHint: (count: number) => say('web.fullBody', { count }),
    binToo: upload.binToo,
    signedOut: upload.signedOut,
    addedToast: (added: number, known: number) =>
      !known
        ? say('upload.done', { count: added })
        : !added
          ? say('upload.known', { count: known })
          : say('upload.doneKnown', { added, known }),
    opensNew: (done: string, count: number, names: string) =>
      say('upload.opens', { done, count, names }),
    notAdded: (count: number) => strong('upload.failed', { count }),
    reason: {
      large: (size: string) => say('upload.large', { size }),
      unreadable: () => upload.unreadable,
      empty: () => upload.empty,
      refused: () => upload.refused,
    },
    skip: upload.skip,
    wasHere: (name: string) => say('upload.knownOne', { name }),
    justAdded: upload.fresh,

    toBin: bin.move,
    binHint: (isWhole: boolean, names: string) =>
      [isWhole && bin.whole, bin.apps, names && say('bin.readers', { names }), bin.back]
        .filter(Boolean)
        .join(gap),
    movedToBin: (name: string) => say('bin.moved', { name }),
    notMoved: bin.notMoved,
    bin: nav.bin,
    binLead: bin.body,
    binEmpty: bin.empty,
    binEmptyHint: bin.emptyBody,
    holdToEmpty: bin.holdAll,
    erasing: web.erasing,
    deletedOn: item.deleted,
    bringBack: bin.restore,
    isBack: (name: string) => say('bin.restored', { name }),
    opensAgain: (names: string) => say('bin.opensAgain', { names }),
    notBack: bin.notRestored,
    holdToErase: bin.hold,
    eraseHint: (isWhole: boolean) => (isWhole ? bin.eraseWhole : bin.erase),
    erased: bin.erased,
    notErased: bin.notErased,

    holdToEnd: who.hold,
    endsLinks: who.endsLinks,
    endsWhole: (name: string) => say('who.endsWhole', { name }),
    endsEverywhere: who.endsEverywhere,
    ended: (name: string) => say('who.ended', { name }),
    endedLink: who.endedLink,
    notEnded: who.failed,
    narrow: web.narrow,
    nobody: home.nobody,
    nobodyHint: home.nobodyBody,
    noApps: home.noApps,
    noAppsHint: home.noAppsBody,
    notFound: home.notFound,
    notFoundHint: home.notFoundBody,
    meant: (words: string, meant: string) => say('home.meant', { words, meant }),
    failed: home.failed,
    failedHint: home.failedBody,
    retry: home.retry,

    view: item.view,
    details: item.details,
    original: item.original,
    originalHint: item.originalBody,
    copy: item.copy,
    copied: item.copied,
    save: web.save,
    saveFile: web.saveFile,
    openFile: item.open,
    fileFailed: item.fileFailed,
    loading: web.loading,
    done: web.done,
    openIn: (app: string) => say('web.openIn', { app }),
    inside: item.inside,
    showInside: item.showInside,
    kindOf: item.kind,
    refiled: (name: string, kind: string) => say('item.moved', { name, kind }),
    refiledOpens: (name: string, kind: string, names: string) =>
      say('item.movedOpens', { name, kind, names }),
    refiledCloses: (name: string, kind: string, names: string) =>
      say('item.movedCloses', { name, kind, names }),
    notRefiled: item.notMoved,
    nameOf: word.name,
    renamed: (old: string, name: string) => say('item.renamed', { old, name }),
    notRenamed: item.notRenamed,
    share: item.share,
    largest: web.largest,
    latest: web.latest,
    state: item.state,
    where: item.where,
    added: item.added,
    changed: item.changed,
    versions: item.versions,
    versionCount: (count: string) => say('web.versions', { count }),
    size: item.size,
    folder: item.folder,
    isPrivate: who.private,
    isPrivateButAssistant: who.privateButAssistant,
    can: { edit: who.edit, view: who.view, suggest: who.suggest, fields: who.part },
    only: (fields: string) => say('who.fields', { fields }),
    until: (day: string) => say('who.until', { day }),
    notYet: who.waiting,
    token: who.token,
    link: who.link,
    assistant: who.assistant,
    assistantHint: (host: string) => say('who.assistantBody', { host }),
    yes: common.yes,
    no: common.no,

    entrance: web.entrance,
    entranceHint: web.entranceHint,
    tripDay: (day: number, of: number) => say('web.tripDay', { day, of }),
  };
}
export type DataMessages = ReturnType<typeof build>;

/** Each is built once, so that what is made from it stays the same object between two renders. */
const built = new Map<typeof en, DataMessages>();
export function useDataMessages(): DataMessages {
  const language = useLanguage();
  const own = messages(language);
  let ready = built.get(own);
  // English stands in for a language that could not be fetched, also in its plurals.
  if (!ready) built.set(own, (ready = build(own === en ? 'en' : language, own)));
  return ready;
}
