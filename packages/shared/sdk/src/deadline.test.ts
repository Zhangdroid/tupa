import { expect, it, vi } from 'vite-plus/test';
import { TupaClient } from './index';

it.each(['headers', 'body'] as const)(
  'bounds a stalled inventory read at the %s',
  async (stage) => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | null | undefined;
      const transport = vi.fn<typeof fetch>((_, init) => {
        signal = init?.signal;
        return stage === 'headers'
          ? new Promise<Response>(() => {})
          : Promise.resolve(new Response(new ReadableStream()));
      });
      const client = new TupaClient('https://example.test', { accessToken: 'test' }, transport);
      const read = expect(client.inventoryRecords()).rejects.toThrow('request_timeout');
      await vi.advanceTimersByTimeAsync(19_999);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await read;
      expect(signal?.aborted).toBe(true);
      expect(transport).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  },
);

it('does not replay a timed out push and releases the deadline after a successful read', async () => {
  vi.useFakeTimers();
  try {
    const transport = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => new Promise<Response>(() => {}))
      .mockResolvedValueOnce(Response.json({ id: 'one' }));
    const client = new TupaClient('https://example.test', { accessToken: 'test' }, transport);
    const push = expect(client.push([])).rejects.toThrow('request_timeout');
    await vi.advanceTimersByTimeAsync(20_000);
    await push;
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await client.account()).toEqual({ id: 'one' });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it('ignores a late 401 after the deadline without renewing or replaying', async () => {
  vi.useFakeTimers();
  try {
    const late = Promise.withResolvers<Response>();
    const transport = vi.fn<typeof fetch>().mockReturnValueOnce(late.promise);
    const renew = vi.fn(async () => ({ accessToken: 'new' }));
    const client = new TupaClient(
      'https://example.test',
      { accessToken: 'test' },
      transport,
      renew,
    );
    const read = expect(client.account()).rejects.toThrow('request_timeout');
    await vi.advanceTimersByTimeAsync(20_000);
    await read;
    late.resolve(Response.json({ error: 'expired' }, { status: 401 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(renew).not.toHaveBeenCalled();
    expect(transport).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
