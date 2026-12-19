// The Worker end to end, in process: the official MCP client talks to the
// Worker's fetch handler over Streamable HTTP, as an assistant would.

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { decodeTripLink } from '@tupa/core';
import { japanTrip, sanDiegoReceipts, sanDiegoTrip } from '@tupa/core/fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';

import { CARD_URI } from './card/card';
import worker from './index';
import { LINK_META_KEY } from './link-meta';

const BASE = 'http://tupa.test';

/** Hosts speak either protocol era; the Worker must answer both. */
describe.each([
  ['2025-11-25 (initialize)', 'legacy' as const],
  ['2026-07-28 (server/discover)', { pin: '2026-07-28' }],
])('MCP over Streamable HTTP, protocol %s', (_, mode) => {
  const client = new Client(
    { name: 'tupa-test', version: '1.0.0' },
    { versionNegotiation: { mode } },
  );

  beforeAll(async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      fetch: (url, init) => worker.fetch(new Request(url, init)),
    });
    await client.connect(transport);
  });

  afterAll(() => client.close());

  it('names the server and gives instructions', () => {
    expect(client.getServerVersion()).toMatchObject({ name: 'tupa', title: 'Tupa' });
    expect(client.getInstructions()).toContain('import_trip');
  });

  it('lists three read-only tools with titles, strict schemas and the card', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(['import_trip', 'add_to_trip', 'add_expenses']);
    for (const tool of tools) {
      expect(tool.title).toMatch(/Tupa/);
      expect(tool.annotations).toMatchObject({
        title: tool.title,
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      });
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(tool.outputSchema?.type).toBe('object');
      expect(tool._meta?.['ui']).toEqual({ resourceUri: CARD_URI });
      expect(tool._meta?.['openai/outputTemplate']).toBe(CARD_URI);
      for (const key of ['openai/toolInvocation/invoking', 'openai/toolInvocation/invoked']) {
        expect(String(tool._meta?.[key]).length).toBeLessThanOrEqual(64);
      }
    }
  });

  it('imports a trip and hands the link to the card and the model', async () => {
    const result = await client.callTool({ name: 'import_trip', arguments: sanDiegoTrip });
    expect(result.isError).toBeFalsy();
    const link = result._meta?.[LINK_META_KEY];
    if (typeof link !== 'string') throw new Error('Expected a link for the card.');
    expect(JSON.stringify(result.content)).toContain(link);
    expect(JSON.stringify(result.structuredContent)).not.toContain(link);
    const decoded = decodeTripLink(link);
    expect(decoded.ok && decoded.value.type === 'trip' && decoded.value.trip.ideas).toHaveLength(4);
  });

  it('adds expenses from receipts', async () => {
    const result = await client.callTool({ name: 'add_expenses', arguments: sanDiegoReceipts });
    expect(result.structuredContent).toMatchObject({ type: 'expenses', items: 3 });
  });

  it('reports invalid input as a tool error the model can read', async () => {
    const result = await client.callTool({
      name: 'import_trip',
      arguments: { ...japanTrip, end: '2027-03-26' },
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('The trip ends before it starts.');
  });

  it('serves the card as a self-contained MCP App for Claude and ChatGPT', async () => {
    const { contents } = await client.readResource({ uri: CARD_URI });
    const card = contents[0];
    expect(card?.mimeType).toBe('text/html;profile=mcp-app');
    expect(card?._meta?.['ui']).toEqual({
      csp: { connectDomains: [], resourceDomains: [] },
      prefersBorder: false,
    });
    expect(card?._meta).toMatchObject({
      'openai/widgetDomain': 'https://tupa.one',
      'openai/widgetCSP': { redirect_domains: ['https://tupa.one'] },
    });
    const html = card && 'text' in card ? card.text : '';
    expect(html).toContain('Open in {app}');
    expect(html).toContain('const APP = "Tupa"');
    expect(html).toContain(LINK_META_KEY);
    expect(html).not.toMatch(/\b(?:src|href)=["']?https?:/);
  });
});

describe('HTTP', () => {
  it('answers CORS preflight', async () => {
    const response = await worker.fetch(new Request(`${BASE}/mcp`, { method: 'OPTIONS' }));
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('adds CORS headers to MCP responses', async () => {
    const response = await worker.fetch(
      new Request(`${BASE}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      }),
    );
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('refuses request bodies over the limit', async () => {
    const response = await worker.fetch(
      new Request(`${BASE}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'ping',
          params: { pad: 'x'.repeat(300_000) },
        }),
      }),
    );
    expect(response.status).toBe(413);
  });

  it('describes itself at the root and 404s elsewhere', async () => {
    const root = await worker.fetch(new Request(`${BASE}/`));
    expect(await root.text()).toContain('/mcp');
    expect((await worker.fetch(new Request(`${BASE}/admin`))).status).toBe(404);
  });
});

describe('a self-hosted deployment', () => {
  const env = {
    TUPA_APP_NAME: 'Voyage',
    TUPA_LINK_ORIGIN: 'https://trips.example.org',
    TUPA_APPLE_TEAM_ID: 'ABCDE12345',
    TUPA_BUNDLE_ID_PREFIX: 'org.example',
    TUPA_OPENAI_APPS_CHALLENGE: 'token-123',
    TUPA_GOOGLE_CONNECTED_APPS_TOKENS: 'google-1, google-2,',
  };
  const client = new Client({ name: 'tupa-test', version: '1.0.0' });

  beforeAll(async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      fetch: (url, init) => worker.fetch(new Request(url, init), env),
    });
    await client.connect(transport);
  });

  afterAll(() => client.close());

  it('names its own app and links to its own domain', async () => {
    expect(client.getServerVersion()).toMatchObject({
      title: 'Voyage',
      websiteUrl: 'https://trips.example.org',
    });
    expect(client.getInstructions()).not.toContain('Tupa');
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.title)).toEqual([
      'Import a trip to Voyage',
      'Add plans or bookings to a Voyage trip',
      'Add expenses to a Voyage trip',
    ]);
    expect(JSON.stringify(tools)).not.toContain('Tupa');
    const result = await client.callTool({ name: 'import_trip', arguments: sanDiegoTrip });
    expect(result._meta?.[LINK_META_KEY]).toMatch(/^https:\/\/trips\.example\.org\/i#3\./);
    expect(JSON.stringify(result.content)).not.toContain('Tupa');
  });

  it('lets the card open only its own domain', async () => {
    const { contents } = await client.readResource({ uri: CARD_URI });
    expect(contents[0]?._meta).toMatchObject({
      'openai/widgetDomain': 'https://trips.example.org',
      'openai/widgetCSP': { redirect_domains: ['https://trips.example.org'] },
    });
    const html = contents[0] && 'text' in contents[0] ? contents[0].text : '';
    expect(html).toContain('const APP = "Voyage"');
    expect(html).toContain('"https://trips.example.org/i#"');
  });

  it('serves the files Apple, OpenAI and Google look for on the link domain', async () => {
    const aasa = await worker.fetch(
      new Request(`${BASE}/.well-known/apple-app-site-association`),
      env,
    );
    expect(aasa.headers.get('Content-Type')).toBe('application/json');
    expect(await aasa.json()).toEqual({
      applinks: {
        details: [
          {
            appIDs: ['ABCDE12345.org.example.trip'],
            components: [{ '/': '/i' }, { '/': '/i/*' }],
          },
        ],
      },
    });
    const challenge = await worker.fetch(
      new Request(`${BASE}/.well-known/openai-apps-challenge`),
      env,
    );
    expect(await challenge.text()).toBe('token-123');
    const google = await worker.fetch(
      new Request(`${BASE}/.well-known/google-connected-apps`),
      env,
    );
    expect(google.status).toBe(200);
    expect(google.headers.get('Content-Type')).toBe('application/json');
    expect(await google.json()).toEqual({ verification_tokens: ['google-1', 'google-2'] });
  });

  it('serves none of them until it is configured', async () => {
    // Tupa's own Team ID applies only to Tupa's own bundle IDs.
    const unconfigured = {
      TUPA_BUNDLE_ID_PREFIX: 'org.example',
      TUPA_GOOGLE_CONNECTED_APPS_TOKENS: ' , ',
    };
    for (const path of [
      'apple-app-site-association',
      'openai-apps-challenge',
      'google-connected-apps',
    ]) {
      const response = await worker.fetch(new Request(`${BASE}/.well-known/${path}`), unconfigured);
      expect(response.status).toBe(404);
    }
  });

  it('refuses to start with a malformed setting', async () => {
    await expect(
      worker.fetch(new Request(`${BASE}/`), { TUPA_LINK_ORIGIN: 'trips.example.org' }),
    ).rejects.toThrow('TUPA_LINK_ORIGIN must be an origin');
  });
});
