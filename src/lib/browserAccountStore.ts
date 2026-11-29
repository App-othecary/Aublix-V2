import {
  Audiobook,
  ListeningProgress,
  PublicProfilePreview,
  SavedBook,
  UserProfile,
} from '../types/audiobook';

const DB_NAME = 'aublix_accounts_v1';
const DB_VERSION = 1;
const STORE_USERS = 'users';
const STORE_LIBRARY = 'saved_books';
const STORE_PROGRESS = 'progress';

interface StoredLocalAccount {
  id: string;
  email: string;
  emailVisible: boolean;
  displayName: string;
  bio: string;
  avatarUrl: string;
  passwordHash: string;
  salt: string;
  maturePasswordHash: string;
  matureSalt: string;
  profileCompleted: boolean;
  createdAt: string;
}

interface StoredSavedBookRow {
  key: string;
  userId: string;
  bookId: string;
  savedAt: string;
  bookSnapshot: Audiobook;
}

interface StoredProgressRow extends ListeningProgress {
  key: string;
  userId: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_USERS)) {
        const users = db.createObjectStore(STORE_USERS, { keyPath: 'id' });
        users.createIndex('email', 'email', { unique: true });
      }
      if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
        const lib = db.createObjectStore(STORE_LIBRARY, { keyPath: 'key' });
        lib.createIndex('userId', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
        const prog = db.createObjectStore(STORE_PROGRESS, { keyPath: 'key' });
        prog.createIndex('userId', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashSecret(secret: string, existingSalt?: string): Promise<{ hash: string; salt: string }> {
  const saltBytes = existingSalt
    ? new Uint8Array(existingSalt.match(/.{1,2}/g)?.map((h) => parseInt(h, 16)) || [])
    : crypto.getRandomValues(new Uint8Array(16));
  const salt = existingSalt || toHex(saltBytes);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return { hash: toHex(new Uint8Array(bits)), salt };
}

async function verifySecret(secret: string, storedHash: string, salt: string): Promise<boolean> {
  if (!storedHash || !salt) return false;
  const { hash } = await hashSecret(secret, salt);
  if (hash.length !== storedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) {
    diff |= hash.charCodeAt(i) ^ storedHash.charCodeAt(i);
  }
  return diff === 0;
}

function toClientProfile(u: StoredLocalAccount): UserProfile {
  return {
    id: u.id,
    email: u.email,
    emailVisible: Boolean(u.emailVisible),
    displayName: u.displayName || 'Reader',
    bio: u.bio || '',
    avatarUrl: u.avatarUrl || '',
    hasMaturePassword: Boolean(u.maturePasswordHash),
    profileCompleted: Boolean(u.profileCompleted || u.bio || u.avatarUrl),
    authProvider: 'local',
  };
}

function runTx<T>(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Database transaction failed'));
  });
}

function getAllByIndex<T>(
  db: IDBDatabase,
  storeName: string,
  indexName: string,
  value: string
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const idx = store.index(indexName);
    const req = idx.getAll(value);
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error || new Error('Query failed'));
  });
}

const memUsers = new Map<string, StoredLocalAccount>();
const memLibrary = new Map<string, StoredSavedBookRow>();
const memProgress = new Map<string, StoredProgressRow>();

async function safeOpenDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    return await openDb();
  } catch {
    return null;
  }
}

export async function browserSignUp(
  email: string,
  password: string,
  displayName?: string
): Promise<{ profile?: UserProfile; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const db = await safeOpenDb();
  let existing: StoredLocalAccount | undefined;
  if (db) {
    existing = await runTx<StoredLocalAccount | undefined>(db, STORE_USERS, 'readonly', (s) =>
      s.index('email').get(cleanEmail)
    );
  } else {
    existing = Array.from(memUsers.values()).find((u) => u.email === cleanEmail);
  }
  if (existing) {
    return { error: 'An account with this email already exists. Please sign in instead.' };
  }

  const { hash, salt } = await hashSecret(password);
  const newAccount: StoredLocalAccount = {
    id: crypto.randomUUID(),
    email: cleanEmail,
    emailVisible: false,
    displayName: displayName?.trim() || cleanEmail.split('@')[0] || 'Reader',
    bio: '',
    avatarUrl: '',
    passwordHash: hash,
    salt,
    maturePasswordHash: '',
    matureSalt: '',
    profileCompleted: false,
    createdAt: new Date().toISOString(),
  };
  if (db) {
    await runTx(db, STORE_USERS, 'readwrite', (s) => s.add(newAccount));
  } else {
    memUsers.set(newAccount.id, newAccount);
  }
  return { profile: toClientProfile(newAccount) };
}

export async function browserSignIn(
  email: string,
  password: string
): Promise<{ profile?: UserProfile; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const db = await safeOpenDb();
  const user = db
    ? await runTx<StoredLocalAccount | undefined>(db, STORE_USERS, 'readonly', (s) =>
        s.index('email').get(cleanEmail)
      )
    : Array.from(memUsers.values()).find((u) => u.email === cleanEmail);

  if (!user || !(await verifySecret(password, user.passwordHash, user.salt))) {
    return { error: 'Invalid email or password.' };
  }
  return { profile: toClientProfile(user) };
}

