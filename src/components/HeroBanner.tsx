import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Pause,
  Play,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDurationCompact } from '../lib/format';
import {
  Audiobook,
  ListeningProgress,
  RankedAudiobook,
} from '../types/audiobook';
import { BookCover } from './BookCover';

interface HeroBannerProps {
  slides: RankedAudiobook[];
  progressMap: Record<string, ListeningProgress>;
  isBookSaved: (bookId: string) => boolean;
  onListenNow: (book: Audiobook) => void;
  onOpenDetails: (book: Audiobook) => void;
  onToggleSave: (book: Audiobook) => void;
  autoRotateMs?: number;
}

export function HeroBanner({
  slides,
  progressMap,
  isBookSaved,
  onListenNow,
  onOpenDetails,
  onToggleSave,
  autoRotateMs = 7000,
}: HeroBannerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHoverPaused, setIsHoverPaused] = useState(false);
  const [userPausedRotation, setUserPausedRotation] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const safeIndex = slides.length > 0 ? activeIndex % slides.length : 0;
  const currentSlide = slides[safeIndex];

  useEffect(() => {
    if (slides.length <= 1 || isHoverPaused || userPausedRotation) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, autoRotateMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [slides.length, isHoverPaused, userPausedRotation, autoRotateMs]);

  if (!currentSlide) return null;

  const { book, rank } = currentSlide;
  const progress = progressMap[book.id];
  const isSaved = isBookSaved(book.id);
  const isResuming = Boolean(progress && progress.totalElapsedSeconds > 5);

  const selectSlide = (nextIdx: number) => {
    const normalized = (nextIdx + slides.length) % slides.length;
    setActiveIndex(normalized);
    const nextSlide = slides[normalized];
    if (nextSlide) {
      setLiveAnnouncement(
        `Slide ${normalized + 1} of ${slides.length}: #${nextSlide.rank} ${nextSlide.book.title} by ${nextSlide.book.author}`
      );
    }
  };

  const goPrev = () => selectSlide(safeIndex - 1);
  const goNext = () => selectSlide(safeIndex + 1);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured Top 10 audiobooks"
      onMouseEnter={() => setIsHoverPaused(true)}
      onMouseLeave={() => setIsHoverPaused(false)}
      onFocusCapture={() => setIsHoverPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsHoverPaused(false);
        }
      }}
      className="relative overflow-hidden rounded-2xl bg-[#13161D] ring-1 ring-white/[0.08]"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Atmospheric blurred cover backdrop */}
      {book.coverUrl && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            key={`bg-${book.id}`}
            src={book.coverUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="h-full w-full scale-110 object-cover opacity-25 blur-2xl transition-opacity duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D11] via-[#0B0D11]/75 to-[#0B0D11]/40 md:bg-gradient-to-r md:from-[#0B0D11] md:via-[#0B0D11]/85 md:to-transparent" />
        </div>
      )}

      <div className="relative z-10 grid grid-cols-1 items-center gap-6 p-5 sm:p-7 md:grid-cols-[1fr_220px] md:gap-10 lg:grid-cols-[1fr_250px] lg:p-10">
        {/* Copy & Actions */}
        <div className="order-2 flex flex-col items-start md:order-1">
          <p className="font-mono-tabular text-xs font-medium tracking-wide text-[#E5A93C]">
            Top 10 Spotlight · #{rank} on Aublix
          </p>

          <h1 className="font-display mt-2 max-w-2xl text-2xl leading-tight font-semibold text-balance text-[#F4F1EA] sm:text-4xl lg:text-[2.65rem]">
            {book.title}
          </h1>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#C2C7D0] sm:text-sm">
            <span>{book.author}</span>
            <span aria-hidden="true">·</span>
            <span>Read by {book.narrator}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {formatDurationCompact(book.totalDurationSeconds)}
            </span>
          </div>

          <p className="mt-4 line-clamp-3 max-w-xl text-sm leading-relaxed text-[#A7ADB9] sm:text-[15px]">
            {book.synopsis}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onListenNow(book)}
              className="inline-flex min-h-[44px] items-center gap-2.5 rounded-xl bg-[#E5A93C] px-5 py-2.5 text-sm font-semibold text-[#0B0D11] shadow-lg shadow-[#E5A93C]/15 transition-colors hover:bg-[#EEB854] active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>{isResuming ? 'Resume Listening' : 'Listen Now'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDetails(book)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/[0.07] px-4 py-2.5 text-sm font-medium text-[#F4F1EA] ring-1 ring-white/10 transition-colors hover:bg-white/[0.12] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
            >
              <Info className="h-4 w-4 text-[#C2C7D0]" aria-hidden="true" />
              <span>Chapters & Details</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleSave(book)}
              aria-pressed={isSaved}
              aria-label={isSaved ? `Remove ${book.title} from library` : `Save ${book.title} to library`}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white/[0.05] px-3 text-sm font-medium text-[#F4F1EA] ring-1 ring-white/10 transition-colors hover:bg-white/[0.12] focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
            >
              {isSaved ? (
                <Check className="h-4 w-4 text-[#E5A93C]" aria-hidden="true" />
              ) : (
                <Bookmark className="h-4 w-4 text-[#C2C7D0]" aria-hidden="true" />
              )}
            </button>
          </div>

          {slides.length > 1 && (
            <div className="mt-5 flex w-full items-center border-t border-white/[0.06] pt-4">
              <div
                className="flex w-full max-w-xs items-center gap-1.5"
                role="group"
                aria-label="Choose featured Top 10 book"
              >
                {slides.map((slide, index) => {
                  const isActive = index === safeIndex;
                  return (
                    <button
                      key={slide.book.id}
                      type="button"
                      aria-current={isActive ? 'true' : undefined}
                      aria-label={`Show #${slide.rank}: ${slide.book.title}`}
                      onClick={() => selectSlide(index)}
                      className="flex min-h-[44px] flex-1 items-center py-2 focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
                    >
                      <span
                        className={`block h-1 w-full rounded-sm transition-colors duration-200 ${
                          isActive
                            ? 'bg-[#E5A93C]'
                            : 'bg-white/[0.18] hover:bg-white/[0.35]'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Cover + Bottom-Right Slide Buttons */}
        <div className="order-1 mx-auto w-36 sm:w-44 md:order-2 md:w-full">
          <button
            type="button"
            onClick={() => onOpenDetails(book)}
            className="group block w-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E5A93C]"
            aria-label={`View details for ${book.title} by ${book.author}`}
          >
            <BookCover
              key={book.id}
              title={book.title}
              author={book.author}
              coverUrl={book.coverUrl}
              accentColor={book.coverAccent}
              priority
              progressFraction={
                progress && book.totalDurationSeconds > 0
                  ? progress.totalElapsedSeconds / book.totalDurationSeconds
                  : undefined
              }
            />
          </button>

          {slides.length > 1 && (
            <div className="mt-3 flex w-full items-center justify-end gap-1.5">
              <span className="font-mono-tabular mr-1 text-xs text-[#9BA1AE]">
                {safeIndex + 1} / {slides.length}
              </span>
              <button
                type="button"
                onClick={() => setUserPausedRotation((p) => !p)}
                aria-pressed={userPausedRotation}
                aria-label={
                  userPausedRotation
                    ? 'Resume automatic hero rotation'
                    : 'Pause automatic hero rotation'
                }
                className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.05] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
              >
                {userPausedRotation ? (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous featured book"
                className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.05] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Next featured book"
                className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.05] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
