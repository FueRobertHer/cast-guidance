import type { Page } from '@playwright/test';

/**
 * Raw IndexedDB reads of the app's Dexie database. The database is opened with
 * no version, so these never depend on (or bump) the schema; if it does not
 * exist yet, the open is aborted rather than creating an empty one Dexie
 * would then have to upgrade.
 */
interface Query {
  store: string;
  kind: 'get' | 'getAll' | 'count';
  key?: string | number;
  index?: string;
}

async function query<T>(page: Page, q: Query): Promise<T> {
  const result: unknown = await page.evaluate(
    ({ store, kind, key, index }) =>
      new Promise<unknown>((resolve, reject) => {
        const empty = kind === 'count' ? 0 : kind === 'getAll' ? [] : undefined;
        const open = indexedDB.open('cast-guidance');
        open.onupgradeneeded = () => {
          open.transaction?.abort();
          resolve(empty);
        };
        open.onerror = () => {
          // The abort above lands here too; it has already resolved.
          if (open.error?.name !== 'AbortError') reject(open.error);
        };
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains(store)) {
            db.close();
            resolve(empty);
            return;
          }
          const tx = db.transaction(store, 'readonly');
          const source =
            index === undefined ? tx.objectStore(store) : tx.objectStore(store).index(index);
          const req =
            kind === 'get'
              ? source.get(key as string | number)
              : kind === 'count'
                ? source.count(key)
                : source.getAll(key);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
          tx.oncomplete = () => db.close();
        };
      }),
    q,
  );
  return result as T;
}

/** A stored homebrew file's row, as far as the specs read it. */
export interface StoredHomebrewFile {
  id: string;
  fileName: string;
  [field: string]: unknown;
}

/** Every stored homebrew file's row. */
export function getHomebrewFiles(page: Page): Promise<StoredHomebrewFile[]> {
  return query<StoredHomebrewFile[]>(page, { store: 'homebrewFiles', kind: 'getAll' });
}

/** Cached data files for one release tag. */
export function countDataFiles(page: Page, tag: string): Promise<number> {
  return query<number>(page, { store: 'dataFiles', kind: 'count', index: 'tag', key: tag });
}

/** The paths cached for one release tag, sorted. */
export async function cachedPaths(page: Page, tag: string): Promise<string[]> {
  const rows = await query<Array<{ path: string }>>(page, {
    store: 'dataFiles',
    kind: 'getAll',
    index: 'tag',
    key: tag,
  });
  return rows.map((r) => r.path).sort();
}

/** A row of the `settings` store, unwrapped. */
export async function getSetting<T = unknown>(page: Page, key: string): Promise<T | undefined> {
  const row = await query<{ value: T } | undefined>(page, { store: 'settings', kind: 'get', key });
  return row?.value;
}

/**
 * Writes a row of the `settings` store, as the app stores it, for state a test
 * cannot reach through the UI in reasonable time (a remembered release list
 * gone stale, a launch counter). Fails if the database or store is missing:
 * the app must have booted first.
 */
export async function putSetting(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(
    ({ key, value }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('cast-guidance');
        open.onupgradeneeded = () => {
          open.transaction?.abort();
          reject(new Error('putSetting: the app database does not exist yet'));
        };
        open.onerror = () => {
          if (open.error?.name !== 'AbortError') reject(open.error);
        };
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('settings', 'readwrite');
          tx.objectStore('settings').put({ key, value });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { key, value },
  );
}

/** Just the fields the specs read; the stored document has many more. */
export interface StoredCharacter {
  id: string;
  name: string;
  play: { conditions: Array<{ id: string; level?: number }> };
  [field: string]: unknown;
}

export function getCharacter(page: Page, id: string): Promise<StoredCharacter | undefined> {
  return query<StoredCharacter | undefined>(page, { store: 'characters', kind: 'get', key: id });
}

/**
 * Writes a whole character row, as another tab would save one, for state a
 * test cannot reach through a second page in reasonable time. A raw write
 * fires none of Dexie's change events, so the app's tabs do not refresh from
 * it: the next save of a tab holding the character is refused. Fails if the
 * database or store is missing.
 */
export async function putCharacterRow(page: Page, row: StoredCharacter): Promise<void> {
  await page.evaluate(
    (row) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('cast-guidance');
        open.onupgradeneeded = () => {
          open.transaction?.abort();
          reject(new Error('putCharacterRow: the app database does not exist yet'));
        };
        open.onerror = () => {
          if (open.error?.name !== 'AbortError') reject(open.error);
        };
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('characters', 'readwrite');
          tx.objectStore('characters').put(row);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    row,
  );
}

/** Stored homebrew files, any state. */
export function countHomebrewFiles(page: Page): Promise<number> {
  return query<number>(page, { store: 'homebrewFiles', kind: 'count' });
}

export function listCharacters(page: Page): Promise<StoredCharacter[]> {
  return query<StoredCharacter[]>(page, { store: 'characters', kind: 'getAll' });
}

/**
 * Creates the app's database as version 6 of its schema left it, holding
 * `settings`, as a device that last ran a build before version 7 would have
 * it. Run from a page of the app's origin that is not the app (`/favicon.svg`),
 * before the app has ever opened the database, so the app's next open
 * upgrades it. The stores and indexes are the ones `src/db/db.ts` declares up
 * to version 6; Dexie stores its version times ten.
 */
export async function seedVersion6Database(
  page: Page,
  settings: ReadonlyArray<{ key: string; value: unknown }>,
): Promise<void> {
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('cast-guidance', 60);
        open.onupgradeneeded = () => {
          const db = open.result;
          const store = (name: string, keyPath: string, indexes: Array<string | string[]> = []) => {
            const s = db.createObjectStore(name, { keyPath });
            for (const index of indexes) {
              const indexName = Array.isArray(index) ? `[${index.join('+')}]` : index;
              s.createIndex(indexName, index);
            }
          };
          store('dataFiles', 'key', ['tag', 'pack', 'bytes']);
          store('dataMeta', 'id');
          store('characters', 'id', ['name', 'updatedAt']);
          store('homebrewFiles', 'id', ['enabled', 'addedAt']);
          store('homebrewJson', 'id');
          store('searchIndexes', 'key');
          store('settings', 'key');
          store('rollLog', 'id', ['at', 'charId']);
          store('characterHistory', 'id', ['charId', 'at', ['charId', 'at']]);
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('settings', 'readwrite');
          for (const row of rows) tx.objectStore('settings').put(row);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [...settings],
  );
}