export async function browserSaveProfile(
  userId: string,
  input: {
    displayName: string;
    bio: string;
    email: string;
    emailVisible: boolean;
    avatarUrl: string;
    maturePassword?: string;
    clearMaturePassword?: boolean;
  }
): Promise<{ profile?: UserProfile; error?: string }> {
  const db = await safeOpenDb();
  const user = db
    ? await runTx<StoredLocalAccount | undefined>(db, STORE_USERS, 'readonly', (s) =>
        s.get(userId)
      )
    : memUsers.get(userId);
  if (!user) {
    return { error: 'Account not found. Please sign in again.' };
  }

  user.displayName = input.displayName.trim().slice(0, 60) || user.displayName;
  user.bio = input.bio.trim().slice(0, 280);
  if (input.email) {
    user.email = input.email.trim().toLowerCase().slice(0, 160);
  }
  user.emailVisible = Boolean(input.emailVisible);
  user.avatarUrl = input.avatarUrl || '';
  if (input.clearMaturePassword) {
    user.maturePasswordHash = '';
    user.matureSalt = '';
  } else if (input.maturePassword && input.maturePassword.length >= 4) {
    const { hash, salt } = await hashSecret(input.maturePassword);
    user.maturePasswordHash = hash;
    user.matureSalt = salt;
  }
  user.profileCompleted = true;

  if (db) {
    await runTx(db, STORE_USERS, 'readwrite', (s) => s.put(user));
  } else {
    memUsers.set(user.id, user);
  }
  return { profile: toClientProfile(user) };
}

export async function browserListPublicProfiles(): Promise<PublicProfilePreview[]> {
  try {
    const db = await safeOpenDb();
    const all = db
      ? await runTx<StoredLocalAccount[]>(db, STORE_USERS, 'readonly', (s) => s.getAll())
      : Array.from(memUsers.values());
    return all
      .filter((u) => Boolean(u.profileCompleted || u.bio || u.avatarUrl))
      .slice(-12)
      .reverse()
      .map((u) => ({
        id: u.id,
        displayName: u.displayName || 'Reader',
        bio: u.bio || '',
        avatarUrl: u.avatarUrl || '',
        email: u.emailVisible && u.email ? u.email : null,
        emailVisible: Boolean(u.emailVisible),
      }));
  } catch {
    return [];
  }
}

export async function browserUnlockMature(
  userId: string | undefined,
  password: string
): Promise<{ unlocked?: boolean; hasMaturePassword?: boolean; error?: string }> {
  if (!userId) {
    return { unlocked: true, hasMaturePassword: false };
  }
  const db = await safeOpenDb();
  const user = db
    ? await runTx<StoredLocalAccount | undefined>(db, STORE_USERS, 'readonly', (s) =>
        s.get(userId)
      )
    : memUsers.get(userId);
  if (!user) {
    return { unlocked: true, hasMaturePassword: false };
  }
  if (!user.maturePasswordHash || !user.matureSalt) {
    const { hash, salt } = await hashSecret(password);
    user.maturePasswordHash = hash;
    user.matureSalt = salt;
    if (db) {
      await runTx(db, STORE_USERS, 'readwrite', (s) => s.put(user));
    } else {
      memUsers.set(user.id, user);
    }
    return { unlocked: true, hasMaturePassword: true };
  }
  const valid = await verifySecret(password, user.maturePasswordHash, user.matureSalt);
  if (!valid) {
    return { error: 'Incorrect password for mature titles.' };
  }
  return { unlocked: true, hasMaturePassword: true };
}

export async function browserLoadUserData(userId: string): Promise<{
  savedBooks: SavedBook[];
  progressMap: Record<string, ListeningProgress>;
}> {
  const db = await safeOpenDb();
  const [libRows, progRows] = db
    ? await Promise.all([
        getAllByIndex<StoredSavedBookRow>(db, STORE_LIBRARY, 'userId', userId),
        getAllByIndex<StoredProgressRow>(db, STORE_PROGRESS, 'userId', userId),
      ])
    : [
        Array.from(memLibrary.values()).filter((r) => r.userId === userId),
        Array.from(memProgress.values()).filter((r) => r.userId === userId),
      ];
  const savedBooks: SavedBook[] = libRows
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .map((r) => ({
      bookId: r.bookId,
      savedAt: r.savedAt,
      bookSnapshot: r.bookSnapshot,
    }));
  const progressMap: Record<string, ListeningProgress> = {};
  for (const r of progRows) {
    progressMap[r.bookId] = r;
  }
  return { savedBooks, progressMap };
}

export async function browserSaveBook(userId: string, item: SavedBook): Promise<void> {
  const db = await safeOpenDb();
  const row: StoredSavedBookRow = {
    key: `${userId}:${item.bookId}`,
    userId,
    bookId: item.bookId,
    savedAt: item.savedAt,
    bookSnapshot: item.bookSnapshot,
  };
  if (db) {
    await runTx(db, STORE_LIBRARY, 'readwrite', (s) => s.put(row));
  } else {
    memLibrary.set(row.key, row);
  }
}

export async function browserDeleteBook(userId: string, bookId: string): Promise<void> {
  const db = await safeOpenDb();
  if (db) {
    await runTx(db, STORE_LIBRARY, 'readwrite', (s) => s.delete(`${userId}:${bookId}`));
  } else {
    memLibrary.delete(`${userId}:${bookId}`);
  }
}

export async function browserUpsertProgress(
  userId: string,
  entry: ListeningProgress
): Promise<void> {
  const db = await safeOpenDb();
  const row: StoredProgressRow = {
    ...entry,
    key: `${userId}:${entry.bookId}`,
    userId,
  };
  if (db) {
    await runTx(db, STORE_PROGRESS, 'readwrite', (s) => s.put(row));
  } else {
    memProgress.set(row.key, row);
  }
}
