import {
  assistantTiers,
  type AssistantModelChoice,
  type AssistantProvider,
  type AssistantTier,
} from '@tupa/schemas/assistant';

type Picks = Record<AssistantTier, readonly string[]>;
/**
 * Which model does what when a person lets Tupa choose. The first that the key can use is taken, so
 * the ones after it are for keys without it, and for the day when a provider retires it. This is the
 * only place that names models. Checked against the providers' own guides on 2026-12-22:
 * platform.claude.com/docs/en/about-claude/models/choosing-a-model,
 * developers.openai.com/api/docs/models/all and api-docs.deepseek.com/quick_start/pricing.
 */
export const recommended: Record<Exclude<AssistantProvider, 'own'>, Picks> = {
  anthropic: {
    quick: ['claude-haiku-5-5'],
    daily: ['claude-sonnet-5-6', 'claude-sonnet-5-5'],
    deep: ['claude-opus-5-6', 'claude-opus-5-5'],
  },
  openai: {
    quick: ['gpt-6-luna', 'gpt-5.6-luna'],
    daily: ['gpt-6.2-sol', 'gpt-6.1-sol'],
    deep: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol'],
  },
  deepseek: {
    quick: ['deepseek-flash'],
    daily: ['deepseek-flash'],
    deep: ['deepseek-v4-pro', 'deepseek-flash'],
  },
};

interface Chosen {
  provider: AssistantProvider;
  /** One that the key could use when it was saved. */
  model: string;
  models: AssistantModelChoice;
}

/** The models to try for this kind of work, best first. */
export function candidates({ provider, model, models }: Chosen, tier: AssistantTier): string[] {
  const own = models[tier];
  if (own) return [own];
  const picks = provider === 'own' ? [] : recommended[provider][tier];
  return [...new Set([...picks, model])];
}

/** What each kind of work would use with the models that a key offers. */
export const chosenFrom = (chosen: Chosen, offered: readonly string[]) =>
  Object.fromEntries(
    assistantTiers.map((tier) => {
      const wanted = candidates(chosen, tier);
      return [tier, wanted.find((name) => offered.includes(name)) ?? chosen.model];
    }),
  ) as Record<AssistantTier, string>;
