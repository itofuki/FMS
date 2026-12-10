import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './keep-alive';

const call = (auth?: string) => GET(new Request('https://fms-iput.app/api/keep-alive', { headers: auth ? { authorization: auth } : {} }));

describe('keep-alive', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', 'secret');
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('CRON_SECRET がなければ 401 で、DB にはアクセスしない', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await call()).status).toBe(401);
    expect((await call('Bearer wrong')).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('CRON_SECRET が設定されていなければ、だれも呼べない', async () => {
    vi.stubEnv('CRON_SECRET', '');
    vi.stubGlobal('fetch', vi.fn());
    expect((await call('Bearer ')).status).toBe(401);
  });

  it('正しければ keep_alive() を呼び、時刻を返す', async () => {
    const fetchMock = vi.fn(async () => new Response('"2026-12-10T18:00:00+00:00"', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await call('Bearer secret');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, last_at: '2026-12-10T18:00:00+00:00' });
    expect(fetchMock).toHaveBeenCalledWith('https://example.supabase.co/rest/v1/rpc/keep_alive', expect.objectContaining({ method: 'POST' }));
  });

  it('DB への問い合わせが失敗したら 502', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response('paused', { status: 503 })));
    expect((await call('Bearer secret')).status).toBe(502);
  });
});
