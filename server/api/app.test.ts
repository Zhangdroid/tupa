import { expect, it, vi } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';

it('reports a storage failure without copying private adapter details into logs or responses', async () => {
  const { platform, app, client } = await fixture();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    platform.db.all = async () => {
      throw Object.assign(new Error('D1_ERROR: private record value'), {
        name: 'private adapter detail',
      });
    };
    const response = await app.request('/v1/me', {
      headers: { Authorization: 'Bearer ' + client.credentials.accessToken },
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'internal_error' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('D1_ERROR'));
    expect(JSON.stringify(log.mock.calls)).not.toContain('private');
  } finally {
    log.mockRestore();
  }
});
