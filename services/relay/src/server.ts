/*
 * What the relay asks of someone's own Tupa server. The address comes from a stranger, so every answer
 * is small, soon there or given up, and never followed to another address.
 */

export type Ask = (url: string, init: RequestInit) => Promise<Response>;

/** Why nobody can sign in at that server. */
export type ServerProblem = 'silent' | 'other' | 'closed';
export class ServerFailure extends Error {
  constructor(readonly problem: ServerProblem) {
    super(problem);
  }
}

const PATIENCE = 10_000;
const LARGEST = 64 * 1024;

/** Reads no more than `LARGEST`, whatever the other side sends. */
async function readText(response: Response) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > LARGEST) {
      await reader.cancel();
      throw new ServerFailure('other');
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The status and the JSON of an answer, `undefined` when it is something else. */
async function askJson(ask: Ask, url: string, init: RequestInit = {}) {
  try {
    const response = await ask(url, {
      ...init,
      headers: { Accept: 'application/json', ...(init.headers as Record<string, string>) },
      redirect: 'manual',
      signal: AbortSignal.timeout(PATIENCE),
    });
    const text = await readText(response);
    let body: Record<string, unknown> | undefined;
    try {
      const value: unknown = JSON.parse(text);
      if (value && typeof value === 'object') body = value as Record<string, unknown>;
    } catch {
      // A page, for example.
    }
    return { status: response.status, body };
  } catch (error) {
    if (error instanceof ServerFailure) throw error;
    throw new ServerFailure('silent');
  }
}

/** Makes sure that this is a Tupa server that lets assistants sign in, and says where it asks. */
export async function findServer(ask: Ask, origin: string): Promise<{ approvalPage: string }> {
  const [resource, issuer] = await Promise.all([
    askJson(ask, `${origin}/.well-known/oauth-protected-resource/mcp`),
    askJson(ask, `${origin}/.well-known/oauth-authorization-server`),
  ]);
  const page = issuer.body?.authorization_endpoint;
  const isReady =
    resource.status === 200 &&
    resource.body?.resource === `${origin}/mcp` &&
    issuer.status === 200 &&
    issuer.body?.issuer === origin &&
    issuer.body.token_endpoint === `${origin}/oauth/token` &&
    issuer.body.registration_endpoint === `${origin}/oauth/register`;
  // It may live at another address than the server, but it is the one that the server names.
  const url = typeof page === 'string' ? URL.parse(page) : null;
  const isSafe =
    url &&
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password &&
    (url.protocol === 'https:' || url.origin === origin);
  if (isReady && isSafe) return { approvalPage: url.href };
  // Signing in for assistants is off until someone turns it on.
  const { body } = await askJson(ask, `${origin}/health`);
  throw new ServerFailure(body?.service === 'tupa-cloud' ? 'closed' : 'other');
}

/** The name under which the server knows the relay. It is the same each time. */
export async function introduce(ask: Ask, origin: string, name: string, callback: string) {
  const { status, body } = await askJson(ask, `${origin}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [callback],
      token_endpoint_auth_method: 'none',
    }),
  });
  const id = body?.client_id;
  if (status !== 201 || typeof id !== 'string' || !/^[\x21-\x7e]{1,1000}$/.test(id))
    throw new ServerFailure('other');
  return id;
}

export interface Tokens {
  access: string;
  refresh: string;
  seconds: number;
}
const isToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[\x21-\x7e]{1,1000}$/.test(value);

/** Asks for tokens. Nothing comes back when the server says that the sign-in is not valid. */
export async function askTokens(
  ask: Ask,
  origin: string,
  fields: Record<string, string>,
): Promise<Tokens | undefined> {
  const { status, body } = await askJson(ask, `${origin}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...fields, resource: `${origin}/mcp` }).toString(),
  });
  if (status === 400) return;
  const { access_token: access, refresh_token: refresh, expires_in: seconds } = body ?? {};
  if (status !== 200 || !isToken(access) || !isToken(refresh) || typeof seconds !== 'number')
    throw new ServerFailure('silent');
  return { access, refresh, seconds: Math.max(1, Math.min(seconds, 86_400)) };
}

export const endTokens = (ask: Ask, origin: string, token: string) =>
  askJson(ask, `${origin}/oauth/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }).toString(),
  });
