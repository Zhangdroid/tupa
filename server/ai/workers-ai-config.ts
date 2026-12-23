// Shared by the setup planner, which runs without dependencies, and the Worker.
export const smallModelQuestion =
  'May Tupa use a small model at Cloudflare to answer questions about what people keep, and to read the sentence that fills a form? Both go to Cloudflare, with the records a question needs. Each person is asked before anything of theirs goes there.';

/** An account has 10,000 free neurons a day. The rest is room for other uses of the same account. */
const usual = 8000;

export function dailyNeurons(setting?: string) {
  const value = setting?.trim() ? Number(setting) : usual;
  if (!Number.isSafeInteger(value) || value < 1)
    throw Error('Set TUPA_CLOUDFLARE_AI_DAILY to a number of neurons.');
  return value;
}

/** The Worker gets the model only when the operator said yes. */
export function smallModel(env: {
  TUPA_CLOUDFLARE_AI?: string | undefined;
  TUPA_CLOUDFLARE_AI_DAILY?: string | undefined;
}) {
  const choice = env.TUPA_CLOUDFLARE_AI?.trim() || 'off';
  if (choice !== 'on' && choice !== 'off') throw Error('Set TUPA_CLOUDFLARE_AI to on or off.');
  if (choice === 'off') return undefined;
  return {
    ai: { binding: 'AI' },
    vars: { TUPA_CLOUDFLARE_AI_DAILY: String(dailyNeurons(env.TUPA_CLOUDFLARE_AI_DAILY)) },
  };
}
