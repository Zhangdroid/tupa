import shared from '../../shared/messages/de.json';
import { serverText } from '../server/text';
import type { Messages } from './en';

const messages: Messages = {
  greetings: {
    morning: (name) => `Guten Morgen, ${name}`,
    afternoon: (name) => `Guten Tag, ${name}`,
    evening: (name) => `Guten Abend, ${name}`,
  },
  pictures: {
    arch: 'Zeichnung, Bogen',
    tower: 'Zeichnung, Turm',
    bridge: 'Zeichnung, Brücke',
    mountain: 'Zeichnung, Berg',
    coast: 'Zeichnung, Küste',
    city: 'Zeichnung, Stadt',
  },
  settings: 'Einstellungen',
  done: 'Fertig',
  tools: 'Tupa anders nutzen',
  assistant: shared.connect.title,
  assistantHint: shared.connect.hint,
  showAddress: 'Adresse zeigen',
  assistantSteps: shared.connect.steps,
  copy: 'Kopieren',
  copied: 'Kopiert',
  apps: 'Deine Apps',
  noApps: 'Noch keine Apps',
  noAppsHint: 'Apps, die du zu diesem Server hinzufügst, erscheinen hier.',
  phone: 'Tupa auf dem Handy nutzen',
  phoneHint: 'Scanne einen Code mit der Kamera. Ohne Adresse und Passwort.',
  showCode: 'Code zeigen',
  scan: 'Mit dem Handy scannen',
  scanHint: 'Nimm die Kamera oder „Code scannen“ in einer Tupa-App.',
  phoneAway: 'Diese Adresse gilt nur auf diesem Computer. Dein Handy kann sie noch nicht öffnen.',
  phoneAwayHow: 'So erreicht dein Handy Tupa',
  codeLabel: 'Code, der ein anderes Gerät anmeldet',
  codeSecret: 'Er gilt einmal und drei Minuten lang. Gib ihn nicht weiter.',
  codeExpired: 'Dieser Code ist abgelaufen.',
  newCode: 'Neuen Code erstellen',
  codeFailed: 'Der Code ließ sich nicht erstellen. Prüf deine Verbindung.',
  paired: (device) => `${device} ist angemeldet`,
  aDevice: 'Dein Gerät',
  server: serverText(shared.server),
  sandbox: 'Testserver',
  sandboxHint: 'Löscht Konto, Einträge und Dateien und beginnt die Einrichtung von vorn.',
  erase: 'Halten, um alles zu löschen',
  eraseFailed: 'Es ließ sich nicht alles löschen. Versuch es noch mal.',

  progress: (step, of) => `Schritt ${step} von ${of}`,

  setupTitle: 'Dieser Server gehört dir',
  setupIntro: 'Leg dein Konto an. Alles, was du sicherst, bleibt auf diesem Server.',
  setupPasskey:
    'Leg dein Konto an. Mit einem Passkey meldest du dich per Fingerabdruck, Gesicht oder Displaysperre an und musst dir kein Passwort merken.',
  createWithPasskey: 'Mit Passkey weiter',
  usePassword: 'Lieber ein Passwort',
  usePasskey: 'Lieber ein Passkey',
  passkeyNotMade: 'Der Passkey wurde nicht erstellt. Versuch es noch mal oder nimm ein Passwort.',
  codesTitle: 'Halt dir einen Weg zurück offen',
  codesIntro:
    'Falls du deinen Passkey verlierst, gilt jeder dieser Codes für eine Anmeldung. Sie werden nicht noch mal gezeigt.',
  name: 'Dein Name',
  needName: 'Gib deinen Namen ein.',
  email: 'E-Mail',
  password: 'Passwort (mindestens 8 Zeichen)',
  showPassword: 'Passwort zeigen',
  needEmail: 'Gib deine E-Mail-Adresse ein.',
  needPassword: 'Nimm mindestens 8 Zeichen.',
  create: 'Konto anlegen',
  creating: 'Konto wird angelegt',
  created: 'Alles deins',
  linkExpired: 'Dieser Link ist abgelaufen. Hol dir unten einen neuen.',
  setupFailed: 'Etwas ist schiefgegangen. Versuch es noch mal.',
  unreachable: 'Server nicht erreichbar. Prüf deine Verbindung.',

  passkeyTitle: 'Anmelden ohne Tippen',
  passkeyIntro:
    'Ein Passkey nutzt Fingerabdruck, Gesicht oder Displaysperre. Dein Passwort gilt weiter.',
  addPasskey: 'Passkey hinzufügen',
  addingPasskey: 'Warte auf dein Gerät',
  addedPasskey: 'Passkey hinzugefügt',
  passkeyFailed: 'Der Passkey wurde nicht hinzugefügt. Versuch es noch mal oder mach es später.',
  later: 'Nicht jetzt',

  phoneTitle: 'Nimm dein Handy dazu',
  finish: 'Zu meinen Apps',

  linkTitle: 'Öffne deinen Einrichtungslink',
  linkIntro:
    'Dieser Server gehört noch niemandem. Ein einmaliger Link beweist, dass er deiner ist.',
  linkAgent: 'Wenn ein KI-Agent den Server installiert hat, bitte ihn:',
  linkRequest: 'Gib mir einen neuen Einrichtungslink für Tupa.',
  linkCommand: 'Oder führ das dort aus, wo du ihn installiert hast:',
  ownedTitle: 'Dieser Server gehört schon jemandem',
  ownedIntro: 'Die Einrichtung ist fertig. Melde dich an, um weiterzumachen.',
  signIn: 'Anmelden',

  joinTitle: (label) => `Bei *${label}* mitmachen`,
  joinIntro: (name, view) =>
    view
      ? `${name} lädt dich zum Mitlesen ein. Du siehst alles, kannst aber nichts ändern.`
      : `${name} lädt dich zum gemeinsamen Planen ein. Ihr seht dieselben Pläne und könnt sie beide ändern.`,
  joinSomeone: 'Jemand',
  joinAccount:
    ' Leg ein Konto an, um mitzumachen. Es behält, was du hinzufügst, und öffnet die anderen Apps auf diesem Server.',
  joinAs: (name) => `Du bist als ${name} angemeldet.`,
  joinButton: 'Mitmachen',
  joining: 'Einen Moment',
  joined: 'Du bist dabei',
  joinHaveAccount: 'Ich habe hier ein Konto',
  joinNewAccount: 'Ich bin neu hier',
  joinSignInOnly: 'Diese Einladung ist für Leute mit einem Konto auf diesem Server.',
  joinTaken: 'Zu dieser E-Mail gibt es hier ein Konto. Melde dich an, um mitzumachen.',
  joinInApp: 'In der App öffnen',
  joinInvalid: 'Diese Einladung gilt nicht mehr',
  joinInvalidHint: 'Sie ist abgelaufen oder wurde zurückgezogen. Bitte um einen neuen Link.',

  pairTitle: 'Tupa *auf diesem Handy* nutzen',
  pairIntro: (name, server) =>
    `Melde dich als ${name} auf ${server} an. Es öffnet sich in diesem Browser.`,
  pairInstead: (name) => `Dabei wird ${name} in diesem Browser abgemeldet.`,
  pairButton: 'Hier anmelden',
  pairing: 'Anmeldung läuft',
  pairEnded: 'Dieser Code gilt nicht mehr',
  pairEndedHint:
    'Ein Code funktioniert einmal, drei Minuten lang. Erstelle auf deinem Computer einen neuen.',

  tryAgain: 'Noch mal versuchen',
  connectChecking: 'Anfrage wird geprüft',
  connectInvalid: 'Diese Anfrage ist ungültig',
  connectInvalidHint: 'Es wurde nichts geteilt. Geh zurück zum Assistenten und verbinde neu.',
  connectOffline: 'Der Server antwortet nicht',
  connectTitle: (name) => `${name} verbinden?`,
  connectIntro: 'Nur was du hier auswählst, sonst nichts.',
  connectSendsTo: 'Zugriff geht an',
  connectUnverified:
    'Der Name kommt vom Assistenten und ist nicht geprüft. Mach nur weiter, wenn du diese Adresse kennst.',
  connectLocal:
    'Ein Programm auf diesem Gerät fragt an, und das könnte jedes. Mach nur weiter, wenn du es gestartet hast.',
  connectStarted: 'Ich habe das gerade gestartet',
  connectConfirmStart: 'Bestätige, dass du diese Verbindung gestartet hast.',
  connectTrip: 'In Trip erlaubt',
  connectTripModes: shared.connect.modes,
  connectTripHint:
    'Vor dem Sichern soll dir eine Liste gezeigt und nachgefragt werden. Du kannst alles auf einmal zurücknehmen.',
  connectMayRead: 'Außerhalb von Trip lesbar',
  connectRestModes: { none: 'Nichts', all: 'Alles' },
  connectAll:
    'Kalender, Aufgaben, Notizen, Personen, Fotos, Nachrichten und Fitness, auch was später dazukommt. Die Suche nach Bedeutung ist dabei.',
  connectChoose: 'Wähl aus, was in Trip erlaubt ist oder was sonst gelesen werden darf.',
  connectWindows: 'Tippe auf ein Fenster, um es zu öffnen.',
  topics: shared.topics,
  connectMemory: 'Suche nach Bedeutung',
  connectMemoryHint:
    'Nutzt auch Fakten und Texte, die Tupa in den gewählten Einträgen gefunden hat.',
  connectFor: 'Wie lange',
  connectDurations: { '30': '30 Tage', '90': '90 Tage', '365': '1 Jahr', always: 'Immer' },
  connectEnd: shared.connect.end,
  connectAllow: 'Erlauben',
  connectAllowing: 'Wird verbunden',
  connectAllowed: 'Verbunden',
  connectDeny: 'Nicht erlauben',
  connectedTitle: (name) => `*${name}* ist verbunden`,
  connectedWeb: (name) => `Es geht zurück zu ${name}.`,
  connectedLocal: (name) =>
    `Geh zurück zu ${name}, um weiterzumachen. Hier öffnet sich gleich eine eigene Seite von ${name}, die du schließen kannst.`,
};

export default messages;
