import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, useRef } from 'react';
import {
  Audiobook,
  ListeningProgress,
  PersonalizedRecommendationsResult,
} from '../types/audiobook';
import { BookCard } from './BookCard';

interface RecommendedCarouselRailProps {
  recommendations: PersonalizedRecommendationsResult;
  progressMap?: Record<string, ListeningProgress>;
  onSelectBook: (book: Audiobook) => void;
  onQuickPlay?: (book: Audiobook) => void;
}

export function RecommendedCarouselRail({
  recommendations,
  progressMap,
  onSelectBook,
  onQuickPlay,
}: RecommendedCarouselRailProps) {
  const railRef = useRef<HTMLUListElement | null>(null);
  const headingId = useId();

  if (!recommendations.seedBook || recommendations.books.length === 0) {
    return null;
  }

  const scrollByAmount = (direction: 'prev' | 'next') => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(260, el.clientWidth * 0.72);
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
        <div className="min-w-0">
          <h2
            id={headingId}
            className="font-display truncate text-lg font-semibold tracking-tight text-[#F4F1EA] sm:text-xl"
          >
            {recommendations.heading}
          </h2>
          {recommendations.subtitle && (
            <p className="mt-0.5 truncate text-xs text-[#9BA1AE]">
              {recommendations.subtitle}
            </p>
          )}
        </div>

        <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
          <button
            type="button"
            onClick={() => scrollByAmount('prev')}
            aria-label={`Scroll ${recommendations.heading} left`}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.04] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount('next')}
            aria-label={`Scroll ${recommendations.heading} right`}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.04] text-[#C2C7D0] ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93C]"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <ul
        ref={railRef}
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:gap-5 sm:px-0"
      >
        {recommendations.books.map((book) => (
          <li
            key={book.id}
            className="w-[144px] shrink-0 snap-start sm:w-[168px] lg:w-[180px]"
          >
            <BookCard
              book={book}
              progress={progressMap?.[book.id]}
              onSelect={onSelectBook}
              onQuickPlay={onQuickPlay}
              className="w-full"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
