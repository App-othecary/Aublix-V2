import type { SupabaseClient } from '@supabase/supabase-js';
import { pickClothAccent } from '../data/catalog';
import {
  Audiobook,
  ListeningProgress,
  PersonalizedRecommendationsResult,
  RankedAudiobook,
  SavedBook,
  TopBookRpcRow,
  UserProfile,
} from '../types/audiobook';

export const DEFAULT_TOP_10_IDS = [
  'pride_and_prejudice_librivox',
  'the-great-gatsby-full-audiobook',
  'dracula_librivox',
  'adventures_sherlock_holmes_rg_librivox',
  'frankenstein_shelley',
  'meditations_0708_librivox',
  'count_monte_cristo_0711_librivox',
  'moby_dick_librivox',
  'odyssey_butler_librivox',
  'time_machine_ms_librivox',
] as const;

const STOP_WORDS = new Set([
  'about',
  'after',
  'again',
  'against',
  'almost',
  'alone',
  'along',
  'already',
  'among',
  'another',
  'around',
  'audiobook',
  'author',
  'because',
  'before',
  'being',
  'between',
  'book',
  'classic',
  'collection',
  'complete',
  'could',
  'domain',
  'during',
  'edition',
  'every',
  'first',
  'found',
  'free',
  'from',
  'great',
  'have',
  'into',
  'librivox',
  'life',
  'little',
  'more',
  'most',
  'much',
  'must',
  'novel',
  'other',
  'over',
  'public',
  'recording',
  'recorded',
  'same',
  'should',
  'since',
  'some',
  'story',
  'such',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'time',
  'unabridged',
  'under',
  'until',
  'very',
  'volunteer',
  'what',
  'when',
  'where',
  'which',
  'while',
  'with',
  'world',
  'would',
  'years',
  'young',
]);

function normalizeAuthor(author: string): string {
  return author
    .toLowerCase()
    .replace(/^sir\s+/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractSubjectTokens(book: Audiobook): Set<string> {
  const combined = `${book.title} ${book.genre} ${book.synopsis}`.toLowerCase();
  const tokens = combined
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 4 && !STOP_WORDS.has(word));
  return new Set(tokens);
}

function rowToFallbackBook(row: TopBookRpcRow): Audiobook {
  return {
    id: row.book_id,
    archiveId: row.book_id,
    title: row.book_title || row.book_id,
    author: row.book_author || 'Public Domain Author',
    narrator: 'LibriVox Volunteer',
    edition: 'LibriVox Public Domain',
    year: 1900,
    genre: 'Classics',
    synopsis:
      'Popular public-domain audiobook from the Aublix community listening chart.',
    coverUrl: row.cover_url || '',
    coverAccent: pickClothAccent(row.book_id),
    totalDurationSeconds: 3600,
    chapters: [],
    source: 'librivox',
  };
}

export async function fetchTop10Books(
  catalogBooks: Audiobook[],
  client?: SupabaseClient | null
): Promise<RankedAudiobook[]> {
  let rows: TopBookRpcRow[] = [];

  if (client) {
    try {
      const { data, error } = await client.rpc('get_top_10_books');
      if (!error && Array.isArray(data)) {
        rows = data.map((row) => ({
          book_id: String(row.book_id || ''),
          book_title: String(row.book_title || ''),
          book_author: String(row.book_author || 'Public Domain Author'),
          cover_url: String(row.cover_url || ''),
          listener_count: Number(row.listener_count) || 0,
        }));
      }
    } catch {
      // Fallback to Express endpoint or curated Top 10 below
    }
  }

  if (rows.length === 0) {
    try {
      const res = await fetch('/api/catalog/top10');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const json = (await res.json()) as { books?: TopBookRpcRow[] };
        if (Array.isArray(json.books)) {
          rows = json.books;
        }
      }
    } catch {
      // Fallback to curated Top 10 below
    }
  }

  const byId = new Map<string, Audiobook>();
  for (const book of catalogBooks) {
    byId.set(book.id, book);
  }

  const ranked: RankedAudiobook[] = [];
  const usedIds = new Set<string>();

  for (const row of rows) {
    if (!row.book_id || usedIds.has(row.book_id)) continue;
    const matched = byId.get(row.book_id) || rowToFallbackBook(row);
    usedIds.add(matched.id);
    ranked.push({
      rank: ranked.length + 1,
      book: matched,
      listenerCount: Math.max(0, Number(row.listener_count) || 0),
      isFallback: false,
    });
    if (ranked.length >= 10) break;
  }

  // Pad cleanly up to 10 with our curated Top 10 classics if fewer than 10 have community data yet
  if (ranked.length < 10) {
    for (const curatedId of DEFAULT_TOP_10_IDS) {
      if (ranked.length >= 10) break;
      if (usedIds.has(curatedId)) continue;
      const curatedBook = byId.get(curatedId);
      if (!curatedBook) continue;
      usedIds.add(curatedBook.id);
      ranked.push({
        rank: ranked.length + 1,
        book: curatedBook,
        listenerCount: 0,
        isFallback: true,
      });
    }
  }

  if (ranked.length < 10) {
    for (const candidate of catalogBooks) {
      if (ranked.length >= 10) break;
      if (usedIds.has(candidate.id)) continue;
      usedIds.add(candidate.id);
      ranked.push({
        rank: ranked.length + 1,
        book: candidate,
        listenerCount: 0,
        isFallback: true,
      });
    }
  }

  return ranked;
}

