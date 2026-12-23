/** Who may publish: a workflow of this repository on main, or someone who holds the key. */
export interface Trust {
  /** The number of the repository on GitHub, which stays when its name changes. */
  repository: string;
  audience: string;
  key: string | undefined;
}
interface Claims {
  iss: string;
  aud: string;
  exp: number;
  nbf?: number;
  repository_id: string;
  ref: string;
  event_name: string;
}
interface Keys {
  keys: (JsonWebKey & { kid: string })[];
}

const ISSUER = 'https://token.actions.githubusercontent.com';
// A pull request may hold anything, also when its workflow runs beside main.
const EVENTS = ['push', 'schedule', 'workflow_dispatch'];

const bytes = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const json = <T>(text: string) => JSON.parse(new TextDecoder().decode(bytes(text))) as T;

let known: Keys | undefined;
const fetchKeys = async (): Promise<Keys> => {
  const config = await fetch(`${ISSUER}/.well-known/openid-configuration`);
  const { jwks_uri } = (await config.json()) as { jwks_uri: string };
  if (new URL(jwks_uri).origin !== ISSUER) throw Error('Unknown address for the keys of GitHub.');
  return (await (await fetch(jwks_uri)).json()) as Keys;
};

/** GitHub signs who runs a workflow, so the repository needs no secret. */
export const isWorkflow = async (
  token: string,
  { repository, audience }: Trust,
  now = Date.now(),
  getKeys = fetchKeys,
) => {
  const [head, body, signature, ...rest] = token.split('.');
  if (!head || !body || !signature || rest.length) return false;
  const { alg, kid } = json<{ alg: string; kid: string }>(head);
  if (alg !== 'RS256') return false;
  const find = () => known?.keys.find((key) => key.kid === kid);
  // GitHub changes its keys from time to time.
  if (!find()) known = await getKeys();
  const jwk = find();
  if (!jwk) return false;
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
  const signed = new TextEncoder().encode(`${head}.${body}`);
  if (!(await crypto.subtle.verify(algorithm, key, bytes(signature), signed))) return false;
  const claims = json<Claims>(body);
  const seconds = now / 1000;
  return (
    claims.iss === ISSUER &&
    claims.aud === audience &&
    claims.exp > seconds &&
    (claims.nbf ?? 0) <= seconds + 60 &&
    claims.repository_id === repository &&
    claims.ref === 'refs/heads/main' &&
    EVENTS.includes(claims.event_name)
  );
};

const digest = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
/** Takes the same time for every wrong key. */
const isKey = async (given: string, key: string) => {
  const [a, b] = await Promise.all([digest(given), digest(key)]);
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]!), 0) === 0;
};

export const mayPublish = async (request: Request, trust: Trust) => {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return false;
  if (token.includes('.')) return isWorkflow(token, trust).catch(() => false);
  return !!trust.key && isKey(token, trust.key);
};
