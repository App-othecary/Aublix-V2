import {
  FULL_CATALOG,
  mergeCatalogBooks,
  normalizeTitleKey,
  pickClothAccent,
} from '../data/catalog';
import { Audiobook, Chapter, GenreCategory } from '../types/audiobook';
import {
  loadBrowserCatalogBooks,
  saveBrowserCatalogBooks,
} from './browserCatalogStore';

export interface LibriVoxScanResult {
  results: Audiobook[];
  newlyAdded: Audiobook[];
}

export function filterLocalCatalog(books: Audiobook[], query: string): Audiobook[] {
  const q = query.trim().toLowerCase();
  if (!q) return books;
  return books.filter(
    (book) =>
      book.title.toLowerCase().includes(q) ||
      book.author.toLowerCase().includes(q) ||
      book.genre.toLowerCase().includes(q) ||
      book.synopsis.toLowerCase().includes(q)
  );
}

export async function loadPersistedCatalogBooks(): Promise<Audiobook[]> {
  let serverBooks: Audiobook[] = [];
  try {
    const res = await fetch('/api/catalog/books');
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const json = (await res.json()) as { books?: Audiobook[] };
      if (Array.isArray(json.books)) {
        serverBooks = json.books;
      }
    }
  } catch {
    // Fallback to browser catalog store below
  }

  const browserBooks = await loadBrowserCatalogBooks();
  return mergeCatalogBooks(serverBooks, browserBooks);
}

function cleanText(input: unknown, fallback = ''): string {
  if (Array.isArray(input)) return cleanText(input[0], fallback);
  if (typeof input !== 'string') return fallback;
  return input.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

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

function mapSubjectToGenre(
  subjectRaw: string
): Exclude<GenreCategory, 'All' | 'Under 3 Hours'> {
  const s = subjectRaw.toLowerCase();
  if (
    s.includes('mystery') ||
    s.includes('horror') ||
    s.includes('gothic') ||
    s.includes('detective')
  ) {
    return 'Mystery & Gothic';
  }
  if (
    s.includes('philosophy') ||
    s.includes('ethics') ||
    s.includes('stoic') ||
    s.includes('religion')
  ) {
    return 'Philosophy';
  }
  if (
    s.includes('science fiction') ||
    s.includes('fantasy') ||
    s.includes('adventure')
  ) {
    return 'Sci-Fi & Fantasy';
  }
  return 'Classics';
}

async function fetchDirectArchiveLibriVox(
  query: string,
  signal?: AbortSignal
): Promise<Audiobook[]> {
  const sanitized = query.replace(/[^a-zA-Z0-9\s'-]/g, ' ').trim();
  if (sanitized.length < 2) return [];

  const iaQuery = `(title:(${sanitized}) OR creator:(${sanitized}) OR (${sanitized})) AND collection:librivoxaudio AND mediatype:audio AND language:(eng OR English)`;
  const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(iaQuery)}&fl[]=identifier,title,creator,description,subject,date,runtime&sort[]=downloads+desc&rows=8&output=json`;

  const response = await fetch(searchUrl, { signal });
  if (!response.ok) return [];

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
    docs.map(async (doc): Promise<Audiobook | null> => {
      const id = doc.identifier;
      if (!id || !/^[a-zA-Z0-9_-]{3,120}$/.test(id)) return null;
      try {
        const filesRes = await fetch(
          `https://archive.org/metadata/${encodeURIComponent(id)}/files`,
          { signal }
        );
        if (!filesRes.ok) return null;
        const filesJson = (await filesRes.json()) as {
          result?: Array<{
            name?: string;
            title?: string;
            track?: string;
            length?: string;
          }>;
        };
        const files = filesJson.result || [];
        let mp3Files = files.filter(
          (f) => f.name && f.name.toLowerCase().endsWith('_64kb.mp3')
        );
        if (mp3Files.length === 0) {
          mp3Files = files.filter((f) => f.name && f.name.toLowerCase().endsWith('.mp3'));
        }
        if (mp3Files.length === 0) return null;

        const allHaveTrack = mp3Files.every((f) =>
          Boolean(f.track && /^\d+/.test(f.track))
        );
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

        const chapters: Chapter[] = mp3Files.slice(0, 60).map((f, index) => {
          const rawName = f.name || `track_${index + 1}.mp3`;
          const fallbackTitle = rawName
            .replace(/_64kb\.mp3$/i, '')
            .replace(/\.mp3$/i, '')
            .replace(/[_-]+/g, ' ')
            .trim();
          return {
            id: `${id}-${index}`,
            index,
            title: cleanText(f.title) || fallbackTitle || `Chapter ${index + 1}`,
            durationSeconds: parseSeconds(f.length) || 600,
            audioUrl: `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(rawName).replace(/%2F/g, '/')}`,
          };
        });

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
          coverAccent: pickClothAccent(id),
          totalDurationSeconds,
          chapters,
          source: 'librivox',
          chaptersPrebaked: true,
        };
      } catch {
        return null;
      }
    })
  );

  return enriched.filter((b): b is Audiobook => Boolean(b));
}

