import type { Problem } from '../relay';

const en = {
  tab: 'Connect your Tupa',
  title: 'Where is *your Tupa*?',
  intro: 'Your own server opens next. Sign in there and choose what ChatGPT may see.',
  address: 'Address of your server',
  next: 'Continue',
  looking: 'Looking for it',
  found: 'Found it',
  passes: 'What ChatGPT reads or saves passes through mcp.tupa.one. Nothing of it is kept here.',
  privacy: 'Privacy',
  install: 'I have no server yet',
  cancel: 'Cancel',
  offline: 'No connection. Try again.',
  problems: {
    empty: () => 'Enter the address of your server.',
    invalid: () => 'This is not an address of a server.',
    insecure: () => 'The address has to start with https.',
    private: () => 'ChatGPT can only reach a public address, not one at home.',
    silent: (host: string) => `${host} does not answer.`,
    other: (host: string) => `There is no Tupa at ${host}.`,
    closed: (host: string) => `${host} does not let assistants in yet. See tupa.one/docs/ai.`,
    limited: () => 'Too many attempts. Try again in a minute.',
    expired: () => 'This took too long. Start again in ChatGPT.',
  } satisfies Record<Problem, (host: string) => string> as Record<
    Problem,
    (host: string) => string
  >,
  start: 'Start in ChatGPT',
  startHint: 'Look for Tupa among the plugins there and choose Connect. It leads you back here.',
  over: 'This request is not valid any more',
  overHint: 'Nothing was connected. Go back to ChatGPT and choose Connect again.',
};
export type Messages = typeof en;
export default en;
