// Shared by the dependency-free setup planner, Node and Workers.
// These shortcuts describe common installations. Any other adapter can use TUPA_MODELS.
export const shortcuts = [
  {
    id: 'local',
    model: 'qwen2.5:1.5b',
    protocol: 'ollama-chat',
    endpoint: 'http://127.0.0.1:11434/api/chat',
  },
  {
    id: 'openai',
    model: 'gpt-5.4-mini',
    protocol: 'chat-completions-strict',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    key: 'OPENAI_API_KEY',
  },
  {
    id: 'anthropic',
    model: 'claude-haiku-4-5',
    protocol: 'messages',
    endpoint: 'https://api.anthropic.com/v1/messages',
    key: 'ANTHROPIC_API_KEY',
  },
  {
    id: 'deepseek',
    model: 'deepseek-flash',
    protocol: 'chat-completions',
    endpoint: 'https://api.deepseek.com/chat/completions',
    key: 'DEEPSEEK_API_KEY',
  },
] as const;
type Key = Extract<(typeof shortcuts)[number], { key: string }>['key'];
export type ModelEnv = Partial<
  Record<
    Key | 'TUPA_AI' | 'TUPA_AI_MODEL' | 'TUPA_MODELS' | 'TUPA_MODEL_CREDENTIALS',
    string | undefined
  >
>;

export function modelPlan(env: ModelEnv) {
  const mode = env.TUPA_AI?.trim() || (env.TUPA_MODELS ? 'custom' : 'off');
  if (mode === 'off') return { mode, required: [], missing: [], remote: false };
  if (mode === 'custom') {
    const required = ['TUPA_MODELS'];
    return { mode, required, missing: env.TUPA_MODELS ? [] : required, remote: null };
  }
  const preset = shortcuts.find((s) => s.id === mode);
  if (!preset) throw Error('Unknown TUPA_AI. Use off, a listed shortcut, or custom.');
  const key = 'key' in preset ? preset.key : undefined;
  return {
    mode,
    required: key ? [key] : [],
    missing: key && !env[key]?.trim() ? [key] : [],
    remote: !!key,
  };
}

// Do not export the host's environment wholesale to a deployment or a plan.
export function modelBindings(env: ModelEnv): Record<string, string> {
  const { mode, missing } = modelPlan(env);
  if (missing.length) throw Error('Missing ' + missing.join(', '));
  if (mode === 'off') return {};
  const selected: Record<string, string> = { TUPA_AI: mode };
  if (mode === 'custom') {
    selected.TUPA_MODELS = env.TUPA_MODELS!;
    if (env.TUPA_MODEL_CREDENTIALS) selected.TUPA_MODEL_CREDENTIALS = env.TUPA_MODEL_CREDENTIALS;
  } else {
    const preset = shortcuts.find((s) => s.id === mode)!;
    if ('key' in preset) selected[preset.key] = env[preset.key]!.trim();
    if (env.TUPA_AI_MODEL?.trim()) selected.TUPA_AI_MODEL = env.TUPA_AI_MODEL.trim();
  }
  return selected;
}
export function modelConfig(env: ModelEnv) {
  const selected = modelBindings(env);
  if (!selected.TUPA_AI) return { profiles: [], secrets: {} };
  if (selected.TUPA_AI === 'custom')
    return {
      profiles: JSON.parse(selected.TUPA_MODELS!) as unknown,
      secrets: JSON.parse(selected.TUPA_MODEL_CREDENTIALS ?? '{}') as unknown,
    };
  const preset = shortcuts.find((s) => s.id === selected.TUPA_AI)!;
  const { protocol, endpoint } = preset;
  return {
    profiles: [
      {
        version: 1,
        id: 'default',
        model: selected.TUPA_AI_MODEL || preset.model,
        protocol,
        endpoint,
        tasks: ['chat'],
      },
    ],
    secrets: 'key' in preset ? { default: { apiKey: selected[preset.key] } } : {},
  };
}
