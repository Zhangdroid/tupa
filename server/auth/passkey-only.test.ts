import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { createApp } from '../api/app';
import { fixture } from '../runtime/test-installation';
import { authenticator } from '../runtime/test-authenticator';

const bootstrap = 'the setup key of a disposable fixture';
const email = 'zoe@example.test';

/** A new server and its owner, who has a passkey and no password. */
async function setup() {
  const { platform } = await fixture();
  await platform.db.batch([['DELETE FROM users'], ['DELETE FROM installation']]);
  const app = createApp({ ...platform, registration: 'closed', bootstrap });
  const transport: typeof fetch = async (url, init) =>
    app.request(url instanceof URL ? url.href : (url as string), init);
  const open = () => new TupaClient(platform.origin, undefined, transport);
  const send = async (client: TupaClient, path: string, body: unknown) => {
    const response = await app.request('/v1/' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + client.credentials.accessToken,
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    const result = (text ? JSON.parse(text) : {}) as Record<string, string>;
    if (!response.ok) throw Error(result.error);
    return result;
  };
  const { ticket } = await send(open(), 'auth/setup', { bootstrap });
  const applicant = { email, bootstrap: 'setup_' + ticket };
  const key = authenticator(platform.origin);
  const owner = open();
  const step = await owner.passkeySignup(applicant);
  const { recoveryCodes } = await owner.finishPasskeySignup(
    applicant,
    step.transaction,
    key.create(step.options),
    'Test key',
  );
  const signIn = async () => {
    const client = open();
    const { transaction, options } = await client.passkeyLogin();
    await client.finishLogin(transaction, key.get(options));
    return client;
  };
  /** Makes every login older than the ten minutes that sensitive changes accept. */
  const wait = () => platform.db.run('UPDATE sessions SET created=created-11*60*1000');
  return { platform, open, owner, applicant, recoveryCodes, signIn, wait, send };
}

it('sets up a server with a passkey and no password', async () => {
  const { platform, open, owner, applicant, recoveryCodes, signIn } = await setup();
  expect(await owner.account()).toMatchObject({ email, name: 'zoe', admin: true });
  expect(await owner.passkeys()).toMatchObject({
    keys: [{ label: 'Test key' }],
    hasPassword: false,
    recoveryCodes: 6,
  });
  expect(recoveryCodes).toHaveLength(6);
  expect(recoveryCodes[0]).toMatch(/^([0-9a-f]{4}-){4}[0-9a-f]{4}$/);
  expect(await (await signIn()).account()).toMatchObject({ email });

  // The link worked once, and the stored marker is not a password.
  await expect(open().passkeySignup(applicant)).rejects.toMatchObject({ status: 403 });
  for (const guess of ['passkey-only', ' '])
    await expect(open().login(email, guess)).rejects.toMatchObject({ status: 401 });
  expect(await platform.db.all('SELECT 1 FROM users')).toHaveLength(1);
});

it('does not create an account for another email or with a reused reply', async () => {
  const { platform, open, owner, send } = await setup();
  const invite = async (address: string) => {
    const { token } = await send(owner, 'auth/invites', { email: address });
    return { email: address, invite: token! };
  };
  const [ann, bob] = [await invite('ann@example.test'), await invite('bob@example.test')];
  const key = authenticator(platform.origin);
  const step = await open().passkeySignup(ann);
  const reply = key.create(step.options);
  await expect(open().finishPasskeySignup(bob, step.transaction, reply)).rejects.toMatchObject({
    status: 401,
  });
  await expect(open().finishPasskeySignup(ann, step.transaction, reply)).rejects.toMatchObject({
    status: 401,
  });
  const again = await open().passkeySignup(ann);
  const member = open();
  await member.finishPasskeySignup(ann, again.transaction, key.create(again.options));
  expect(await member.account()).toMatchObject({ email: ann.email, admin: false });
  await expect(open().passkeySignup({ ...bob, email })).rejects.toMatchObject({ status: 403 });
});

it('asks an account without a password for a recent login', async () => {
  const { platform, open, owner, signIn, wait, send } = await setup();
  const { code } = await owner.pairDevice();
  const phone = open();
  const { deviceKey } = await phone.claimDevice(code);
  phone.credentials = await phone.deviceSession(deviceKey);
  // Whoever scanned the code cannot change how the owner signs in.
  await expect(phone.enroll()).rejects.toMatchObject({ message: 'recent_login_required' });
  await expect(phone.createRecoveryCodes()).rejects.toMatchObject({ status: 403 });

  await owner.enroll();
  await wait();
  await expect(owner.enroll()).rejects.toMatchObject({ message: 'recent_login_required' });
  const recent = await signIn();
  await recent.enroll();
  const [key] = (await recent.passkeys()).keys;
  await expect(send(recent, 'auth/passkeys/remove', { id: key!.id })).rejects.toMatchObject({
    message: 'cannot_remove_key',
  });
  await expect(send(recent, 'auth/passkeys/policy', { requireBoth: true })).rejects.toMatchObject({
    message: 'password_required',
  });

  await send(recent, 'me/password', { password: 'a new password' });
  const changed = open();
  await changed.login(email, 'a new password');
  expect((await changed.passkeys()).hasPassword).toBe(true);
  await expect(changed.enroll()).rejects.toMatchObject({ message: 'invalid_credentials' });
  expect(await platform.db.all('SELECT 1 FROM users')).toHaveLength(1);
});

it('signs in once with each recovery code', async () => {
  const { platform, open, owner, recoveryCodes } = await setup();
  const [first, second, third] = recoveryCodes as [string, string, string];
  const back = open();
  await back.signInWithRecoveryCode(email, first.toUpperCase().replaceAll('-', ' '));
  // The person can add a new passkey right away.
  await back.enroll();
  await expect(open().signInWithRecoveryCode(email, first)).rejects.toMatchObject({ status: 401 });
  await expect(open().signInWithRecoveryCode('other@example.test', second)).rejects.toMatchObject({
    status: 401,
  });

  await owner.createRecoveryCodes();
  await expect(open().signInWithRecoveryCode(email, second)).rejects.toMatchObject({ status: 401 });
  expect((await owner.passkeys()).recoveryCodes).toBe(6);

  // One code never replaces both steps of a two-step account.
  const { recoveryCodes: next } = await owner.createRecoveryCodes();
  await platform.db.run('UPDATE users SET require_key=1');
  await expect(open().signInWithRecoveryCode(email, next[0]!)).rejects.toMatchObject({
    status: 401,
  });
  expect(third).not.toBe(second);
});
