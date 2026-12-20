import { generateText } from 'ai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

// Optional host module. Only this directory depends on the SDK.
export default function extension({ chatTask }) {
  return {
    version: 1,
    models: [
      {
        version: 1,
        id: 'sdk-chat',
        transport: 'http',
        tasks: [
          chatTask(async ({ system, messages, maxTokens }, ctx) => {
            const path = '/chat/completions';
            if (!ctx.endpoint.endsWith(path)) throw Error('Expected a chat completions endpoint');
            const provider = createOpenAICompatible({
              name: 'configured',
              baseURL: ctx.endpoint.slice(0, -path.length),
              apiKey: ctx.credentials.apiKey,
              headers: ctx.credentials.headers,
              fetch: ctx.fetch,
            });
            const { text, finishReason } = await generateText({
              model: provider.chatModel(ctx.model),
              system,
              messages,
              maxOutputTokens: maxTokens,
              abortSignal: ctx.signal,
              maxRetries: 0,
            });
            return { text, reason: finishReason };
          }),
        ],
      },
    ],
  };
}
