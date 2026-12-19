// Cloudflare Worker entry. Serves MCP over Streamable HTTP at /mcp, with no
// authentication and no storage: every tool is a pure function of its input.
//
// Every deployment value comes from the TUPA_* variables (see
// docs/self-hosting.md). The same Worker can also serve, on the link domain,
// the files Apple, OpenAI and Google ask for there.

import { createMcpHandler } from '@modelcontextprotocol/server';
import { appleAppSiteAssociation, readConfig, type DeploymentConfig } from '@tupa/core';

import { createServer } from './server';

/** The Worker's variables. All optional; unset means the default deployment. */
export type Env = Record<string, unknown> & {
  /** Token from OpenAI's domain verification, served at /.well-known/openai-apps-challenge. */
  TUPA_OPENAI_APPS_CHALLENGE?: string;
  /**
   * Tokens from Google's Connected Apps domain verification, comma-separated,
   * served at /.well-known/google-connected-apps.
   */
  TUPA_GOOGLE_CONNECTED_APPS_TOKENS?: string;
};

// Browser-based MCP clients need CORS. Nothing here depends on cookies or
// credentials, so any origin may call it.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Max-Age': '86400',
};

interface Deployment {
  config: DeploymentConfig;
  mcp: ReturnType<typeof createMcpHandler>;
}

// The env object is the same for every request an isolate serves.
const deployments = new WeakMap<object, Deployment>();

function deploymentFor(env: Env): Deployment {
  let deployment = deployments.get(env);
  if (!deployment) {
    const config = readConfig(env);
    const mcp = createMcpHandler(() => createServer(config), {
      // Request bodies are itineraries. The largest trip the schema allows by
      // count (600 items) is about 115 KB; anything much bigger could not fit
      // in a link, and costs CPU time the free plan does not have.
      maxRequestBodySize: 256 * 1024,
      // Never log tool input. Errors are reported to the client in the response.
      onerror: () => {},
    });
    deployment = { config, mcp };
    deployments.set(env, deployment);
  }
  return deployment;
}

export default {
  async fetch(request: Request, env: Env = {}): Promise<Response> {
    const { config, mcp } = deploymentFor(env);
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    switch (url.pathname) {
      case '/mcp':
        return withCors(await mcp.fetch(request));
      case '/':
        return text(
          `${config.appName} MCP server. Add ${url.origin}/mcp to your assistant as a connector.\n`,
        );
      case '/.well-known/apple-app-site-association': {
        const document = appleAppSiteAssociation(config);
        return document ? json(document) : notFound();
      }
      case '/.well-known/openai-apps-challenge': {
        const token = env.TUPA_OPENAI_APPS_CHALLENGE;
        return typeof token === 'string' && token ? text(token) : notFound();
      }
      case '/.well-known/google-connected-apps': {
        const tokens = listOf(env.TUPA_GOOGLE_CONNECTED_APPS_TOKENS);
        return tokens.length > 0 ? json({ verification_tokens: tokens }) : notFound();
      }
      default:
        return notFound();
    }
  },
};

/** A comma-separated setting as a list, without blanks. */
function listOf(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

function text(body: string): Response {
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS } });
}

function json(body: object): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

function notFound(): Response {
  return new Response('Not found\n', { status: 404, headers: CORS });
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
