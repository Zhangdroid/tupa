// Runs only from the protected review-query-v1 tag. No inputs select code or API paths.
import { pathToFileURL } from 'node:url';
import { connect } from '../ops/app-store.mjs';

export async function available(api) {
  const apps = await api('GET', '/v1/apps?limit=200&fields[apps]=bundleId');
  if (!Array.isArray(apps) || apps.length >= 200) return false;
  const family = apps.filter((app) => app.attributes.bundleId.startsWith('one.tupa.'));
  if (
    !['one.tupa.home', 'one.tupa.trip'].every((id) =>
      family.some((a) => a.attributes.bundleId === id),
    )
  )
    return false;
  for (const app of family) {
    const states = await api(
      'GET',
      '/v1/apps/' +
        encodeURIComponent(app.id) +
        '/reviewSubmissions?limit=200&fields[reviewSubmissions]=state',
    );
    if (
      !Array.isArray(states) ||
      states.length >= 200 ||
      states.some((item) => !['COMPLETE', 'READY_FOR_REVIEW'].includes(item.attributes.state))
    )
      return false;
  }
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { ASC_KEY: key, ASC_KEY_ID: keyId, ASC_ISSUER: issuer } = process.env;
  try {
    if (!key || !keyId || !issuer) throw Error('Credentials missing');
    console.log((await available(connect({ key, keyId, issuer }))) ? 'clear' : 'frozen');
  } catch {
    // Never include Apple's response, identifiers or credentials in public logs.
    console.error('Could not verify the review status. Keep the review server frozen.');
    process.exitCode = 1;
  }
}
