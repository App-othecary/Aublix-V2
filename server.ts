import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
const TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface StoredUser {
  id: string;
  email: string;
  emailVisible: boolean;
  displayName: string;
  bio: string;
  avatarUrl: string;
  passwordHash: string;
  salt: string;
  maturePasswordHash?: string;
  matureSalt?: string;
  profileCompleted?: boolean;
  createdAt: string;
}

interface StoredSavedBook {
  userId: string;
  bookId: string;
  savedAt: string;
  bookSnapshot: unknown;
}

interface StoredProgress {
  userId: string;
  bookId: string;
  chapterIndex: number;
  chapterTitle: string;
  positionSeconds: number;
  chapterDurationSeconds: number;
  totalElapsedSeconds: number;
  totalBookDurationSeconds: number;
  playbackSpeed: number;
  completed: boolean;
  lastListenedAt: string;
  bookSnapshot?: unknown;
}

interface LocalStore {
  users: StoredUser[];
  savedBooks: StoredSavedBook[];
  progress: StoredProgress[];
  catalogBooks: Array<Record<string, unknown>>;
}

let memoryStore: LocalStore | null = null;

function ensureStore(): LocalStore {
  if (memoryStore) return memoryStore;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      const empty: LocalStore = {
        users: [],
        savedBooks: [],
        progress: [],
        catalogBooks: [],
      };
      fs.writeFileSync(STORE_PATH, JSON.stringify(empty, null, 2), 'utf8');
      memoryStore = empty;
      return memoryStore;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalStore>;
    memoryStore = {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      savedBooks: Array.isArray(parsed.savedBooks) ? parsed.savedBooks : [],
      progress: Array.isArray(parsed.progress) ? parsed.progress : [],
      catalogBooks: Array.isArray(parsed.catalogBooks) ? parsed.catalogBooks : [],
    };
    return memoryStore;
  } catch {
    memoryStore = { users: [], savedBooks: [], progress: [], catalogBooks: [] };
    return memoryStore;
  }
}

function saveStore(store: LocalStore): void {
  memoryStore = store;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Keep operating in memoryStore if deployed on a read-only filesystem
  }
}

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  if (!storedHash || !salt) return false;
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signToken(payload: { sub: string }): string {
  const data = Buffer.from(
    JSON.stringify({
      ...payload,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 14,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): { sub: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return { sub: parsed.sub };
  } catch {
    return null;
  }
}

function sanitizeAvatarUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Allow only compact raster image data URLs (never SVG or javascript:)
  if (
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed) &&
    trimmed.length <= 450_000
  ) {
    return trimmed;
  }
  return '';
}

function toClientProfile(u: StoredUser) {
  return {
    id: u.id,
    email: u.email || '',
    emailVisible: Boolean(u.emailVisible),
    displayName: u.displayName || 'Reader',
    bio: u.bio || '',
    avatarUrl: u.avatarUrl || '',
    hasMaturePassword: Boolean(u.maturePasswordHash),
    profileCompleted: Boolean(u.profileCompleted || u.bio || u.avatarUrl),
    authProvider: 'local' as const,
  };
}

function toPublicProfile(u: StoredUser) {
  const visible = Boolean(u.emailVisible);
  return {
    id: u.id,
    displayName: u.displayName || 'Reader',
    bio: u.bio || '',
    avatarUrl: u.avatarUrl || '',
    email: visible && u.email ? u.email : null,
    emailVisible: visible,
  };
}

interface AuthedRequest extends express.Request {
  authUserId?: string;
}

function extractBearerUserId(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  const claims = verifyToken(token);
  return claims?.sub || null;
}

function requireAuth(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  const userId = extractBearerUserId(req);
  if (!userId) {
    res.status(401).json({ error: 'Profile session required.' });
    return;
  }
  req.authUserId = userId;
  next();
}

// In-memory cache for Internet Archive queries
const archiveCache = new Map<string, { expiresAt: number; data: unknown }>();
const CACHE_TTL_MS = 1000 * 60 * 15;

function parseSeconds(raw: string | number | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed));
  const parts = trimmed.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + Math.round(parts[2]);
  if (parts.length === 2) return parts[0] * 60 + Math.round(parts[1]);
  return 0;
}