export async function scanLibriVoxAndMerge(
  query: string,
  currentCatalog: Audiobook[] = FULL_CATALOG,
  signal?: AbortSignal
): Promise<LibriVoxScanResult> {
  const localMatches = filterLocalCatalog(currentCatalog, query);
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return { results: localMatches, newlyAdded: [] };
  }

  let remoteBooks: Audiobook[] = [];
  let gotServerJson = false;

  try {
    const res = await fetch(
      `/api/catalog/search?q=${encodeURIComponent(trimmed)}`,
      { signal }
    );
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as { books?: Audiobook[] };
      if (Array.isArray(data.books)) {
        remoteBooks = data.books;
        gotServerJson = true;
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { results: localMatches, newlyAdded: [] };
    }
  }

  // Direct CORS fallback for static hosts where /api/catalog/search is unavailable
  if (!gotServerJson) {
    try {
      remoteBooks = await fetchDirectArchiveLibriVox(trimmed, signal);
    } catch {
      return { results: localMatches, newlyAdded: [] };
    }
  }

  const existingIds = new Set(currentCatalog.map((b) => b.id));
  const existingKeys = new Set(
    currentCatalog.map((b) => normalizeTitleKey(b.title, b.author))
  );

  const newlyAdded: Audiobook[] = [];
  for (const book of remoteBooks) {
    if (!book?.id || !book?.title) continue;
    const key = normalizeTitleKey(book.title, book.author || '');
    if (existingIds.has(book.id) || existingKeys.has(key)) {
      continue;
    }
    existingIds.add(book.id);
    existingKeys.add(key);
    newlyAdded.push({
      ...book,
      coverAccent: book.coverAccent || pickClothAccent(book.id),
      chaptersPrebaked: true,
    });
  }

  if (newlyAdded.length > 0) {
    await saveBrowserCatalogBooks(newlyAdded);
  }

  const results = mergeCatalogBooks(localMatches, newlyAdded);
  return { results, newlyAdded };
}

export async function fetchFullBookChapters(archiveId: string): Promise<Chapter[] | null> {
  try {
    const res = await fetch(`/api/audiobooks/${encodeURIComponent(archiveId)}/tracks`);
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) return null;
    const data = (await res.json()) as { chapters?: Chapter[] };
    if (Array.isArray(data.chapters) && data.chapters.length > 0) {
      return data.chapters;
    }
    return null;
  } catch {
    return null;
  }
}

export function filterBooksByCategory(
  books: Audiobook[],
  category: GenreCategory
): Audiobook[] {
  if (category === 'All') return books;
  if (category === 'Under 3 Hours') {
    return books.filter((b) => b.totalDurationSeconds <= 3 * 3600);
  }
  return books.filter((b) => b.genre === category);
}
