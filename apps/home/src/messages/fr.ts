import type { Messages } from './en';

const messages: Messages = {
  greetings: {
    morning: (name) => `Bonjour ${name}`,
    afternoon: (name) => `Bon après-midi ${name}`,
    evening: (name) => `Bonsoir ${name}`,
  },
  settings: 'Réglages',
  done: 'Terminé',
  tools: 'D’autres façons d’utiliser Tupa',
  assistant: 'Connecter ChatGPT ou Claude',
  assistantHint: 'Il n’a accès qu’à ce que vous choisissez, rien d’autre.',
  showAddress: 'Voir l’adresse',
  assistantSteps:
    'Dans ChatGPT, ouvrez Plugins, appuyez sur + et ajoutez un serveur MCP personnalisé. Dans Claude, ouvrez Connecteurs et ajoutez un connecteur personnalisé. Collez-y cette adresse. Vous reviendrez ici pour choisir ce qu’il peut faire.',
  copy: 'Copier',
  copied: 'Copié',
  apps: 'Vos apps',
  noApps: 'Aucune app pour l’instant',
  noAppsHint: 'Les apps que vous ajoutez à ce serveur apparaissent ici.',
  phone: 'Utiliser Tupa sur votre téléphone',
  phoneHint: 'Scannez un code avec l’appareil photo. Ni adresse ni mot de passe à saisir.',
  showCode: 'Voir le code',
  scan: 'Scannez avec votre téléphone',
  scanHint: 'Utilisez l’appareil photo, ou « Scanner un code » dans une app Tupa.',
  phoneAway:
    'Cette adresse ne marche que sur cet ordinateur. Votre téléphone ne peut pas encore l’ouvrir.',
  phoneAwayHow: 'Accéder à Tupa depuis votre téléphone',
  codeLabel: 'Code qui connecte un autre appareil',
  codeSecret: 'Il sert une fois, pendant trois minutes. Ne le partagez pas.',
  codeExpired: 'Ce code a expiré.',
  newCode: 'Créer un nouveau code',
  codeFailed: 'Impossible de créer un code. Vérifiez votre connexion.',
  paired: (device) => `${device} : connexion réussie`,
  aDevice: 'Votre appareil',
  server: {
    title: 'Votre serveur',
    well: (room) => `Tout fonctionne. Il reste ${room}.`,
    issues: {
      files_unavailable: {
        title: 'Certains fichiers ne s’ouvrent pas',
        advice:
          'Le serveur ne peut pas lire ses fichiers. Vérifiez que son disque ou son service de stockage est connecté, puis redémarrez Tupa.',
      },
      disk_low: {
        title: 'Le disque est presque plein',
        advice:
          'Libérez de la place sur le disque du serveur, ou déplacez Tupa sur un disque plus grand.',
      },
      account_low: {
        title: 'Votre espace est presque plein',
        advice:
          'Effacez les fichiers dont vous n’avez plus besoin. Ceux de la corbeille prennent encore de la place.',
      },
      records_low: {
        title: 'La base de données est presque pleine',
        advice:
          'Une fois l’offre gratuite épuisée, plus rien ne peut être enregistré. Passez à l’offre payante avant.',
      },
    },
    openData: 'Ouvrir vos données',
    runs: 'Où il tourne',
    places: { local: 'Une machine à vous', cloudflare: 'Cloudflare', aws: 'AWS' },
    disk: 'Disque',
    free: (free, total) => `${free} libres sur ${total}`,
    yourFiles: 'Vos fichiers',
    used: (used, total) => `${used} utilisés sur ${total}`,
    allFiles: 'Tous les fichiers du serveur',
    records: 'Base de données',
    keptIn: (size, name) => `${size} dans ${name}`,
    included: (size) => `L’offre gratuite couvre ${size}`,
    connected: 'Connecté',
    canConnect: 'Prêt à être connecté',
    services: {
      photos: 'Photos de lieux',
      places: 'Recherche de lieux',
      weather: 'Météo',
      landmarks: 'Sites à voir',
      rates: 'Taux de change',
      flights: 'Vols',
      model: 'IA pour les phrases courtes',
      assistants: 'ChatGPT et Claude',
    },
    missing: (names) =>
      `Pas encore configuré : ${names}. L’agent IA qui a installé Tupa peut s’en charger.`,
  },
  sandbox: 'Serveur de test',
  sandboxHint: 'Efface le compte, les données et les fichiers, puis relance la configuration.',
  erase: 'Maintenir pour tout effacer',
  eraseFailed: 'Tout n’a pas pu être effacé. Réessayez.',
  demo: 'Démo',
  demoTitle: 'Vous regardez une démo',
  demoHint: 'Tout est inventé ici. Vos changements restent dans ce navigateur.',
  demoOwn: 'Avoir le vôtre',
  demoAgain: 'Retire vos changements dans toutes les apps et rétablit les exemples.',
  demoHold: 'Maintenir pour recommencer',

  progress: (step, of) => `Étape ${step} sur ${of}`,

  setupTitle: 'Ce serveur est à vous',
  setupIntro: 'Créez le compte du propriétaire. Tout ce que vous enregistrez reste sur ce serveur.',
  setupPasskey:
    'Créez le compte du propriétaire. Une clé d’accès vous connecte avec votre empreinte, votre visage ou le verrouillage de l’écran, sans mot de passe à retenir.',
  createWithPasskey: 'Continuer avec une clé d’accès',
  usePassword: 'Utiliser un mot de passe',
  usePasskey: 'Utiliser une clé d’accès',
  passkeyNotMade: 'La clé d’accès n’a pas été créée. Réessayez ou utilisez un mot de passe.',
  codesTitle: 'Gardez un moyen de revenir',
  codesIntro:
    'Si vous perdez votre clé d’accès, chacun de ces codes permet une connexion. Ils ne seront plus affichés.',
  name: 'Votre nom',
  needName: 'Saisissez votre nom.',
  email: 'E-mail',
  password: 'Mot de passe (8 caractères ou plus)',
  showPassword: 'Afficher le mot de passe',
  needEmail: 'Saisissez votre adresse e-mail.',
  needPassword: 'Utilisez au moins 8 caractères.',
  create: 'Créer le compte',
  creating: 'Création du compte',
  created: 'C’est à vous',
  linkExpired: 'Ce lien a expiré. Demandez-en un nouveau ci-dessous.',
  setupFailed: 'Un problème est survenu. Réessayez.',
  unreachable: 'Serveur injoignable. Vérifiez votre connexion.',

  passkeyTitle: 'Se connecter sans rien saisir',
  passkeyIntro:
    'Une clé d’accès utilise votre empreinte, votre visage ou le verrouillage de l’écran. Votre mot de passe reste valable.',
  addPasskey: 'Ajouter une clé d’accès',
  addingPasskey: 'En attente de votre appareil',
  addedPasskey: 'Clé d’accès ajoutée',
  passkeyFailed: 'La clé d’accès n’a pas été ajoutée. Réessayez ou ajoutez-la plus tard.',
  later: 'Plus tard',

  phoneTitle: 'Votre téléphone aussi',
  finish: 'Voir mes apps',

  linkTitle: 'Ouvrez votre lien de configuration',
  linkIntro:
    'Ce serveur n’a pas encore de propriétaire. Un lien à usage unique prouve qu’il est à vous.',
  linkAgent: 'Si un agent IA a installé le serveur, demandez-lui :',
  linkRequest: 'Donne-moi un nouveau lien de configuration Tupa.',
  linkCommand: 'Ou exécutez ceci là où vous l’avez installé :',
  ownedTitle: 'Ce serveur a un propriétaire',
  ownedIntro: 'La configuration est terminée. Connectez-vous pour continuer.',
  signIn: 'Se connecter',

  joinTitle: (label) => `Rejoindre *${label}*`,
  joinIntro: (name, view) =>
    view
      ? `${name} vous invite à suivre ce qui se prépare. Vous pouvez tout voir, mais rien modifier.`
      : `${name} vous invite à tout préparer ensemble. Vous voyez le même programme et pouvez tous les deux le modifier.`,
  joinSomeone: 'Quelqu’un',
  joinAccount:
    ' Créez un compte pour participer. Il garde ce que vous ajoutez et ouvre les autres apps de ce serveur.',
  joinAs: (name) => `Compte connecté : ${name}.`,
  joinButton: 'Rejoindre',
  joining: 'Un instant',
  joined: 'C’est fait',
  joinHaveAccount: 'J’ai un compte ici',
  joinNewAccount: 'C’est ma première fois',
  joinSignInOnly: 'Cette invitation est réservée aux personnes qui ont un compte sur ce serveur.',
  joinTaken: 'Cet e-mail a déjà un compte ici. Connectez-vous pour participer.',
  joinInApp: 'Ouvrir dans l’app',
  joinInvalid: 'Cette invitation n’est plus valable',
  joinInvalidHint: 'Elle a peut-être expiré ou été retirée. Demandez un nouveau lien.',

  pairTitle: 'Utiliser Tupa *sur ce téléphone*',
  pairIntro: (name, server) =>
    `Connectez-vous en tant que ${name} sur ${server}. Tupa s’ouvre dans ce navigateur.`,
  pairInstead: (name) => `Cela déconnecte ${name} dans ce navigateur.`,
  pairButton: 'Se connecter ici',
  pairing: 'Connexion en cours',
  pairEnded: 'Ce code n’est plus valable',
  pairEndedHint:
    'Un code marche une seule fois, pendant trois minutes. Créez-en un autre sur votre ordinateur.',

  tryAgain: 'Réessayer',
  connectChecking: 'Vérification de la demande',
  connectInvalid: 'Cette demande n’est pas valable',
  connectInvalidHint: 'Rien n’a été partagé. Retournez à l’assistant et recommencez.',
  connectOffline: 'Le serveur ne répond pas',
  connectTitle: (name) => `Connecter ${name} ?`,
  connectIntro: 'Il n’a accès qu’à ce que vous choisissez ici, rien d’autre.',
  connectSendsTo: 'L’accès est donné à',
  connectUnverified:
    'Le nom vient de l’assistant et n’est pas vérifié. Continuez seulement si vous connaissez cette adresse.',
  connectLocal:
    'Un programme de cet appareil fait la demande, et n’importe lequel le pourrait. Continuez seulement si elle vient de vous.',
  connectStarted: 'Je viens de lancer cette connexion',
  connectConfirmStart: 'Confirmez que cette connexion vient de vous.',
  connectTrip: 'Ce qu’il peut faire dans Trip',
  connectTripModes: { none: 'Rien', read: 'Lire', write: 'Modifier' },
  connectTripHint:
    'Il a pour consigne de vous montrer une liste et de demander avant d’enregistrer. Vous pouvez tout annuler d’un coup.',
  connectMayRead: 'Hors de Trip, il peut lire',
  connectRestModes: { none: 'Rien', all: 'Tout', some: 'Au choix' },
  connectAll:
    'Calendrier, tâches, notes, personnes, photos, messages et sport, y compris ce que vous ajouterez. Il peut y chercher par le sens.',
  connectChoose: 'Choisissez ce qu’il peut faire dans Trip ou ce qu’il peut lire d’autre.',
  connectChooseSome: 'Choisissez au moins un élément ci-dessous.',
  topics: {
    plans: { title: 'Calendrier', detail: 'Événements, réservations, lieux, anciens voyages' },
    tasks: { title: 'Tâches', detail: 'Tâches, rappels' },
    notes: { title: 'Notes et lecture', detail: 'Notes, documents, favoris, livres' },
    people: { title: 'Personnes', detail: 'Personnes, organisations, contacts' },
    media: { title: 'Photos et enregistrements', detail: 'Infos des photos, vidéos et sons' },
    messages: { title: 'Messages', detail: 'E-mails, conversations, messages' },
    fitness: { title: 'Sport', detail: 'Séances, exercices' },
  },
  connectMemory: 'Recherche par le sens',
  connectMemoryHint:
    'Utilise aussi les faits et les textes que Tupa a trouvés dans les données choisies.',
  connectFor: 'Pour combien de temps',
  connectDurations: { '30': '30 jours', '90': '90 jours', '365': 'Un an', always: 'Sans fin' },
  connectEnd: 'Vous pouvez y mettre fin à tout moment dans les réglages.',
  connectAllow: 'Autoriser',
  connectAllowing: 'Connexion',
  connectAllowed: 'Connecté',
  connectDeny: 'Ne pas autoriser',
  connectedTitle: (name) => `*${name}* est connecté`,
  connectedWeb: (name) => `Retour à ${name}.`,
  connectedLocal: (name) =>
    `Retournez à ${name} pour continuer. Sa propre page va s’ouvrir ici, vous pourrez la fermer.`,
};

export default messages;
