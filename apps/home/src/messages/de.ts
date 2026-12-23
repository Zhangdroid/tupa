import type { Messages } from './en';

const messages: Messages = {
  greetings: {
    morning: (name) => `Guten Morgen, ${name}`,
    afternoon: (name) => `Guten Tag, ${name}`,
    evening: (name) => `Guten Abend, ${name}`,
  },
  settings: 'Einstellungen',
  done: 'Fertig',
  tools: 'Tupa anders nutzen',
  assistant: 'ChatGPT oder Claude verbinden',
  assistantHint: 'Nur was du auswählst, sonst nichts.',
  showAddress: 'Adresse zeigen',
  assistantSteps:
    'Öffne in ChatGPT die Plugins, tippe auf + und füge einen eigenen MCP-Server hinzu. Öffne in Claude die Konnektoren und füge einen eigenen Konnektor hinzu. Setz dort diese Adresse ein. Danach kommst du hierher zurück und wählst, was erlaubt ist.',
  copy: 'Kopieren',
  copied: 'Kopiert',
  apps: 'Deine Apps',
  noApps: 'Noch keine Apps',
  noAppsHint: 'Apps, die du zu diesem Server hinzufügst, erscheinen hier.',
  phone: 'Tupa auf dem Handy nutzen',
  phoneHint: 'Scanne einen Code, um dich anzumelden. Ohne Adresse und Passwort.',
  showCode: 'Code zeigen',
  scan: 'Mit einer Tupa-App scannen',
  scanHint: 'Tippe in einer Tupa-App beim Anmelden auf „Code scannen“.',
  codeLabel: 'Code, der ein anderes Gerät anmeldet',
  codeSecret: 'Er gilt einmal und drei Minuten lang. Gib ihn nicht weiter.',
  codeExpired: 'Dieser Code ist abgelaufen.',
  newCode: 'Neuen Code erstellen',
  codeFailed: 'Der Code ließ sich nicht erstellen. Prüf deine Verbindung.',
  paired: (device) => `${device} ist angemeldet`,
  aDevice: 'Dein Gerät',
  server: {
    title: 'Dein Server',
    well: (room) => `Alles läuft. Noch ${room} frei für dich.`,
    issues: {
      files_unavailable: {
        title: 'Manche Dateien lassen sich nicht öffnen',
        advice:
          'Der Server kann seinen Dateispeicher nicht lesen. Prüfe, ob Festplatte oder Speicherdienst verbunden sind, und starte Tupa neu.',
      },
      disk_low: {
        title: 'Die Festplatte ist fast voll',
        advice:
          'Schaffe Platz auf der Festplatte des Servers oder zieh mit Tupa auf eine größere um.',
      },
      account_low: {
        title: 'Dein Speicherplatz ist fast voll',
        advice: 'Lösche Dateien, die du nicht mehr brauchst. Auch der Papierkorb belegt Platz.',
      },
      records_low: {
        title: 'Die Datenbank ist fast voll',
        advice:
          'Ist der Gratis-Tarif ausgeschöpft, lässt sich nichts Neues speichern. Wechsle vorher zum bezahlten Tarif.',
      },
    },
    openData: 'Deine Daten öffnen',
    runs: 'Wo er läuft',
    places: { local: 'Auf deinem eigenen Gerät', cloudflare: 'Cloudflare', aws: 'AWS' },
    disk: 'Festplatte',
    free: (free, total) => `${free} von ${total} frei`,
    yourFiles: 'Deine Dateien',
    used: (used, total) => `${used} von ${total} belegt`,
    allFiles: 'Alle Dateien auf dem Server',
    records: 'Datenbank',
    keptIn: (size, name) => `${size} in ${name}`,
    included: (size) => `Im Gratis-Tarif enthalten: ${size}`,
    connected: 'Verbunden',
    canConnect: 'Kann verbunden werden',
    services: {
      photos: 'Fotos von Orten',
      places: 'Ortssuche',
      weather: 'Wetter',
      landmarks: 'Sehenswürdigkeiten',
      rates: 'Wechselkurse',
      flights: 'Flüge',
      model: 'KI für kurze Sätze',
      assistants: 'ChatGPT und Claude',
    },
    missing: (names) =>
      `Nicht eingerichtet: ${names}. Der KI-Agent, der Tupa installiert hat, kann das ergänzen.`,
  },
  sandbox: 'Testserver',
  sandboxHint: 'Löscht Konto, Einträge und Dateien und beginnt die Einrichtung von vorn.',
  erase: 'Halten, um alles zu löschen',
  eraseFailed: 'Es ließ sich nicht alles löschen. Versuch es noch mal.',
  demo: 'Demo',
  demoTitle: 'Du siehst eine Demo',
  demoHint: 'Alles hier ist erfunden. Deine Änderungen bleiben in diesem Browser.',
  demoOwn: 'Eigenen Server holen',
  demoAgain: 'Nimmt deine Änderungen in allen Apps zurück und holt die Beispiele wieder.',
  demoHold: 'Halten für Neustart',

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

  pairTitle: 'Scanne das in Tupa',
  pairIntro:
    'Öffne eine Tupa-App auf diesem Handy, tippe auf „Code scannen“ und richte es noch mal auf den Code.',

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
  connectTripModes: { none: 'Nichts', read: 'Lesen', write: 'Ändern' },
  connectTripHint:
    'Vor dem Sichern soll dir eine Liste gezeigt und nachgefragt werden. Du kannst alles auf einmal zurücknehmen.',
  connectMayRead: 'Außerhalb von Trip lesbar',
  connectRestModes: { none: 'Nichts', all: 'Alles', some: 'Auswahl' },
  connectAll:
    'Kalender, Aufgaben, Notizen, Personen, Fotos, Nachrichten und Fitness, auch was später dazukommt. Die Suche nach Bedeutung ist dabei.',
  connectChoose: 'Wähl aus, was in Trip erlaubt ist oder was sonst gelesen werden darf.',
  connectChooseSome: 'Wähl unten mindestens eins aus.',
  topics: {
    plans: { title: 'Kalender', detail: 'Termine, Buchungen, Orte, ältere Reisen' },
    tasks: { title: 'Aufgaben', detail: 'Aufgaben, Erinnerungen' },
    notes: { title: 'Notizen und Lektüre', detail: 'Notizen, Dokumente, Lesezeichen, Bücher' },
    people: { title: 'Personen', detail: 'Personen, Organisationen, Kontakte' },
    media: { title: 'Fotos und Aufnahmen', detail: 'Angaben zu Fotos, Videos, Ton' },
    messages: { title: 'Nachrichten', detail: 'E-Mails, Unterhaltungen, Nachrichten' },
    fitness: { title: 'Fitness', detail: 'Trainings, Übungen' },
  },
  connectMemory: 'Suche nach Bedeutung',
  connectMemoryHint:
    'Nutzt auch Fakten und Texte, die Tupa in den gewählten Einträgen gefunden hat.',
  connectFor: 'Wie lange',
  connectDurations: { '30': '30 Tage', '90': '90 Tage', '365': '1 Jahr', always: 'Immer' },
  connectEnd: 'Du kannst es jederzeit in den Einstellungen beenden.',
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
