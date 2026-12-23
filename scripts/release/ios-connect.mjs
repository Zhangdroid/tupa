// Lets GitHub sign and upload the iPhone apps. Run it once, and again before the certificate ends after
// a year, on a Mac where `gh` is signed in:
//
//   TUPA_ASC_KEY=<file.p8> TUPA_ASC_KEY_ID=<id> TUPA_ASC_ISSUER=<id> node scripts/release/ios-connect.mjs
//
// It makes a certificate only for GitHub and puts it, with the key, in the environment `app-store`.
// Only a tag like trip-ios-v2.0.1 can read them. Nothing stays on this computer.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from '../ops/app-store.mjs';

const REPOSITORY = 'Zhangdroid/tupa';
const ENVIRONMENT = 'app-store';
const TAGS = '*-ios-v*';

const { TUPA_ASC_KEY, TUPA_ASC_KEY_ID: keyId, TUPA_ASC_ISSUER: issuer } = process.env;
if (!TUPA_ASC_KEY || !keyId || !issuer)
  throw Error('Set TUPA_ASC_KEY, TUPA_ASC_KEY_ID and TUPA_ASC_ISSUER.');
const key = readFileSync(TUPA_ASC_KEY, 'utf8');

const gh = (args, input) =>
  execFileSync('gh', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
const environment = `repos/${REPOSITORY}/environments/${ENVIRONMENT}`;
gh(
  ['api', '-X', 'PUT', environment, '--input', '-'],
  JSON.stringify({
    deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  }),
);
const policies = () =>
  JSON.parse(gh(['api', `${environment}/deployment-branch-policies`])).branch_policies;
if (!policies().some(({ name, type }) => name === TAGS && type === 'tag'))
  gh(
    ['api', '-X', 'POST', `${environment}/deployment-branch-policies`, '--input', '-'],
    JSON.stringify({ name: TAGS, type: 'tag' }),
  );
const others = policies().filter(({ name, type }) => name !== TAGS || type !== 'tag');
if (others.length)
  throw Error(`${ENVIRONMENT} is open to ${others.map(({ name }) => name).join(', ')} too`);

const work = mkdtempSync(join(tmpdir(), 'ios-connect-'));
try {
  const path = (name) => join(work, name);
  // The one of macOS. A newer OpenSSL writes files that its keychain can't read.
  const openssl = (args, input) => execFileSync('/usr/bin/openssl', args, { input, stdio: 'pipe' });
  openssl([
    ...['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', path('key.pem')],
    ...['-out', path('request.pem'), '-subj', '/CN=Tupa GitHub'],
  ]);
  const certificate = await connect({ key, keyId, issuer })('POST', '/v1/certificates', {
    type: 'certificates',
    attributes: {
      certificateType: 'DISTRIBUTION',
      csrContent: readFileSync(path('request.pem'), 'utf8'),
    },
  });
  const { certificateContent, expirationDate, serialNumber } = certificate.attributes;
  writeFileSync(path('certificate.der'), Buffer.from(certificateContent, 'base64'));
  openssl(['x509', '-inform', 'DER', '-in', path('certificate.der'), '-out', path('cert.pem')]);
  const password = randomBytes(24).toString('hex');
  openssl(
    [
      ...['pkcs12', '-export', '-inkey', path('key.pem'), '-in', path('cert.pem')],
      ...['-out', path('certificate.p12'), '-passout', 'stdin'],
    ],
    password + '\n',
  );
  const secrets = {
    ASC_KEY: key,
    ASC_KEY_ID: keyId,
    ASC_ISSUER: issuer,
    IOS_CERTIFICATE: readFileSync(path('certificate.p12')).toString('base64'),
    IOS_CERTIFICATE_PASSWORD: password,
  };
  for (const [name, value] of Object.entries(secrets))
    gh(['secret', 'set', name, '-R', REPOSITORY, '--env', ENVIRONMENT], value);
  console.log(`GitHub can sign until ${expirationDate}, with certificate ${serialNumber}.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