export async function fetchUserRecentProgress(
  userId: string,
  client?: SupabaseClient | null,
  fallbackMap: Record<string, ListeningProgress> = {}
): Promise<ListeningProgress[]> {
  const mergedMap: Record<string, ListeningProgress> = { ...fallbackMap };

  if (client && userId) {
    try {
      let queryRes = await client
        .from('listening_progress')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(20);

      // Compatibility fallback if 001_initial_schema.sql hasn't run 002_discovery_rails.sql yet
      if (
        queryRes.error &&
        /updated_at|does not exist|schema cache/i.test(queryRes.error.message)
      ) {
        queryRes = await client
          .from('listening_progress')
          .select('*')
          .eq('user_id', userId)
          .order('last_listened_at', { ascending: false })
          .limit(20);
      }

      if (!queryRes.error && Array.isArray(queryRes.data)) {
        for (const r of queryRes.data) {
          const timestamp = String(r.updated_at || r.last_listened_at || '');
          const existing = mergedMap[r.book_id];
          if (!existing || timestamp > existing.lastListenedAt) {
            mergedMap[r.book_id] = {
              bookId: r.book_id,
              chapterIndex: Number(r.chapter_index) || 0,
              chapterTitle: r.chapter_title || '',
              positionSeconds: Number(r.position_seconds) || 0,
              chapterDurationSeconds: Number(r.chapter_duration_seconds) || 0,
              totalElapsedSeconds: Number(r.total_elapsed_seconds) || 0,
              totalBookDurationSeconds: Number(r.total_book_duration_seconds) || 0,
              playbackSpeed: Number(r.playback_speed) || 1,
              completed: Boolean(r.completed),
              lastListenedAt: timestamp,
              bookSnapshot: r.book_snapshot as Audiobook | undefined,
            };
          }
        }
      }
    } catch {
      // Keep local progressMap fallback
    }
  }

  return Object.values(mergedMap).sort((a, b) =>
    b.lastListenedAt.localeCompare(a.lastListenedAt)
  );
}

export function buildPersonalizedRecommendations(params: {
  user: UserProfile | null;
  catalogBooks: Audiobook[];
  recentProgress: ListeningProgress[];
  savedBooks: SavedBook[];
}): PersonalizedRecommendationsResult {
  const { user, catalogBooks, recentProgress, savedBooks } = params;

  if (!user || (recentProgress.length === 0 && savedBooks.length === 0)) {
    return {
      seedBook: null,
      heading: 'Based on Your Recent Listens',
      subtitle: '',
      books: [],
    };
  }

  const catalogById = new Map<string, Audiobook>(
    catalogBooks.map((book) => [book.id, book])
  );

  // Exclude books the user has already finished or is currently listening to
  const excludedIds = new Set<string>(recentProgress.map((p) => p.bookId));

  // Resolve primary seed book from most recent listening_progress, or most recent saved book
  let seedBook: Audiobook | null = null;
  for (const entry of recentProgress) {
    const resolved = catalogById.get(entry.bookId) || entry.bookSnapshot;
    if (resolved) {
      seedBook = resolved;
      break;
    }
  }
  if (!seedBook) {
    for (const saved of savedBooks) {
      const resolved = catalogById.get(saved.bookId) || saved.bookSnapshot;
      if (resolved) {
        seedBook = resolved;
        break;
      }
    }
  }

  if (!seedBook) {
    return {
      seedBook: null,
      heading: 'Based on Your Recent Listens',
      subtitle: '',
      books: [],
    };
  }

  // Secondary genres & authors from the user's top 3 recent listens / saved titles
  const seedBooks: Audiobook[] = [seedBook];
  for (const entry of recentProgress.slice(1, 3)) {
    const resolved = catalogById.get(entry.bookId) || entry.bookSnapshot;
    if (resolved) seedBooks.push(resolved);
  }
  if (seedBooks.length < 2) {
    for (const saved of savedBooks.slice(0, 2)) {
      const resolved = catalogById.get(saved.bookId) || saved.bookSnapshot;
      if (resolved && resolved.id !== seedBook.id) seedBooks.push(resolved);
    }
  }

  const primaryAuthor = normalizeAuthor(seedBook.author);
  const primaryGenre = seedBook.genre;
  const primaryTokens = extractSubjectTokens(seedBook);
  const secondaryGenres = new Set(seedBooks.map((b) => b.genre));
  const secondaryAuthors = new Set(seedBooks.map((b) => normalizeAuthor(b.author)));

  const scored = catalogBooks
    .filter((candidate) => !excludedIds.has(candidate.id))
    .map((candidate) => {
      let score = 0;
      const candAuthor = normalizeAuthor(candidate.author);

      if (primaryAuthor && candAuthor === primaryAuthor) {
        score += 12;
      } else if (candAuthor && secondaryAuthors.has(candAuthor)) {
        score += 7;
      }

      if (candidate.genre === primaryGenre) {
        score += 6;
      } else if (secondaryGenres.has(candidate.genre)) {
        score += 3;
      }

      const candTokens = extractSubjectTokens(candidate);
      let sharedKeywords = 0;
      for (const token of candTokens) {
        if (primaryTokens.has(token)) {
          sharedKeywords += 1;
        }
      }
      score += Math.min(8, sharedKeywords * 2);

      // Prefer titles with custom cover artwork slightly on tiebreaks
      if (candidate.coverUrl) {
        score += 0.5;
      }

      return { book: candidate, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((item) => item.book);

  const heading =
    seedBook.title.length <= 36
      ? `More like "${seedBook.title}"`
      : 'Based on Your Recent Listens';

  const subtitle = `Based on your recent listens · ${seedBook.genre}`;

  return {
    seedBook,
    heading,
    subtitle,
    books: scored,
  };
}