function cleanText(input: unknown, fallback = ''): string {
  if (Array.isArray(input)) return cleanText(input[0], fallback);
  if (typeof input !== 'string') return fallback;
  return input
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapSubjectToGenre(subjectRaw: string): string {
  const s = subjectRaw.toLowerCase();
  if (s.includes('mystery') || s.includes('horror') || s.includes('gothic') || s.includes('detective')) {
    return 'Mystery & Gothic';
  }
  if (s.includes('philosophy') || s.includes('ethics') || s.includes('stoic') || s.includes('religion')) {
    return 'Philosophy';
  }
  if (s.includes('science fiction') || s.includes('fantasy') || s.includes('adventure')) {
    return 'Sci-Fi & Fantasy';
  }
  return 'Classics';
}

async function fetchArchiveTracks(identifier: string) {
  if (!/^[a-zA-Z0-9_-]{3,120}$/.test(identifier)) {
    throw new Error('Invalid identifier');
  }
  const cacheKey = `tracks:${identifier}`;
  const cached = archiveCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}/files`, {
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) {
    throw new Error(`Archive metadata failed (${res.status})`);
  }
  const json = (await res.json()) as {
    result?: Array<{
      name?: string;
      title?: string;
      track?: string;
      length?: string;
      format?: string;
    }>;
  };

  const files = json.result || [];
  let mp3Files = files.filter((f) => f.name && f.name.toLowerCase().endsWith('_64kb.mp3'));
  if (mp3Files.length === 0) {
    mp3Files = files.filter((f) => f.name && f.name.toLowerCase().endsWith('.mp3'));
  }

  const allHaveTrack = mp3Files.every((f) => Boolean(f.track && /^\d+/.test(f.track)));
  mp3Files.sort((a, b) => {
    if (allHaveTrack) {
      const ta = Number(a.track?.split('/')[0]) || 9999;
      const tb = Number(b.track?.split('/')[0]) || 9999;
      if (ta !== tb) return ta - tb;
    }
    return (a.name || '').localeCompare(b.name || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });

  const chapters = mp3Files.slice(0, 60).map((f, index) => {
    const rawName = f.name || `track_${index + 1}.mp3`;
    const fallbackTitle = rawName
      .replace(/_64kb\.mp3$/i, '')
      .replace(/\.mp3$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    return {
      id: `${identifier}-${index}`,
      index,
      title: cleanText(f.title) || fallbackTitle || `Chapter ${index + 1}`,
      durationSeconds: parseSeconds(f.length) || 600,
      audioUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(rawName).replace(/%2F/g, '/')}`,
    };
  });

  archiveCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: chapters });
  return chapters;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Runtime public configuration (never exposes private/secret Supabase keys)
  app.get('/api/config', (_req, res) => {
    const rawUrl = (
      process.env.VITE_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      ''
    ).trim();
    const rawAnonKey = (
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      ''
    ).trim();

    let isValidUrl = false;
    try {
      const parsed = new URL(rawUrl);
      isValidUrl =
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        !rawUrl.includes('your-project-ref');
    } catch {
      isValidUrl = false;
    }

    const isSecretKey =
      rawAnonKey.startsWith('sb_secret_') || rawAnonKey.includes('"service_role"');
    let isJwtServiceRole = false;
    if (rawAnonKey.startsWith('eyJ') && rawAnonKey.split('.').length === 3) {
      try {
        const claims = JSON.parse(
          Buffer.from(rawAnonKey.split('.')[1], 'base64url').toString('utf8')
        ) as { role?: string };
        if (claims.role === 'service_role') {
          isJwtServiceRole = true;
        }
      } catch {
        // Ignore malformed token payload
      }
    }

    const safeAnonKey =
      rawAnonKey && !isSecretKey && !isJwtServiceRole ? rawAnonKey : '';

    let configIssue: string | undefined;
    if (rawUrl && !isValidUrl) {
      configIssue =
        'VITE_SUPABASE_URL must be your https://<project-id>.supabase.co Project URL (not an API key).';
    } else if (isSecretKey || isJwtServiceRole) {
      configIssue =
        'VITE_SUPABASE_ANON_KEY must be your public publishable/anon key, never your secret key.';
    }

    res.json({
      supabaseUrl: isValidUrl ? rawUrl : '',
      supabaseAnonKey: safeAnonKey,
      ...(configIssue ? { configIssue } : {}),
    });
  });

  const CLOTHBOUND_PALETTE = [
    '#6E2B2E',
    '#223A54',
    '#254438',
    '#4A314D',
    '#7A4326',
    '#2C364F',
    '#4B4E2D',
    '#5A4632',
  ];

  function pickCatalogAccent(id: string): string {
    let hash = 0;
    for (let i = 0; i < id.length; i += 1) {
      hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
    }
    return CLOTHBOUND_PALETTE[hash % CLOTHBOUND_PALETTE.length];
  }

  function normalizeCatalogKey(title: string, author: string): string {
    const cleanTitle = title
      .toLowerCase()
      .replace(/,\s*by\s+.*$/i, '')
      .replace(/\s*\(version[^)]*\)/gi, '')
      .replace(/\s*\(ver[^)]*\)/gi, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const cleanAuthor = author
      .toLowerCase()
      .replace(/^sir\s+/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    return `${cleanTitle}::${cleanAuthor}`;
  }

  // Return all LibriVox audiobooks previously discovered and added to the site
  app.get('/api/catalog/books', (_req, res) => {
    const store = ensureStore();
    res.json({ books: store.catalogBooks });
  });

  // Aggregate anonymized community listening counts for the Top 10 rail (no user IDs exposed)
  app.get('/api/catalog/top10', (_req, res) => {
    const store = ensureStore();
    const grouped = new Map<
      string,
      {
        book_id: string;
        book_title: string;
        book_author: string;
        cover_url: string;
        users: Set<string>;
        latestAt: string;
      }
    >();

    for (const entry of store.progress) {
      if (!entry.bookId) continue;
      const snap = (entry.bookSnapshot || {}) as Record<string, unknown>;
      const title = typeof snap.title === 'string' && snap.title ? snap.title : entry.bookId;
      const author =
        typeof snap.author === 'string' && snap.author ? snap.author : 'Public Domain Author';
      const coverUrl = typeof snap.coverUrl === 'string' ? snap.coverUrl : '';

      const existing = grouped.get(entry.bookId);
      if (existing) {
        existing.users.add(entry.userId);
        if (entry.lastListenedAt > existing.latestAt) {
          existing.latestAt = entry.lastListenedAt;
        }
        if (!existing.cover_url && coverUrl) existing.cover_url = coverUrl;
      } else {
        grouped.set(entry.bookId, {
          book_id: entry.bookId,
          book_title: title,
          book_author: author,
          cover_url: coverUrl,
          users: new Set([entry.userId]),
          latestAt: entry.lastListenedAt || '',
        });
      }
    }

    const rows = Array.from(grouped.values())
      .map((item) => ({
        book_id: item.book_id,
        book_title: item.book_title,
        book_author: item.book_author,
        cover_url: item.cover_url,
        listener_count: item.users.size,
        latestAt: item.latestAt,
      }))
      .sort((a, b) => {
        if (b.listener_count !== a.listener_count) {
          return b.listener_count - a.listener_count;
        }
        return b.latestAt.localeCompare(a.latestAt);
      })
      .slice(0, 10)
      .map(({ latestAt: _latestAt, ...row }) => row);

    res.json({ books: rows });
  });

  // Live Public Domain Search via Internet Archive (LibriVox collection)
  // Scans LibriVox on every search and adds missing books to the site catalog
  app.get('/api/catalog/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const sanitized = rawQuery.replace(/[^a-zA-Z0-9\s'-]/g, ' ').trim();
    if (!sanitized || sanitized.length < 2 || rawQuery.length > 100) {
      res.json({ books: [], newlyAddedCount: 0 });
      return;
    }

    const cacheKey = `search:${sanitized.toLowerCase()}`;
    const cached = archiveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ books: cached.data, newlyAddedCount: 0 });
      return;
    }

    try {
      const iaQuery = `(title:(${sanitized}) OR creator:(${sanitized}) OR (${sanitized})) AND collection:librivoxaudio AND mediatype:audio AND language:(eng OR English)`;
      const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(iaQuery)}&fl[]=identifier,title,creator,description,subject,date,runtime&sort[]=downloads+desc&rows=10&output=json`;
      const response = await fetch(searchUrl, { signal: AbortSignal.timeout(4500) });
      if (!response.ok) {
        res.json({ books: [], newlyAddedCount: 0 });
        return;
      }

      const payload = (await response.json()) as {
        response?: {
          docs?: Array<{
            identifier?: string;
            title?: string;
            creator?: string | string[];
            description?: string | string[];
            subject?: string | string[];
            date?: string;
            runtime?: string;
          }>;
        };
      };

      const docs = (payload.response?.docs || []).slice(0, 6);
      const enriched = await Promise.all(
        docs.map(async (doc) => {
          const id = doc.identifier;
          if (!id || !/^[a-zA-Z0-9_-]{3,120}$/.test(id)) return null;
          try {
            const chapters = (await fetchArchiveTracks(id)) as Array<{
              durationSeconds: number;
            }>;
            if (!chapters || chapters.length === 0) return null;
            const totalDurationSeconds =
              chapters.reduce((sum, c) => sum + (c.durationSeconds || 0), 0) ||
              parseSeconds(doc.runtime) ||
              3600;
            const subjectStr = Array.isArray(doc.subject)
              ? doc.subject.join(' ')
              : String(doc.subject || '');

            return {
              id,
              archiveId: id,
              title: cleanText(doc.title, 'Untitled Audiobook').slice(0, 180),
              author: cleanText(doc.creator, 'Public Domain Author').slice(0, 120),
              narrator: 'LibriVox Volunteer',
              edition: 'LibriVox Public Domain',
              year: Number(String(doc.date || '').slice(0, 4)) || 1900,
              genre: mapSubjectToGenre(subjectStr),
              synopsis:
                cleanText(doc.description).slice(0, 360) ||
                'Free public-domain audiobook recording from the LibriVox and Internet Archive collection.',
              coverUrl: '',
              coverAccent: pickCatalogAccent(id),
              totalDurationSeconds,
              chapters,
              source: 'librivox' as const,
              chaptersPrebaked: true,
            };
          } catch {
            return null;
          }
        })
      );

      const validBooks = enriched.filter((b): b is NonNullable<typeof b> => Boolean(b));
      archiveCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: validBooks });

      // Add any newly discovered LibriVox books to the site's persisted catalog
      const store = ensureStore();
      const existingIds = new Set(
        store.catalogBooks.map((b) => String(b.id || ''))
      );
      const existingKeys = new Set(
        store.catalogBooks.map((b) =>
          normalizeCatalogKey(String(b.title || ''), String(b.author || ''))
        )
      );

      let newlyAddedCount = 0;
      for (const book of validBooks) {
        const key = normalizeCatalogKey(book.title, book.author);
        if (existingIds.has(book.id) || existingKeys.has(key)) {
          continue;
        }
        existingIds.add(book.id);
        existingKeys.add(key);
        store.catalogBooks.unshift(book);
        newlyAddedCount += 1;
      }

      if (newlyAddedCount > 0) {
        if (store.catalogBooks.length > 500) {
          store.catalogBooks = store.catalogBooks.slice(0, 500);
        }
        saveStore(store);
      }

      res.json({ books: validBooks, newlyAddedCount });
    } catch {
      res.json({ books: [], newlyAddedCount: 0 });
    }
  });

  // Full chapter list loader for any Internet Archive audiobook
  app.get('/api/audiobooks/:identifier/tracks', async (req, res) => {
    const identifier = req.params.identifier;
    if (!/^[a-zA-Z0-9_-]{3,120}$/.test(identifier)) {
      res.status(400).json({ error: 'Invalid audiobook identifier' });
      return;
    }
    try {
      const chapters = await fetchArchiveTracks(identifier);
      res.json({ chapters });
    } catch {
      res.status(502).json({ error: 'Unable to load remote tracklist' });
    }
  });

  // -------------------------------------------------------------------------
  // AUTHENTICATION ENDPOINTS (Required before creating bio/profile details)
  // -------------------------------------------------------------------------
  app.post('/api/auth/signup', (req, res) => {
    const body = req.body || {};
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const rawName =
      typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 60) : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const store = ensureStore();
    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({
        error: 'An account with this email already exists. Please sign in instead.',
      });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const displayName = rawName || email.split('@')[0] || 'Reader';
    const newUser: StoredUser = {
      id: crypto.randomUUID(),
      email,
      emailVisible: false,
      displayName,
      bio: '',
      avatarUrl: '',
      passwordHash: hash,
      salt,
      maturePasswordHash: '',
      matureSalt: '',
      profileCompleted: false,
      createdAt: new Date().toISOString(),
    };
    store.users.push(newUser);
    saveStore(store);

    const token = signToken({ sub: newUser.id });
    res.status(201).json({ token, profile: toClientProfile(newUser) });
  });

  app.post('/api/auth/login', (req, res) => {
    const body = req.body || {};
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Please enter both your email and password.' });
      return;
    }

    const store = ensureStore();
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash, user.salt)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signToken({ sub: user.id });
    res.json({ token, profile: toClientProfile(user) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.authUserId);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ profile: toClientProfile(user) });
  });

  // -------------------------------------------------------------------------
  // PROFILE ENDPOINTS (Authenticated users only; optional mature-book lock)
  // -------------------------------------------------------------------------
  const handleUpdateProfile: express.RequestHandler = (req: AuthedRequest, res) => {
    const body = req.body || {};
    const displayName =
      typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 60) : '';
    const bio = typeof body.bio === 'string' ? body.bio.trim().slice(0, 280) : '';
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
    const emailVisible = Boolean(body.emailVisible);
    const avatarUrl = sanitizeAvatarUrl(body.avatarUrl);
    const maturePassword =
      typeof body.maturePassword === 'string' ? body.maturePassword : undefined;
    const clearMaturePassword = Boolean(body.clearMaturePassword);

    if (!displayName) {
      res.status(400).json({ error: 'Please enter a display name for your profile.' });
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (maturePassword !== undefined && maturePassword.length > 0 && maturePassword.length < 4) {
      res.status(400).json({
        error: 'Optional mature-content password must be at least 4 characters.',
      });
      return;
    }

    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.authUserId);
    if (!user) {
      res.status(404).json({ error: 'Account not found. Please sign in again.' });
      return;
    }

    if (
      email &&
      email !== user.email.toLowerCase() &&
      store.users.some((u) => u.id !== user.id && u.email.toLowerCase() === email)
    ) {
      res.status(409).json({ error: 'Another account already uses that email address.' });
      return;
    }

    user.displayName = displayName;
    user.bio = bio;
    if (email) {
      user.email = email;
    }
    user.emailVisible = emailVisible;
    if (body.avatarUrl !== undefined) {
      user.avatarUrl = avatarUrl;
    }
    if (clearMaturePassword) {
      user.maturePasswordHash = '';
      user.matureSalt = '';
    } else if (maturePassword && maturePassword.length >= 4) {
      const { hash, salt } = hashPassword(maturePassword);
      user.maturePasswordHash = hash;
      user.matureSalt = salt;
    }
    user.profileCompleted = true;
    saveStore(store);

    res.json({ profile: toClientProfile(user) });
  };

  app.put('/api/profile', requireAuth, handleUpdateProfile);
  app.post('/api/profile', requireAuth, handleUpdateProfile);

  app.get('/api/profile/me', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.authUserId);
    if (!user) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    res.json({ profile: toClientProfile(user) });
  });

  // Public community profiles (strictly omits email when emailVisible is false)
  app.get('/api/profiles/public', (_req, res) => {
    const store = ensureStore();
    const profiles = store.users
      .filter((u) => Boolean(u.profileCompleted || u.bio || u.avatarUrl))
      .slice(-12)
      .reverse()
      .map(toPublicProfile);
    res.json({ profiles });
  });

  // Verify or optionally set a password to unlock mature-nature audiobooks
  app.post('/api/profile/mature-unlock', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 4 || password.length > 128) {
      res.status(400).json({ error: 'Please enter a password of at least 4 characters.' });
      return;
    }

    const userId = extractBearerUserId(req);
    const store = ensureStore();
    const user = userId ? store.users.find((u) => u.id === userId) : undefined;

    if (!user) {
      res.json({ unlocked: true, hasMaturePassword: false });
      return;
    }

    if (!user.maturePasswordHash || !user.matureSalt) {
      // First time setting an optional mature-content password on this profile
      const { hash, salt } = hashPassword(password);
      user.maturePasswordHash = hash;
      user.matureSalt = salt;
      saveStore(store);
      res.json({ unlocked: true, hasMaturePassword: true });
      return;
    }

    if (!verifyPassword(password, user.maturePasswordHash, user.matureSalt)) {
      res.status(401).json({ error: 'Incorrect password for mature titles.' });
      return;
    }

    res.json({ unlocked: true, hasMaturePassword: true });
  });

  // Saved Library CRUD
  app.get('/api/library', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const items = store.savedBooks
      .filter((item) => item.userId === req.authUserId)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    res.json({ savedBooks: items });
  });

  app.post('/api/library', requireAuth, (req: AuthedRequest, res) => {
    const bookId = typeof req.body?.bookId === 'string' ? req.body.bookId.trim() : '';
    const bookSnapshot = req.body?.bookSnapshot;
    if (!bookId || bookId.length > 140 || !bookSnapshot || typeof bookSnapshot !== 'object') {
      res.status(400).json({ error: 'Invalid book payload.' });
      return;
    }

    const store = ensureStore();
    const existingIdx = store.savedBooks.findIndex(
      (b) => b.userId === req.authUserId && b.bookId === bookId
    );
    const entry: StoredSavedBook = {
      userId: req.authUserId!,
      bookId,
      savedAt: new Date().toISOString(),
      bookSnapshot,
    };
    if (existingIdx >= 0) {
      store.savedBooks[existingIdx] = entry;
    } else {
      store.savedBooks.push(entry);
    }
    saveStore(store);
    res.json({ savedBook: entry });
  });

  app.delete('/api/library/:bookId', requireAuth, (req: AuthedRequest, res) => {
    const bookId = req.params.bookId;
    const store = ensureStore();
    store.savedBooks = store.savedBooks.filter(
      (b) => !(b.userId === req.authUserId && b.bookId === bookId)
    );
    saveStore(store);
    res.json({ ok: true });
  });

  // Listening Progress CRUD
  app.get('/api/progress', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const items = store.progress
      .filter((p) => p.userId === req.authUserId)
      .sort((a, b) => b.lastListenedAt.localeCompare(a.lastListenedAt));
    res.json({ progress: items });
  });

  app.put('/api/progress', requireAuth, (req: AuthedRequest, res) => {
    const body = req.body || {};
    const bookId = typeof body.bookId === 'string' ? body.bookId.trim() : '';
    if (!bookId || bookId.length > 140) {
      res.status(400).json({ error: 'Invalid bookId.' });
      return;
    }

    const entry: StoredProgress = {
      userId: req.authUserId!,
      bookId,
      chapterIndex: Math.max(0, Math.floor(Number(body.chapterIndex) || 0)),
      chapterTitle: typeof body.chapterTitle === 'string' ? body.chapterTitle.slice(0, 200) : '',
      positionSeconds: Math.max(0, Number(body.positionSeconds) || 0),
      chapterDurationSeconds: Math.max(0, Number(body.chapterDurationSeconds) || 0),
      totalElapsedSeconds: Math.max(0, Number(body.totalElapsedSeconds) || 0),
      totalBookDurationSeconds: Math.max(0, Number(body.totalBookDurationSeconds) || 0),
      playbackSpeed: Number(body.playbackSpeed) || 1,
      completed: Boolean(body.completed),
      lastListenedAt: new Date().toISOString(),
      bookSnapshot: body.bookSnapshot,
    };

    const store = ensureStore();
    const idx = store.progress.findIndex(
      (p) => p.userId === req.authUserId && p.bookId === bookId
    );
    if (idx >= 0) {
      store.progress[idx] = entry;
    } else {
      store.progress.push(entry);
    }
    saveStore(store);
    res.json({ progress: entry });
  });

  // Vite middleware in development, static files in production
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aublix listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
