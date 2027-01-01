import type { Messages } from './en';

const fr: Messages = {
  tab: 'Connecter votre Tupa',
  title: 'Où est *votre Tupa* ?',
  intro:
    'Votre propre serveur s’ouvre ensuite. Vous vous y connectez et choisissez ce que ChatGPT peut voir.',
  address: 'Adresse du serveur',
  next: 'Continuer',
  looking: 'Recherche',
  found: 'Trouvé',
  passes: 'Ce que ChatGPT lit ou enregistre passe par mcp.tupa.one. Rien n’en est conservé ici.',
  privacy: 'Confidentialité',
  install: 'Je n’ai pas encore de serveur',
  cancel: 'Annuler',
  offline: 'Pas de connexion. Réessayez.',
  problems: {
    empty: () => 'Saisissez l’adresse de votre serveur.',
    invalid: () => 'Ce n’est pas l’adresse d’un serveur.',
    insecure: () => 'L’adresse doit commencer par https.',
    private: () => 'ChatGPT n’atteint qu’une adresse publique, pas celle d’un réseau privé.',
    silent: (host) => `${host} ne répond pas.`,
    other: (host) => `Il n’y a pas de Tupa sur ${host}.`,
    closed: (host) => `${host} n’accepte pas encore les assistants. Voir tupa.one/docs/ai.`,
    limited: () => 'Trop d’essais. Réessayez dans une minute.',
    expired: () => 'Trop de temps a passé. Recommencez dans ChatGPT.',
  },
  start: 'Commencez dans ChatGPT',
  startHint: 'Cherchez Tupa parmi les plugins et choisissez Connecter. Vous reviendrez ici.',
  over: 'Cette demande n’est plus valable',
  overHint: 'Rien n’a été connecté. Retournez dans ChatGPT et choisissez de nouveau Connecter.',
};
export default fr;
