// Your own pictures for the bot characters. A picture is resized to 128 px,
// kept in this browser's IndexedDB (database "chss", store "avatars", keyed by
// persona id) and never sent anywhere.

export const AVATAR_SIZE = 128;
const DB_NAME = 'chss';
const STORE = 'avatars';

export interface StoredAvatar {
  id: string;
  blob: Blob;
  updated: number;
}

/** Biggest centred square of a w x h image: the crop that fills a square avatar. */
export function coverCrop(w: number, h: number): { sx: number; sy: number; side: number } {
  const side = Math.max(1, Math.min(w, h));
  return { sx: Math.round((w - side) / 2), sy: Math.round((h - side) / 2), side };
}

/** Accepts common image types only, up to 20 MB. Returns a reason when it refuses. */
export function checkImageFile(file: { type: string; size: number }): string | null {
  if (!/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(file.type)) return 'Choose a PNG, JPEG, WebP, GIF, BMP or AVIF image.';
  if (file.size > 20 * 1024 * 1024) return 'That image is larger than 20 MB.';
  return null;
}

/** Decodes an image file and draws it, cropped to a square, at size x size. Browser only. */
export async function resizeImage(file: Blob, size = AVATAR_SIZE): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    const { sx, sy, side } = coverCrop(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('No 2D canvas.');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image.'))), 'image/png'),
    );
  } finally {
    bmp.close?.();
  }
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * Avatar pictures by persona id. Uses IndexedDB when the browser has it;
 * otherwise (or if opening fails, e.g. private mode) keeps them in memory for this visit.
 */
export class AvatarStore {
  private db: Promise<IDBDatabase | null>;
  private memory = new Map<string, StoredAvatar>();

  constructor(idb: IDBFactory | undefined = globalThis.indexedDB) {
    this.db = idb ? this.open(idb) : Promise.resolve(null);
  }

  private open(idb: IDBFactory): Promise<IDBDatabase | null> {
    return new Promise((resolve) => {
      try {
        const r = idb.open(DB_NAME, 1);
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'id' });
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => resolve(null);
        r.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  /** True when pictures survive a reload (IndexedDB is available). */
  async persistent(): Promise<boolean> {
    return !!(await this.db);
  }

  async get(id: string): Promise<Blob | null> {
    const db = await this.db;
    if (!db) return this.memory.get(id)?.blob ?? null;
    const v = (await req(db.transaction(STORE).objectStore(STORE).get(id))) as StoredAvatar | undefined;
    return v?.blob ?? null;
  }

  async all(): Promise<Map<string, Blob>> {
    const db = await this.db;
    const list = db ? ((await req(db.transaction(STORE).objectStore(STORE).getAll())) as StoredAvatar[]) : [...this.memory.values()];
    return new Map(list.map((v) => [v.id, v.blob]));
  }

  async set(id: string, blob: Blob): Promise<void> {
    const v: StoredAvatar = { id, blob, updated: Date.now() };
    const db = await this.db;
    if (!db) {
      this.memory.set(id, v);
      return;
    }
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(v);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async remove(id: string): Promise<void> {
    const db = await this.db;
    if (!db) {
      this.memory.delete(id);
      return;
    }
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}
