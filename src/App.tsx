import {
  BookMarked,
  Compass,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Search,
  Unlock,
  User,
  X,
} from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { BookCard } from './components/BookCard';
import { BookCarouselRail } from './components/BookCarouselRail';
import { BookDetailDrawer } from './components/BookDetailDrawer';
import { FullScreenPlayer } from './components/FullScreenPlayer';
import { HeroBanner } from './components/HeroBanner';
import { MatureGateModal } from './components/MatureGateModal';
import { MiniPlayer } from './components/MiniPlayer';
import { ProfileModal } from './components/ProfileModal';
import { RecommendedCarouselRail } from './components/RecommendedCarouselRail';
import { Top10CarouselRail } from './components/Top10CarouselRail';
import { AudioPlayerProvider, useAudioPlayer } from './context/AudioPlayerContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FULL_CATALOG, mergeCatalogBooks } from './data/catalog';
import {
  filterBooksByCategory,
  filterLocalCatalog,
  loadPersistedCatalogBooks,
  scanLibriVoxAndMerge,
} from './lib/catalog';
import {
  buildPersonalizedRecommendations,
  DEFAULT_TOP_10_IDS,
  fetchTop10Books,
  fetchUserRecentProgress,
} from './lib/discovery';
import { formatDurationCompact } from './lib/format';
import {
  Audiobook,
  GenreCategory,
  ListeningProgress,
  RankedAudiobook,
} from './types/audiobook';

type NavTab = 'discover' | 'browse' | 'library' | 'profile';

const CATEGORY_FILTERS: GenreCategory[] = [
  'All',
  'Classics',
  'Mystery & Gothic',
  'Philosophy',
  'Sci-Fi & Fantasy',
  'Under 3 Hours',
];

