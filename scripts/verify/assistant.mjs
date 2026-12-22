// Stands in for ChatGPT or Claude while a flow connects one. It asks for access as they do, and says
// on a page of its own what it got.
import { createHash, randomBytes } from 'node:crypto';

export async function assistant(server) {
  const origin = 'https://assistant.example';
  const back = `${origin}/callback`;
  const verifier = randomBytes(32).toString('base64url');
  const post = (path, body) => fetch(server + path, { method: 'POST', ...body });
  const registered = await post('/oauth/register', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Example Assistant', redirect_uris: [back] }),
  });
  if (!registered.ok) throw Error(`The server knows no assistants (${registered.status}).`);
  const { client_id } = await registered.json();
  const link = `${server}/connect?${new URLSearchParams({
    ...{ response_type: 'code', client_id, redirect_uri: back, code_challenge_method: 'S256' },
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    state: 'flow',
  })}`;
  /** What it may use, asked with the access that the code gives. */
  const use = async (code) => {
    const answer = await post('/oauth/token', {
      body: new URLSearchParams({
        ...{ grant_type: 'authorization_code', code, client_id, redirect_uri: back },
        code_verifier: verifier,
      }),
    });
    if (!answer.ok) return `It got no access (${answer.status}).`;
    const tools = await post('/mcp', {
      headers: {
        Authorization: `Bearer ${(await answer.json()).access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    const names = [...(await tools.text()).matchAll(/"name":"([a-z_]+)"/g)].map(([, name]) => name);
    return names.length ? `It can use: ${names.join(', ')}` : `It got no tools (${tools.status}).`;
  };
  const answer = async (route) => {
    const asked = new URL(route.request().url());
    if (asked.pathname !== '/callback') return route.fulfill({ status: 404 });
    const code = asked.searchParams.get('code');
    const said = code ? await use(code) : 'It was not allowed.';
    await route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><title>Example Assistant</title><body style="font:18px system-ui;padding:2em"><h1>Example Assistant</h1><p>${said}</p>`,
    });
  };
  return { origin, link, answer };
}
