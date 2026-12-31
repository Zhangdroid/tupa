import type { Messages } from './en';

const es: Messages = {
  tab: 'Conectar tu Tupa',
  title: '¿Dónde está *tu Tupa*?',
  intro: 'Ahora se abre tu propio servidor. Allí inicias sesión y eliges qué puede ver ChatGPT.',
  address: 'Dirección de tu servidor',
  next: 'Continuar',
  looking: 'Buscando',
  found: 'Encontrado',
  passes: 'Lo que ChatGPT lee o guarda pasa por mcp.tupa.one. Aquí no queda nada.',
  privacy: 'Privacidad',
  install: 'Aún no tengo servidor',
  cancel: 'Cancelar',
  offline: 'Sin conexión. Inténtalo otra vez.',
  problems: {
    empty: () => 'Escribe la dirección de tu servidor.',
    invalid: () => 'Esta no es la dirección de un servidor.',
    insecure: () => 'La dirección tiene que empezar por https.',
    private: () => 'ChatGPT solo llega a direcciones públicas, no a las de tu red.',
    silent: (host) => `${host} no responde.`,
    other: (host) => `No hay ningún Tupa en ${host}.`,
    closed: (host) => `${host} aún no deja entrar a asistentes. Mira tupa.one/docs/ai.`,
    limited: () => 'Demasiados intentos. Prueba dentro de un minuto.',
    expired: () => 'Ha pasado demasiado tiempo. Empieza otra vez en ChatGPT.',
  },
  start: 'Empieza en ChatGPT',
  startHint: 'Busca Tupa entre los plugins y elige Conectar. Así vuelves aquí.',
  over: 'Esta solicitud ya no es válida',
  overHint: 'No se conectó nada. Vuelve a ChatGPT y elige Conectar otra vez.',
};
export default es;
