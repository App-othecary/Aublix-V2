import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { useRef } from 'react';
import { formatDurationCompact } from '../lib/format';
import {
  Audiobook,
  ListeningProgress,
  RankedAudiobook,
} from '../types/audiobook';
import { BookCover } from './BookCover';

interface Top10CarouselRailProps {
  title?: string;
  subtitle?: string;
  items: RankedAudiobook[];
  progressMap?: Record<string, ListeningProgress>;
  isLoading?: boolean;
  onSelectBook: (book: Audiobook) => void;
  onQuickPlay?: (book: Audiobook) => void;
}

export function Top10CarouselRail({
  title = 'Top 10 on Aublix',
  subtitle = 'Most listened public-domain audiobooks across the community',
  items,
  progressMap,
  isLoading = false,
  onSelectBook,
  onQuickPlay,
}: Top10CarouselRailProps) {
  const railRef = useRef<HTMLDivElement | null>(null);

  if (!isLoading && items.length === 0) return null;

  const scrollByAmount = (direction: 'prev' | 'next') => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(280, el.clientWidth * 0.72);
    el.scrollBy({
      left: direction === 'next' ? distance : -distance,
      behavior: 'smooth',
    });
  };

  return (
    <section aria-label={title} className="space-y-3.5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight text-[#F4F1EA] sm:text-xl">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[#8C93A1]">{subtitle}</p>
          )}
        </div>

        <div className="hidden items-center gap-1.5 sm:flex">
          <button
            type="button"
            onClick={() => scrollByAmount('prev')}
            aria-label={`Scroll ${title} left`}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.04] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount('next')}
            aria-label={`Scroll ${title} right`}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.04] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isLoading && items.length === 0 ? (
        <div className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:gap-5 sm:px-0">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="w-[172px] shrink-0 pl-7 sm:w-[198px] sm:pl-8 lg:w-[214px]"
            >
              <div className="aspect-[2/3] w-full animate-pulse rounded-xl bg-white/[0.05]" />
              <div className="mt-2.5 h-3.5 w-3/4 animate-pulse rounded bg-white/[0.05]" />
              <div className="mt-1.5 h-3 w-1/2 animate-pulse rounded bg-white/[0.04]" />
            </div>
          ))}
        </div>
      ) : (
        <div
          ref={railRef}
          className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:gap-6 sm:px-0"
        >
          {items.map(({ rank, book, listenerCount }) => {
            const progress = progressMap?.[book.id];
            const progressFraction =
              progress && book.totalDurationSeconds > 0
                ? Math.min(1, progress.totalElapsedSeconds / book.totalDurationSeconds)
                : undefined;
            const leftPadClass =
              rank >= 10 ? 'pl-9 sm:pl-11' : 'pl-6 sm:pl-8';

            return (
              <article
                key={book.id}
                className="group relative flex w-[172px] shrink-0 snap-start flex-col text-left sm:w-[198px] lg:w-[214px]"
              >
                <div className={`relative ${leftPadClass}`}>
                  <span
                    aria-hidden="true"
                    className={`font-display pointer-events-none absolute bottom-0 left-0 z-10 select-none text-[64px] leading-[0.78] font-bold tracking-[-0.06em] tabular-nums drop-shadow-[0_6px_14px_rgba(11,13,17,0.96)] [-webkit-text-stroke:2px_#0B0D11] sm:text-[74px] ${
                      rank <= 3 ? 'text-[#E5A93C]' : 'text-[#EFE9DC]'
                    }`}
                  >
                    {rank}
                  </span>

                  <button
                    type="button"
                    onClick={() => onSelectBook(book)}
                    aria-label={`Rank ${rank}: Open ${book.title} by ${book.author}`}
                    className="block w-full rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
                  >
                    <BookCover
                      title={book.title}
                      author={book.author}
                      coverUrl={book.coverUrl}
                      accentColor={book.coverAccent}
                      progressFraction={progressFraction}
                      priority={rank <= 4}
                    />
                  </button>

                  {onQuickPlay && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickPlay(book);
                      }}
                      aria-label={`Play ${book.title}`}
                      className="absolute right-2.5 bottom-3 z-20 hidden h-11 w-11 items-center justify-center rounded-full bg-[#0B0D11]/85 text-[#F4F1EA] opacity-0 shadow-lg ring-1 ring-white/20 backdrop-blur-md transition-all duration-150 group-hover:opacity-100 hover:bg-[#E5A93C] hover:text-[#0B0D11] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[#E5A93C] sm:flex"
                    >
                      <Play
                        className="h-4 w-4 translate-x-0.5 fill-current"
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onSelectBook(book)}
                  className={`mt-2.5 flex min-h-[44px] flex-col items-start text-left focus-visible:outline-2 focus-visible:outline-[#E5A93C] ${leftPadClass}`}
                >
                  <h3 className="line-clamp-1 text-sm font-semibold tracking-tight text-[#F4F1EA] transition-colors group-hover:text-[#E5A93C]">
                    {book.title}
                  </h3>
                  <div className="mt-0.5 flex w-full items-center gap-1.5 text-xs text-[#9BA1AE]">
                    <span className="truncate">{book.author}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular shrink-0 text-[11px]">
                      {listenerCount > 0
                        ? `${listenerCount} ${listenerCount === 1 ? 'listener' : 'listeners'}`
                        : formatDurationCompact(book.totalDurationSeconds)}
                    </span>
                  </div>
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