function StreamingAppShell() {
  const {
    user,
    supabaseClient,
    needsProfileOnboarding,
    dismissProfileOnboarding,
    publicProfiles,
    savedBooks,
    progressMap,
    continueListening,
    isBookSaved,
    toggleSaveBook,
    openAuthModal,
    openProfileModal,
    saveProfile,
    matureUnlocked,
    requestMatureAccess,
    lockMatureContent,
    signOut,
  } = useAuth();
  const { activeBook, playBook } = useAudioPlayer();

  const [activeTab, setActiveTab] = useState<NavTab>('discover');
  const [selectedBook, setSelectedBook] = useState<Audiobook | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<GenreCategory>('All');
  const [discoveredBooks, setDiscoveredBooks] = useState<Audiobook[]>([]);
  const [remoteSearchHits, setRemoteSearchHits] = useState<Audiobook[]>([]);
  const [addedNotice, setAddedNotice] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [togglingVisibility, setTogglingVisibility] = useState(false);
  const [top10Books, setTop10Books] = useState<RankedAudiobook[]>([]);
  const [isTop10Loading, setIsTop10Loading] = useState(true);
  const [recentProgress, setRecentProgress] = useState<ListeningProgress[]>([]);

  const catalogBooks = useMemo(
    () => mergeCatalogBooks(FULL_CATALOG, discoveredBooks),
    [discoveredBooks]
  );
  const catalogBooksRef = useRef(catalogBooks);
  catalogBooksRef.current = catalogBooks;

  // Load any previously discovered LibriVox books saved in the server/browser catalog
  useEffect(() => {
    let active = true;
    loadPersistedCatalogBooks().then((books) => {
      if (active && books.length > 0) {
        setDiscoveredBooks((prev) => mergeCatalogBooks(prev, books));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const progressBookCount = Object.keys(progressMap).length;

  // Fetch global Top 10 community chart (works for both guests and signed-in listeners)
  useEffect(() => {
    let active = true;
    setIsTop10Loading(true);
    fetchTop10Books(catalogBooks, supabaseClient).then((ranked) => {
      if (active) {
        setTop10Books(ranked);
        setIsTop10Loading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [catalogBooks, supabaseClient, progressBookCount]);

  // Fetch recent listens for signed-in personalized recommendations
  useEffect(() => {
    let active = true;
    if (!user) {
      setRecentProgress([]);
      return;
    }
    fetchUserRecentProgress(user.id, supabaseClient, progressMap).then((rows) => {
      if (active) {
        setRecentProgress(rows);
      }
    });
    return () => {
      active = false;
    };
  }, [user, supabaseClient, progressMap]);

  const recommendations = useMemo(
    () =>
      buildPersonalizedRecommendations({
        user,
        catalogBooks,
        recentProgress,
        savedBooks,
      }),
    [user, catalogBooks, recentProgress, savedBooks]
  );

  // Immediately after creating a new account, guide the user to create their bio & profile details
  useEffect(() => {
    if (user && needsProfileOnboarding) {
      setActiveTab('profile');
      openProfileModal(
        'Your account is ready. Now add your profile photo, write a bio, and choose email visibility.'
      );
      dismissProfileOnboarding();
    }
  }, [user, needsProfileOnboarding, openProfileModal, dismissProfileOnboarding]);

  const handleOpenBook = useCallback(
    (book: Audiobook) => {
      requestMatureAccess(book, () => setSelectedBook(book));
    },
    [requestMatureAccess]
  );

  const handlePlayBook = useCallback(
    (book: Audiobook) => {
      requestMatureAccess(book, () => playBook(book));
    },
    [requestMatureAccess, playBook]
  );

  const handleQuickToggleEmailVisibility = async () => {
    if (!user || togglingVisibility) return;
    setTogglingVisibility(true);
    try {
      await saveProfile({
        displayName: user.displayName,
        bio: user.bio,
        email: user.email,
        emailVisible: !user.emailVisible,
        avatarUrl: user.avatarUrl,
      });
    } finally {
      setTogglingVisibility(false);
    }
  };

  // Always scan LibriVox on searches (>= 2 chars) and add unseen titles to the site catalog
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || trimmed.length < 2) {
      setRemoteSearchHits([]);
      setAddedNotice(null);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    setRemoteSearchHits([]);
    setAddedNotice(null);

    const timer = window.setTimeout(async () => {
      try {
        const { results, newlyAdded } = await scanLibriVoxAndMerge(
          trimmed,
          catalogBooksRef.current,
          controller.signal
        );
        if (controller.signal.aborted) return;

        if (newlyAdded.length > 0) {
          setDiscoveredBooks((prev) => mergeCatalogBooks(prev, newlyAdded));
          setAddedNotice(
            `Added ${newlyAdded.length} new ${newlyAdded.length === 1 ? 'title' : 'titles'} from LibriVox to Aublix`
          );
        }
        setRemoteSearchHits(results);
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 380);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const searchResults = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return catalogBooks;
    return mergeCatalogBooks(filterLocalCatalog(catalogBooks, trimmed), remoteSearchHits);
  }, [catalogBooks, searchQuery, remoteSearchHits]);

  const filteredBooks = useMemo(
    () => filterBooksByCategory(searchResults, selectedCategory),
    [searchResults, selectedCategory]
  );

  const heroSlides = useMemo<RankedAudiobook[]>(() => {
    if (top10Books.length > 0) return top10Books;
    const byId = new Map(catalogBooks.map((b) => [b.id, b]));
    const fallbackSlides: RankedAudiobook[] = [];
    for (const id of DEFAULT_TOP_10_IDS) {
      const book = byId.get(id);
      if (book) {
        fallbackSlides.push({
          rank: fallbackSlides.length + 1,
          book,
          listenerCount: 0,
          isFallback: true,
        });
      }
    }
    if (fallbackSlides.length > 0) return fallbackSlides;
    return catalogBooks.slice(0, 10).map((book, idx) => ({
      rank: idx + 1,
      book,
      listenerCount: 0,
      isFallback: true,
    }));
  }, [top10Books, catalogBooks]);

  const popularClassics = useMemo(
    () =>
      catalogBooks
        .filter((b) => b.genre === 'Classics' || b.genre === 'Philosophy')
        .slice(0, 16),
    [catalogBooks]
  );

  const shortListens = useMemo(
    () =>
      catalogBooks
        .filter((b) => b.totalDurationSeconds <= 3 * 3600)
        .slice(0, 16),
    [catalogBooks]
  );

  const mysteryGothic = useMemo(
    () =>
      catalogBooks
        .filter((b) => b.genre === 'Mystery & Gothic')
        .slice(0, 16),
    [catalogBooks]
  );

  const sciFiFantasy = useMemo(
    () =>
      catalogBooks
        .filter((b) => b.genre === 'Sci-Fi & Fantasy')
        .slice(0, 16),
    [catalogBooks]
  );

  const continueBooks = useMemo(() => {
    const byId = new Map(catalogBooks.map((b) => [b.id, b]));
    return continueListening
      .map((item) => item.bookSnapshot || byId.get(item.bookId))
      .filter((b): b is Audiobook => Boolean(b))
      .slice(0, 15);
  }, [continueListening, catalogBooks]);

  const sampleMatureBook = useMemo(
    () => catalogBooks.find((b) => b.isMature) || catalogBooks[0],
    [catalogBooks]
  );

  const isFilteringDiscover =
    activeTab === 'discover' &&
    (searchQuery.trim().length > 0 || selectedCategory !== 'All');

  const bottomSpacerClass = activeBook ? 'pb-36 md:pb-24' : 'pb-24 md:pb-12';

  return (
    <div className="min-h-dvh bg-[#0B0D11] text-[#F4F1EA]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-xl focus:bg-[#E5A93C] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-[#0B0D11] focus:outline-2 focus:outline-offset-2 focus:outline-[#F4F1EA]"
      >
        Skip to main content
      </a>

      {/* Top Bar Contract: 3 zones (wordmark — 4 nav links — 1 primary action) */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0B0D11]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-10">
          <button
            type="button"
            onClick={() => {
              setActiveTab('discover');
              setSearchQuery('');
              setSelectedCategory('All');
            }}
            aria-label="Aublix home"
            className="font-display min-h-[44px] text-xl font-semibold tracking-tight text-[#F4F1EA] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
          >
            Aublix
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 text-sm font-medium md:flex"
          >
            {(
              [
                { id: 'discover', label: 'Discover' },
                { id: 'browse', label: 'Browse' },
                { id: 'library', label: 'Library' },
                { id: 'profile', label: 'Profile' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={activeTab === item.id ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] py-1 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93C] ${
                  activeTab === item.id
                    ? 'text-[#E5A93C]'
                    : 'text-[#A7ADB9] hover:text-[#F4F1EA]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                aria-label={`Open profile for ${user.displayName}`}
                onClick={() => setActiveTab('profile')}
                className="inline-flex min-h-[44px] max-w-[170px] items-center gap-2 rounded-xl bg-white/[0.07] pr-3.5 pl-2 text-xs font-medium text-[#F4F1EA] ring-1 ring-white/10 transition-colors hover:bg-white/[0.12] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt=""
                    aria-hidden="true"
                    className="h-6 w-6 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <User className="h-4 w-4 shrink-0 text-[#E5A93C]" aria-hidden="true" />
                )}
                <span className="truncate">{user.displayName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal('signin')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E5A93C] px-4 text-xs font-semibold text-[#0B0D11] transition-colors hover:bg-[#EEB854] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`mx-auto max-w-7xl px-4 pt-5 focus:outline-none sm:px-6 sm:pt-7 lg:px-10 ${bottomSpacerClass}`}
      >
        {/* DISCOVER VIEW */}
        {activeTab === 'discover' && (
          <div className="space-y-8">
            {/* Search & Category Filter Bar */}
            <section aria-label="Search and filters" className="space-y-3.5">
              <div className="relative max-w-xl">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9BA1AE]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search classics, authors, or LibriVox catalog..."
                  aria-label="Search public-domain audiobooks"
                  className="h-11 w-full rounded-xl bg-[#13161D] pr-12 pl-10 text-sm text-[#F4F1EA] ring-1 ring-white/[0.08] placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute top-1/2 right-0.5 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[#9BA1AE] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div
                className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
                role="group"
                aria-label="Audiobook category filters"
              >
                {CATEGORY_FILTERS.map((category) => {
                  const active = selectedCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedCategory(category)}
                      className={`min-h-[44px] rounded-full px-4 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93C] ${
                        active
                          ? 'bg-[#E5A93C] font-semibold text-[#0B0D11]'
                          : 'bg-[#13161D] text-[#A7ADB9] ring-1 ring-white/[0.08] hover:bg-[#1B1F29] hover:text-[#F4F1EA]'
                      }`}
                    >
                      {category}
                    </button>
                  );
                })}
              </div>
            </section>

            {isFilteringDiscover ? (
              <section aria-label="Filtered results" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-xl font-semibold text-[#F4F1EA]">
                    {searchQuery.trim()
                      ? `Results for "${searchQuery.trim()}"`
                      : selectedCategory}
                  </h2>
                  <div role="status" aria-live="polite" className="text-xs">
                    {isSearching ? (
                      <span className="inline-flex items-center gap-1.5 text-[#9BA1AE]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E5A93C]" aria-hidden="true" />
                        <span>Scanning LibriVox library</span>
                      </span>
                    ) : addedNotice ? (
                      <span className="font-medium text-[#E5A93C]">
                        {addedNotice}
                      </span>
                    ) : (
                      <span className="sr-only">
                        {filteredBooks.length} {filteredBooks.length === 1 ? 'result' : 'results'} shown
                      </span>
                    )}
                  </div>
                </div>

                {filteredBooks.length === 0 && !isSearching ? (
                  <div className="rounded-2xl bg-[#13161D] px-6 py-12 text-center ring-1 ring-white/[0.08]">
                    <p className="text-sm font-medium text-[#F4F1EA]">
                      No matching audiobooks found
                    </p>
                    <p className="mt-1 text-xs text-[#9BA1AE]">
                      Try another title, author name, or reset your category filter.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory('All');
                      }}
                      className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-white/[0.07] px-4 text-xs font-medium text-[#F4F1EA] hover:bg-white/[0.12] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                    >
                      Reset Filters
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 lg:gap-6">
                    {filteredBooks.map((book) => (
                      <BookCard
                        key={book.id}
                        book={book}
                        progress={progressMap[book.id]}
                        onSelect={handleOpenBook}
                        onQuickPlay={handlePlayBook}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <>
                <HeroBanner
                  slides={heroSlides}
                  progressMap={progressMap}
                  isBookSaved={isBookSaved}
                  onListenNow={handlePlayBook}
                  onOpenDetails={handleOpenBook}
                  onToggleSave={toggleSaveBook}
                />

                {continueBooks.length > 0 && (
                  <BookCarouselRail
                    title="Continue Listening"
                    subtitle="Your 15 most recent unfinished audiobooks"
                    books={continueBooks}
                    progressMap={progressMap}
                    onSelectBook={handleOpenBook}
                    onQuickPlay={handlePlayBook}
                  />
                )}

                <Top10CarouselRail
                  items={top10Books}
                  progressMap={progressMap}
                  isLoading={isTop10Loading}
                  onSelectBook={handleOpenBook}
                  onQuickPlay={handlePlayBook}
                />

                {user && recommendations.books.length > 0 && (
                  <RecommendedCarouselRail
                    recommendations={recommendations}
                    progressMap={progressMap}
                    onSelectBook={handleOpenBook}
                    onQuickPlay={handlePlayBook}
                  />
                )}

                <BookCarouselRail
                  title="Popular Classics"
                  subtitle="Essential unabridged literature in the public domain"
                  books={popularClassics}
                  progressMap={progressMap}
                  onSelectBook={handleOpenBook}
                  onQuickPlay={handlePlayBook}
                />

                <BookCarouselRail
                  title="Short Listens (Under 3 Hours)"
                  subtitle="Focused essays, novellas, and afternoon editions"
                  books={shortListens}
                  progressMap={progressMap}
                  onSelectBook={handleOpenBook}
                  onQuickPlay={handlePlayBook}
                />

                <BookCarouselRail
                  title="Mystery & Gothic"
                  subtitle="Atmospheric tales for late-night listening"
                  books={mysteryGothic}
                  progressMap={progressMap}
                  onSelectBook={handleOpenBook}
                  onQuickPlay={handlePlayBook}
                />

                <BookCarouselRail
                  title="Sci-Fi & Fantasy"
                  subtitle="Speculative journeys and timeless adventures"
                  books={sciFiFantasy}
                  progressMap={progressMap}
                  onSelectBook={handleOpenBook}
                  onQuickPlay={handlePlayBook}
                />
              </>
            )}
          </div>
        )}

        {/* BROWSE VIEW */}
        {activeTab === 'browse' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h1 className="font-display text-2xl font-semibold text-[#F4F1EA] sm:text-3xl">
                  Browse Catalog
                </h1>
                <p className="mt-1 text-sm text-[#9BA1AE]">
                  Explore {catalogBooks.length} public-domain LibriVox audiobooks or search to scan and add more.
                </p>
              </div>
              <span className="font-mono-tabular text-xs text-[#9BA1AE]">
                {filteredBooks.length} {filteredBooks.length === 1 ? 'title' : 'titles'}
              </span>
            </div>

            <div className="relative max-w-xl">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9BA1AE]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by book title or author (e.g. Moby Dick, Tolstoy)..."
                aria-label="Browse public-domain audiobooks"
                className="h-11 w-full rounded-xl bg-[#13161D] pr-12 pl-10 text-sm text-[#F4F1EA] ring-1 ring-white/[0.08] placeholder:text-[#8C93A1] focus:ring-[#E5A93C] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-0.5 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[#9BA1AE] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div
              className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
              role="group"
              aria-label="Browse category filters"
            >
              {CATEGORY_FILTERS.map((category) => {
                const active = selectedCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedCategory(category)}
                    className={`min-h-[44px] rounded-full px-4 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93C] ${
                      active
                        ? 'bg-[#E5A93C] font-semibold text-[#0B0D11]'
                        : 'bg-[#13161D] text-[#A7ADB9] ring-1 ring-white/[0.08] hover:bg-[#1B1F29] hover:text-[#F4F1EA]'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>

            <div role="status" aria-live="polite">
              {isSearching ? (
                <div className="flex items-center gap-2 text-xs text-[#9BA1AE]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#E5A93C]" aria-hidden="true" />
                  <span>Scanning LibriVox library for matching recordings...</span>
                </div>
              ) : (
                addedNotice && (
                  <p className="text-xs font-medium text-[#E5A93C]">{addedNotice}</p>
                )
              )}
            </div>

            {filteredBooks.length === 0 && !isSearching ? (
              <div className="rounded-2xl bg-[#13161D] px-6 py-12 text-center ring-1 ring-white/[0.08]">
                <p className="text-sm font-medium text-[#F4F1EA]">
                  No audiobooks matched your filter
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('All');
                  }}
                  className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-white/[0.07] px-4 text-xs font-medium text-[#F4F1EA] hover:bg-white/[0.12] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                >
                  Show All Books
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 lg:gap-6">
                {filteredBooks.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    progress={progressMap[book.id]}
                    onSelect={handleOpenBook}
                    onQuickPlay={handlePlayBook}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* LIBRARY VIEW */}
        {activeTab === 'library' && (
          <div className="space-y-8">
            <div>
              <h1 className="font-display text-2xl font-semibold text-[#F4F1EA] sm:text-3xl">
                Your Library
              </h1>
              <p className="mt-1 text-sm text-[#9BA1AE]">
                Saved editions and synced listening progress.
              </p>
            </div>

            {!user ? (
              <div className="rounded-2xl bg-[#13161D] p-7 text-center ring-1 ring-white/[0.08] sm:p-10">
                <BookMarked
                  className="mx-auto h-9 w-9 text-[#E5A93C]"
                  aria-hidden="true"
                />
                <h2 className="font-display mt-4 text-xl font-semibold text-[#F4F1EA]">
                  Sign in to save books & track progress
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-[#9BA1AE]">
                  Create an account or sign in to bookmark titles, pick up right where
                  you paused, and customize your reader profile.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal(
                        'signin',
                        'Sign in to save books and sync timestamps.'
                      )
                    }
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-[#E5A93C] px-6 text-sm font-semibold text-[#0B0D11] transition-colors hover:bg-[#EEB854] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal(
                        'signup',
                        'Create an account to unlock your library and reader profile.'
                      )
                    }
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-white/[0.08] px-5 text-sm font-medium text-[#F4F1EA] ring-1 ring-white/10 transition-colors hover:bg-white/[0.14] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                  >
                    Create Account
                  </button>
                </div>
              </div>
            ) : (
              <>
                {continueBooks.length > 0 && (
                  <BookCarouselRail
                    title="In Progress"
                    books={continueBooks}
                    progressMap={progressMap}
                    onSelectBook={handleOpenBook}
                    onQuickPlay={handlePlayBook}
                  />
                )}

                <section aria-label="Saved books" className="space-y-4">
                  <h2 className="font-display text-lg font-semibold text-[#F4F1EA] sm:text-xl">
                    Saved Books ({savedBooks.length})
                  </h2>

                  {savedBooks.length === 0 ? (
                    <div className="rounded-2xl bg-[#13161D] px-6 py-10 text-center ring-1 ring-white/[0.08]">
                      <p className="text-sm font-medium text-[#F4F1EA]">
                        No saved books yet
                      </p>
                      <p className="mt-1 text-xs text-[#9BA1AE]">
                        Open any audiobook and tap Save to Library to keep it here.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('discover')}
                        className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-white/[0.08] px-4 text-xs font-medium text-[#F4F1EA] hover:bg-white/[0.12] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                      >
                        Explore Discover
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 lg:gap-6">
                      {savedBooks.map((item) => (
                        <BookCard
                          key={item.bookId}
                          book={item.bookSnapshot}
                          progress={progressMap[item.bookId]}
                          onSelect={handleOpenBook}
                          onQuickPlay={handlePlayBook}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {/* PROFILE VIEW */}
        {activeTab === 'profile' && (
          <div className="mx-auto max-w-2xl space-y-6">
            <div>
              <h1 className="font-display text-2xl font-semibold text-[#F4F1EA] sm:text-3xl">
                Reader Profile
              </h1>
              <p className="mt-1 text-sm text-[#9BA1AE]">
                Customize your photo, bio, email visibility, and optional mature-book lock.
              </p>
            </div>

            {user ? (
              <>
                <div className="rounded-2xl bg-[#13161D] p-6 ring-1 ring-white/[0.08]">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full bg-[#0B0D11] ring-2 ring-white/15">
                        {user.avatarUrl ? (
                          <img
                            src={user.avatarUrl}
                            alt={user.displayName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#7A818F]">
                            <User className="h-7 w-7" aria-hidden="true" />
                          </div>
                        )}
                      </div>

                      <div>
                        <h2 className="font-display text-xl font-semibold text-[#F4F1EA]">
                          {user.displayName}
                        </h2>
                        {user.email ? (
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#9BA1AE]">
                            <span>{user.email}</span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-[#C2C7D0]">
                              {user.emailVisible ? (
                                <>
                                  <Eye className="h-3.5 w-3.5 text-[#E5A93C]" aria-hidden="true" />
                                  <span>Visible to others</span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="h-3.5 w-3.5 text-[#8C93A1]" aria-hidden="true" />
                                  <span>Invisible to others</span>
                                </>
                              )}
                            </span>
                          </p>
                        ) : (
                          <p className="mt-0.5 text-xs text-[#9BA1AE]">
                            No email added
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openProfileModal()}
                        aria-label="Edit profile"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/[0.08] px-3.5 text-xs font-medium text-[#F4F1EA] ring-1 ring-white/10 transition-colors hover:bg-white/[0.14] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-[#E5A93C]" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={signOut}
                        aria-label="Sign out of your account"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/[0.05] px-3.5 text-xs font-medium text-[#9BA1AE] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>

                  {user.bio ? (
                    <p className="mt-4 text-sm leading-relaxed text-[#C2C7D0]">
                      {user.bio}
                    </p>
                  ) : (
                    <p className="mt-4 text-xs text-[#9BA1AE]">
                      No bio written yet. Tap Edit to add a short introduction.
                    </p>
                  )}

                  {/* Quick Email Visibility Toggle */}
                  {user.email && (
                    <div className="mt-5 flex items-center justify-between gap-4 border-t border-white/[0.08] pt-4">
                      <div>
                        <p className="text-xs font-medium text-[#F4F1EA]">
                          Email Visibility
                        </p>
                        <p className="text-[11px] text-[#9BA1AE]">
                          {user.emailVisible
                            ? 'Other readers can see your email on your public card.'
                            : 'Your email is hidden from other readers.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={user.emailVisible}
                        aria-label="Toggle email visibility"
                        disabled={togglingVisibility}
                        onClick={handleQuickToggleEmailVisibility}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl px-1 focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                      >
                        <span
                          className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                            user.emailVisible ? 'bg-[#E5A93C]' : 'bg-white/20'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-[#0B0D11] transition-transform ${
                              user.emailVisible ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </span>
                      </button>
                    </div>
                  )}

                  {/* Stats & Mature Access */}
                  <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/[0.08] pt-5">
                    <div>
                      <p className="text-xs text-[#9BA1AE]">Saved Books</p>
                      <p className="font-mono-tabular mt-1 text-2xl font-semibold text-[#F4F1EA]">
                        {savedBooks.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#9BA1AE]">Books In Progress</p>
                      <p className="font-mono-tabular mt-1 text-2xl font-semibold text-[#F4F1EA]">
                        {continueListening.length}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Mature Content Protection Card */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#13161D] p-5 ring-1 ring-white/[0.08]">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold text-[#F4F1EA]">
                      {matureUnlocked ? (
                        <Unlock className="h-4 w-4 text-[#E5A93C]" aria-hidden="true" />
                      ) : (
                        <Lock className="h-4 w-4 text-[#9BA1AE]" aria-hidden="true" />
                      )}
                      <span>
                        Mature Books:{' '}
                        {matureUnlocked ? 'Unlocked for Session' : 'Password Protected'}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-[#9BA1AE]">
                      A password is optional for your profile and only requested when opening
                      titles of a more mature nature.
                    </p>
                  </div>

                  {matureUnlocked ? (
                    <button
                      type="button"
                      onClick={lockMatureContent}
                      className="min-h-[44px] rounded-xl bg-white/[0.07] px-4 text-xs font-medium text-[#F4F1EA] ring-1 ring-white/10 hover:bg-white/[0.12] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                    >
                      Lock Mature Titles
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => requestMatureAccess(sampleMatureBook, () => {})}
                      className="min-h-[44px] rounded-xl bg-[#E5A93C] px-4 text-xs font-semibold text-[#0B0D11] hover:bg-[#EEB854] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
                    >
                      Unlock Mature Titles
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="rounded-2xl bg-[#13161D] p-6 ring-1 ring-white/[0.08]">
                <h2 className="font-display text-lg font-semibold text-[#F4F1EA]">
                  Sign In to Create Your Profile
                </h2>
                <p className="mt-1.5 text-sm text-[#9BA1AE]">
                  Create an account or sign in first—then you can upload your profile
                  photo, write a bio, choose whether your email is visible to others,
                  and optionally protect mature titles.
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openAuthModal('signin')}
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-[#E5A93C] px-5 text-sm font-semibold text-[#0B0D11] transition-colors hover:bg-[#EEB854] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuthModal('signup')}
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-white/[0.08] px-5 text-sm font-medium text-[#F4F1EA] ring-1 ring-white/10 transition-colors hover:bg-white/[0.14] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                  >
                    Create Account
                  </button>
                </div>
              </div>
            )}

            {/* Community Reader Cards (Demonstrates server-enforced email visibility) */}
            {publicProfiles.length > 0 && (
              <div className="space-y-3 rounded-2xl bg-[#13161D] p-6 ring-1 ring-white/[0.08]">
                <div>
                  <h3 className="text-sm font-semibold text-[#F4F1EA]">
                    Public Reader Cards
                  </h3>
                  <p className="mt-0.5 text-xs text-[#9BA1AE]">
                    Preview of how profiles appear to others—emails marked invisible are
                    excluded automatically.
                  </p>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  {publicProfiles.map((pub) => (
                    <div key={pub.id} className="flex items-start gap-3 py-3 first:pt-1 last:pb-0">
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#0B0D11] ring-1 ring-white/10">
                        {pub.avatarUrl ? (
                          <img
                            src={pub.avatarUrl}
                            alt={pub.displayName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#8C93A1]">
                            <User className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs">
                          <span className="font-semibold text-[#F4F1EA]">
                            {pub.displayName}
                          </span>
                          {pub.email ? (
                            <span className="text-[#E5A93C]">{pub.email}</span>
                          ) : (
                            <span className="text-[#9BA1AE]">Email hidden</span>
                          )}
                        </div>
                        {pub.bio && (
                          <p className="mt-1 text-xs text-[#9BA1AE]">{pub.bio}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-[#13161D] p-6 ring-1 ring-white/[0.08]">
              <h3 className="text-sm font-semibold text-[#F4F1EA]">
                Public Domain Audio Sources
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#9BA1AE]">
                All recordings in Aublix are free, public-domain works sourced from
                LibriVox volunteers and hosted by the Internet Archive. The catalog
                currently includes {catalogBooks.length} complete works (
                {formatDurationCompact(
                  catalogBooks.reduce((s, b) => s + b.totalDurationSeconds, 0)
                )}{' '}
                total runtime), with audio streaming directly from Archive.org.
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-white/[0.08] bg-[#101319]/95 backdrop-blur-lg md:hidden"
      >
        <div className="pb-safe grid h-16 grid-cols-4 items-center">
          {(
            [
              { id: 'discover', label: 'Discover', icon: Compass },
              { id: 'browse', label: 'Browse', icon: Search },
              { id: 'library', label: 'Library', icon: BookMarked },
              { id: 'profile', label: 'Profile', icon: User },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-2 focus-visible:outline-[#E5A93C] ${
                  active ? 'text-[#E5A93C]' : 'text-[#9BA1AE]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="text-[11px] font-medium tracking-tight">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Persistent Audio Players & Modals */}
      <MiniPlayer />
      <FullScreenPlayer />
      <BookDetailDrawer
        book={selectedBook}
        onClose={() => setSelectedBook(null)}
      />
      <AuthModal />
      <ProfileModal />
      <MatureGateModal />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <AudioPlayerProvider>
          <StreamingAppShell />
        </AudioPlayerProvider>
      </AuthProvider>
    </MotionConfig>
  );
}
