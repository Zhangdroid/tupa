// The Play bundle and the standalone APK use the same Android version for a tag.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const gradle = 'apps/trip/android/app/build.gradle.kts';
const packageName = 'one.tupa.trip';

export function plan(tag) {
  const part = '(0|[1-9][0-9]{0,2})';
  const match = new RegExp('^trip-android-v' + [part, part, part].join('\\.') + '(-test)?$').exec(
    tag,
  );
  if (!match) throw Error('Use trip-android-v1.2.3 or trip-android-v1.2.3-test');
  const code = Number(match[1]) * 1_000_000 + Number(match[2]) * 1000 + Number(match[3]);
  if (code <= 9001) throw Error('Choose a newer version than the original 0.9.1 APK');
  return { version: match.slice(1, 4).join('.'), code, test: !!match[4] };
}

export function versioned(source, release) {
  const code = /^(\s*)versionCode = (\d+)$/gm;
  const version = /^(\s*)versionName = "[^"]+"$/gm;
  if (
    !source.includes('applicationId = "one.tupa.trip"') ||
    source.match(code)?.length !== 1 ||
    source.match(version)?.length !== 1
  )
    throw Error('Check the Trip Android project before releasing');
  if (Number(code.exec(source)[2]) > release.code) throw Error('Cannot decrease versionCode');
  return source
    .replace(code, '$1versionCode = ' + release.code)
    .replace(version, '$1versionName = "' + release.version + '"');
}

export async function publish(release, track, file, token, request = fetch) {
  if (release.test || !['alpha', 'production'].includes(track) || !token)
    throw Error('Expected a release tag, PLAY_TRACK (alpha or production) and Google access');
  const api = '/androidpublisher/v3/applications/' + packageName + '/edits';
  async function call(method, suffix, data) {
    const upload = Buffer.isBuffer(data);
    const path = (upload ? '/upload' : '') + api + suffix;
    const response = await request('https://androidpublisher.googleapis.com' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': upload ? 'application/octet-stream' : 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(300_000),
      body: upload ? data : JSON.stringify(data),
    });
    if (!response.ok) {
      const reason = (await response.json().catch(() => null))?.error?.message;
      throw Error(
        'Google Play ' +
          method +
          ' ' +
          suffix +
          ' returned ' +
          response.status +
          ': ' +
          (reason ?? 'Check Play Console'),
      );
    }
    if (method !== 'DELETE') return response.json();
  }
  const { id } = await call('POST', '', {});
  if (!id) throw Error('Missing Play edit ID');
  const edit = '/' + encodeURIComponent(id);
  let committing = false;
  try {
    const target = edit + '/tracks/' + track;
    const current = await call('GET', target);
    if (current.track !== track) throw Error('Unexpected Play track');
    for (const item of current.releases ?? []) {
      if (item.status !== 'completed') throw Error('Resolve the existing draft or rollout first');
      if (item.versionCodes?.some((code) => Number(code) >= release.code))
        throw Error('This track already has this version or a newer one');
    }
    const bundle = await call('POST', edit + '/bundles?uploadType=media', file);
    if (
      bundle.versionCode !== release.code ||
      bundle.sha256 !== createHash('sha256').update(file).digest('hex')
    )
      throw Error('Play returned a different version or SHA-256');
    const entry = {
      name: release.version,
      status: 'completed',
      versionCodes: [String(release.code)],
    };
    const update = await call('PUT', target, { track, releases: [entry] });
    if (
      update.track !== track ||
      update.releases?.length !== 1 ||
      update.releases[0].versionCodes?.join() !== String(release.code) ||
      update.releases[0].status !== entry.status
    )
      throw Error('Play did not stage the expected release');
    await call('POST', edit + ':validate');
    committing = true;
    await call('POST', edit + ':commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW');
    console.log(
      'Google Play accepted Trip ' +
        release.version +
        ' for ' +
        track +
        '. Check Publishing overview for review status.',
    );
  } finally {
    // A lost response to commit is ambiguous. Never cancel or retry an in-flight submission.
    if (!committing)
      await call('DELETE', edit).catch(() => console.warn('Uncommitted edit will expire.'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , command, tag, file] = process.argv;
  const release = plan(tag);
  if (command === 'prepare') {
    writeFileSync(gradle, versioned(readFileSync(gradle, 'utf8'), release));
    appendFileSync(process.env.GITHUB_OUTPUT, 'test=' + release.test + '\n');
    console.log('Trip ' + release.version + ' (' + release.code + ')');
  } else if (command === 'publish') {
    await publish(release, process.env.PLAY_TRACK, readFileSync(file), process.env.PLAY_TOKEN);
  } else throw Error('Expected prepare or publish');
}
