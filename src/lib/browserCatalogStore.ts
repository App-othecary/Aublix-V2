import { Audiobook } from '../types/audiobook';

const DB_NAME = 'aublix_catalog_v1';
const DB_VERSION = 1;
const STORE_BOOKS = 'discovered_books';

const memBooks = new Map<string, Audiobook>();

function openCatalogDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_BOOKS)) {
          db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadBrowserCatalogBooks(): Promise<Audiobook[]> {
  const db = await openCatalogDb();
  if (!db) {
    return Array.from(memBooks.values());
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BOOKS, 'readonly');
      const store = tx.objectStore(STORE_BOOKS);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as Audiobook[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveBrowserCatalogBooks(books: Audiobook[]): Promise<void> {
  if (!books.length) return;
  for (const b of books) {
    memBooks.set(b.id, b);
  }
  const db = await openCatalogDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_BOOKS, 'readwrite');
      const store = tx.objectStore(STORE_BOOKS);
      for (const b of books) {
        store.put(b);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
