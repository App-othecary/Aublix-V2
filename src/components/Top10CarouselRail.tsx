import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { useId, useRef } from 'react';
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
  const railRef = useRef<HTMLUListElement | null>(null);
  const headingId = useId();

  if (!isLoading && items.length === 0) return null;

  const scrollByAmount = (direction: 'prev' | 'next') => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(280, el.clientWidth * 0.72);
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({
      left: direction === 'next' ? distance : -distance,
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3.5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2
            id={headingId}
            className="font-display text-lg font-semibold tracking-tight text-[#F4F1EA] sm:text-xl"
          >
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[#9BA1AE]">{subtitle}</p>
          )}
        </div>

        <div className="hidden items-center gap-1.5 sm:flex">
          <button
            type="button"
            onClick={() => scrollByAmount('prev')}
            aria-label={`Scroll ${title} left`}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.04] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount('next')}
            aria-label={`Scroll ${title} right`}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.04] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isLoading && items.length === 0 ? (
        <div
          role="status"
          aria-label="Loading Top 10 audiobooks"
          className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:gap-5 sm:px-0"
        >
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
        <ul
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
            const metaText =
              listenerCount > 0
                ? `${listenerCount} ${listenerCount === 1 ? 'listener' : 'listeners'}`
                : formatDurationCompact(book.totalDurationSeconds);

            return (
              <li
                key={book.id}
                className="w-[172px] shrink-0 snap-start sm:w-[198px] lg:w-[214px]"
              >
                <article className="group relative flex w-full flex-col text-left">
                  <button
                    type="button"
                    onClick={() => onSelectBook(book)}
                    aria-label={`Rank ${rank}: ${book.title} by ${book.author}, ${metaText}`}
                    className={`flex w-full flex-col rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C] ${leftPadClass}`}
                  >
                    <div className="relative w-full">
                      <span
                        aria-hidden="true"
                        className={`font-display pointer-events-none absolute bottom-0 -left-6 z-10 select-none text-[64px] leading-[0.78] font-bold tracking-[-0.06em] tabular-nums drop-shadow-[0_6px_14px_rgba(11,13,17,0.96)] [-webkit-text-stroke:2px_#0B0D11] sm:-left-8 sm:text-[74px] ${
                          rank >= 10 ? '-left-9 sm:-left-11' : ''
                        } ${rank <= 3 ? 'text-[#E5A93C]' : 'text-[#EFE9DC]'}`}
                      >
                        {rank}
                      </span>

                      <BookCover
                        title={book.title}
                        author={book.author}
                        coverUrl={book.coverUrl}
                        accentColor={book.coverAccent}
                        progressFraction={progressFraction}
                        priority={rank <= 4}
                      />
                    </div>

                    <div className="mt-2.5 flex w-full flex-col items-start">
                      <h3 className="line-clamp-1 w-full text-sm font-semibold tracking-tight text-[#F4F1EA] transition-colors group-hover:text-[#E5A93C]">
                        {book.title}
                      </h3>
                      <div className="mt-0.5 flex w-full items-center gap-1.5 text-xs text-[#9BA1AE]">
                        <span className="truncate">{book.author}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular shrink-0 text-[11px]">
                          {metaText}
                        </span>
                      </div>
                    </div>
                  </button>

                  {onQuickPlay && (
                    <div
                      className={`pointer-events-none absolute inset-x-0 top-0 ${leftPadClass}`}
                    >
                      <div className="relative aspect-[2/3] w-full">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickPlay(book);
                          }}
                          aria-label={`Play #${rank} ${book.title}`}
                          className="pointer-events-auto absolute right-2.5 bottom-3 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-[#0B0D11]/90 text-[#F4F1EA] opacity-0 shadow-lg ring-1 ring-white/25 backdrop-blur-md transition-all duration-150 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-[#E5A93C] hover:text-[#0B0D11] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93C]"
                        >
                          <Play
                            className="h-4 w-4 translate-x-0.5 fill-current"
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
