import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { AVATAR_SIZE, AvatarStore, checkImageFile, coverCrop } from '../src/ui/avatarStore';

const png = (text: string) => new Blob([text], { type: 'image/png' });
const textOf = (b: Blob | null) => (b ? b.text() : Promise.resolve(null));

describe('custom avatar storage', () => {
  it('stores, lists, replaces and removes pictures by persona id', async () => {
    const s = new AvatarStore(new IDBFactory());
    expect(await s.persistent()).toBe(true);
    expect(await s.get('chess')).toBeNull();
    await s.set('chess', png('one'));
    await s.set('flick', png('two'));
    expect(await textOf(await s.get('chess'))).toBe('one');
    await s.set('chess', png('three'));
    const all = await s.all();
    expect([...all.keys()].sort()).toEqual(['chess', 'flick']);
    expect(await textOf(all.get('chess')!)).toBe('three');
    await s.remove('chess');
    expect(await s.get('chess')).toBeNull();
    expect([...(await s.all()).keys()]).toEqual(['flick']);
  });

  it('keeps pictures across a reload (a new store on the same database)', async () => {
    const idb = new IDBFactory();
    await new AvatarStore(idb).set('old-bertram', png('kept'));
    expect(await textOf(await new AvatarStore(idb).get('old-bertram'))).toBe('kept');
  });

  it('works for this visit only when IndexedDB is missing', async () => {
    const s = new AvatarStore(undefined);
    expect(await s.persistent()).toBe(false);
    await s.set('chess', png('mem'));
    expect(await textOf(await s.get('chess'))).toBe('mem');
    await s.remove('chess');
    expect((await s.all()).size).toBe(0);
  });

  it('crops the centred square of any image', () => {
    expect(coverCrop(400, 300)).toEqual({ sx: 50, sy: 0, side: 300 });
    expect(coverCrop(300, 500)).toEqual({ sx: 0, sy: 100, side: 300 });
    expect(coverCrop(128, 128)).toEqual({ sx: 0, sy: 0, side: 128 });
    expect(AVATAR_SIZE).toBe(128);
  });

  it('accepts images only, up to 20 MB', () => {
    expect(checkImageFile({ type: 'image/png', size: 1000 })).toBeNull();
    expect(checkImageFile({ type: 'image/jpeg', size: 5e6 })).toBeNull();
    expect(checkImageFile({ type: 'image/svg+xml', size: 1000 })).toMatch(/PNG/);
    expect(checkImageFile({ type: 'text/html', size: 10 })).toMatch(/PNG/);
    expect(checkImageFile({ type: 'image/png', size: 21 * 1024 * 1024 })).toMatch(/20 MB/);
  });
});
