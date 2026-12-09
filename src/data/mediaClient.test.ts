import { describe, expect, it } from 'vitest';
import { createMediaClient } from './mediaClient';
import { AppError } from './repo';

type Call = { url: string; init: RequestInit };
function setup(answer: (c: Call) => Response | Promise<Response>, token: string | null = 'jwt') {
  const calls: Call[] = [];
  let t = 1_000_000;
  const client = createMediaClient('https://media.test/', async () => token, (async (url: string, init: RequestInit) => {
    const c = { url, init };
    calls.push(c);
    return answer(c);
  }) as typeof fetch, () => t);
  return { client, calls, advance: (ms: number) => { t += ms; } };
}
const signed = (exp: number) => () => Response.json({ url: `https://media.test/o/p?exp=${exp}`, expiresAt: new Date(exp).toISOString() });

describe('media client', () => {
  it('uploads with the user\'s token and returns the stored path', async () => {
    const { client, calls } = setup(() => Response.json({ path: 's/meetings/2027/x.jpg' }, { status: 201 }));
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
    expect(await client.upload('s', 'meetings', blob)).toBe('s/meetings/2027/x.jpg');
    expect(calls[0]!.url).toBe('https://media.test/upload?school=s&kind=meetings');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer jwt');
    expect((calls[0]!.init.headers as Record<string, string>)['Content-Type']).toBe('image/jpeg');
  });

  it('shows the Worker\'s message, and marks an expired subscription', async () => {
    const { client } = setup(() => Response.json({ error: 'Langganan sekolah telah tamat.' }, { status: 402 }));
    const err = await client.upload('s', 'meetings', new Blob(['x'])).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).message).toBe('Langganan sekolah telah tamat.');
    expect((err as AppError).code).toBe('subscription');
  });

  it('asks for a signed URL once while it is fresh, and once for simultaneous requests', async () => {
    const { client, calls, advance } = setup(signed(1_000_000 + 3_600_000));
    const [a, b] = await Promise.all([client.url('p'), client.url('p')]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(1);
    advance(50 * 60_000);
    await client.url('p');
    expect(calls).toHaveLength(1);
    advance(6 * 60_000); // within 5 minutes of expiry: renewed
    await client.url('p');
    expect(calls).toHaveLength(2);
  });

  it('does not keep a failed answer', async () => {
    let n = 0;
    const { client, calls } = setup(() => (n++ === 0 ? Response.json({ error: 'x' }, { status: 503 }) : signed(9_999_999_999)()));
    await expect(client.url('p')).rejects.toBeInstanceOf(AppError);
    expect(await client.url('p')).toContain('/o/p');
    expect(calls).toHaveLength(2);
  });

  it('needs a session, and reports a network failure plainly', async () => {
    await expect(setup(signed(1), null).client.url('p')).rejects.toMatchObject({ code: 'auth' });
    const { client } = setup(() => { throw new TypeError('Failed to fetch'); });
    await expect(client.url('p')).rejects.toMatchObject({ code: 'network', message: 'Tiada sambungan internet. Cuba lagi.' });
  });
});
