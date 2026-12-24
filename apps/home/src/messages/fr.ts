import shared from '../../shared/messages/fr.json';
import { serverText } from '../server/text';
import type { Messages } from './en';

const messages: Messages = {
  greetings: {
    morning: (name) => `Bonjour ${name}`,
    afternoon: (name) => `Bon après-midi ${name}`,
    evening: (name) => `Bonsoir ${name}`,
  },
  pictures: {
    arch: 'Dessin, Arche',
    tower: 'Dessin, Tour',
    bridge: 'Dessin, Pont',
    mountain: 'Dessin, Montagne',
    coast: 'Dessin, Côte',
    city: 'Dessin, Ville',
  },
  settings: 'Réglages',
  done: 'Terminé',
  tools: 'D’autres façons d’utiliser Tupa',
  assistant: shared.connect.title,
  assistantHint: shared.connect.hint,
  showAddress: 'Voir l’adresse',
  assistantGuide: shared.connect.guide,
  anotherAssistant: shared.connect.another,
  whichAssistant: shared.connect.which,
  copy: 'Copier',
  copied: 'Copié',
  apps: 'Vos apps',
  noApps: 'Aucune app pour l’instant',
  noAppsHint: 'Les apps que vous ajoutez à ce serveur apparaissent ici.',
  phone: 'Utiliser Tupa sur votre téléphone',
  otherDevice: 'Utiliser Tupa sur un autre appareil',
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
  server: serverText(shared.server),
  sandbox: 'Serveur de test',
  sandboxHint: 'Efface le compte, les données et les fichiers, puis relance la configuration.',
  erase: 'Maintenir pour tout effacer',
  eraseFailed: 'Tout n’a pas pu être effacé. Réessayez.',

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
  connectMay: 'Ce qu’il peut faire',
  connectEverything: 'Tout',
  connectLater: 'Y compris ce que vous ajouterez',
  connectTripDetail: 'Voyages, plans, réservations, dépenses',
  connectOnlyTrip: 'Pour l’instant, seul Trip peut être modifié.',
  connectModes: shared.connect.modes,
  connectTripHint:
    'L’assistant a pour consigne de vous montrer une liste et de demander avant d’enregistrer. Vous pouvez tout annuler d’un coup.',
  connectChoose: 'Choisissez au moins une chose qu’il peut lire ou modifier.',
  connectChooseOrEnd:
    'Choisissez au moins une chose. Pour tout lui retirer, mettez fin à la connexion dans les réglages.',
  topics: shared.topics,
  connectMemory: 'Aussi ce que Tupa y a trouvé',
  connectMemoryHint:
    'Le texte des photos et des enregistrements, et des faits tirés de vos choix. Il peut alors chercher par le sens.',
  connectFor: 'Pour combien de temps',
  connectDurations: { '30': '30 jours', '90': '90 jours', '365': 'Un an', always: 'Sans fin' },
  connectEnd:
    'Dans les réglages, vous pouvez à tout moment modifier ce qu’il peut faire, ou y mettre fin.',
  connectChange: (name) => `Ce que ${name} peut faire`,
  connectGone: 'Cet assistant n’est plus connecté',
  connectGoneHint: 'Il n’y a rien à modifier. Reconnectez-le depuis ses propres réglages.',
  connectSave: 'Enregistrer',
  connectSaving: 'Enregistrement',
  connectSaved: 'Enregistré',
  connectCancel: 'Annuler',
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
