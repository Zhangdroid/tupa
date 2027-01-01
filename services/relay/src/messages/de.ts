import type { Messages } from './en';

const de: Messages = {
  tab: 'Dein Tupa verbinden',
  title: 'Wo ist *dein Tupa*?',
  intro:
    'Als Nächstes öffnet sich dein eigener Server. Dort meldest du dich an und wählst, was ChatGPT sehen darf.',
  address: 'Adresse deines Servers',
  next: 'Weiter',
  looking: 'Wird gesucht',
  found: 'Gefunden',
  passes: 'Was ChatGPT liest oder speichert, läuft über mcp.tupa.one. Hier bleibt nichts davon.',
  privacy: 'Datenschutz',
  install: 'Ich habe noch keinen Server',
  cancel: 'Abbrechen',
  offline: 'Keine Verbindung. Versuch es noch einmal.',
  problems: {
    empty: () => 'Gib die Adresse deines Servers ein.',
    invalid: () => 'Das ist keine Adresse eines Servers.',
    insecure: () => 'Die Adresse muss mit https beginnen.',
    private: () => 'ChatGPT erreicht nur öffentliche Adressen, keine im Heimnetz.',
    silent: (host) => `${host} antwortet nicht.`,
    other: (host) => `Unter ${host} gibt es kein Tupa.`,
    closed: (host) => `${host} lässt noch keine Assistenten zu. Siehe tupa.one/docs/ai.`,
    limited: () => 'Zu viele Versuche. Versuch es in einer Minute noch einmal.',
    expired: () => 'Das hat zu lange gedauert. Fang in ChatGPT noch einmal an.',
  },
  start: 'Fang in ChatGPT an',
  startHint:
    'Such dort unter den Plugins nach Tupa und wähle Verbinden. Dann kommst du wieder hierher.',
  over: 'Diese Anfrage gilt nicht mehr',
  overHint: 'Es wurde nichts verbunden. Geh zurück zu ChatGPT und wähle noch einmal Verbinden.',
};
export default de;
