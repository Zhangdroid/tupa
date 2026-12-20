// Compatibility names for the original TypeScript streaming API.
export interface WireFormat {
  framing: 'chat-completions' | 'messages' | 'ollama-chat';
  path: string;
  baseUrl?: string;
  strict?: boolean;
}
export const formats: Record<string, WireFormat> = {
  'chat-completions': { framing: 'chat-completions', path: '/chat/completions' },
  'chat-completions-strict': {
    framing: 'chat-completions',
    path: '/chat/completions',
    strict: true,
  },
  messages: { framing: 'messages', path: '/messages' },
  'ollama-chat': { framing: 'ollama-chat', path: '/api/chat' },
};
export const presets: Record<string, WireFormat> = {
  ...formats,
  openai: { ...formats['chat-completions-strict']!, baseUrl: 'https://api.openai.com/v1' },
  anthropic: { ...formats.messages!, baseUrl: 'https://api.anthropic.com/v1' },
  'openai-compatible': formats['chat-completions']!,
  deepseek: { ...formats['chat-completions']!, baseUrl: 'https://api.deepseek.com' },
  ollama: { ...formats['ollama-chat']!, baseUrl: 'http://127.0.0.1:11434' },
};
