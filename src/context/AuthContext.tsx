import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  Audiobook,
  ListeningProgress,
  PublicProfilePreview,
  SavedBook,
  UserProfile,
} from '../types/audiobook';

export interface SaveProfileInput {
  displayName: string;
  bio: string;
  email: string;
  emailVisible: boolean;
  avatarUrl: string;
  maturePassword?: string;
  clearMaturePassword?: boolean;
}

interface PendingMatureGate {
  book: Audiobook;
  onUnlocked: () => void;
}

interface AuthContextValue {
  user: UserProfile | null;
  isAuthLoading: boolean;
  isSupabaseMode: boolean;
  publicProfiles: PublicProfilePreview[];
  refreshPublicProfiles: () => Promise<void>;
  savedBooks: SavedBook[];
  progressMap: Record<string, ListeningProgress>;
  continueListening: ListeningProgress[];
  isBookSaved: (bookId: string) => boolean;
  toggleSaveBook: (book: Audiobook) => Promise<void>;
  upsertProgress: (entry: Omit<ListeningProgress, 'lastListenedAt'>) => Promise<void>;
  saveProfile: (input: SaveProfileInput) => Promise<{ error?: string }>;
  matureUnlocked: boolean;
  pendingMatureGate: PendingMatureGate | null;
  requestMatureAccess: (book: Audiobook, onUnlocked: () => void) => void;
  closeMatureGate: () => void;
  unlockMatureContent: (password: string) => Promise<{ error?: string }>;
  lockMatureContent: () => void;
  signOut: () => Promise<void>;
  profileModalOpen: boolean;
  profilePromptReason: string | null;
  openProfileModal: (reason?: string) => void;
  closeProfileModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [localToken, setLocalToken] = useState<string | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(isSupabaseConfigured);
  const [publicProfiles, setPublicProfiles] = useState<PublicProfilePreview[]>([]);
  const [savedBooks, setSavedBooks] = useState<SavedBook[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, ListeningProgress>>({});
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profilePromptReason, setProfilePromptReason] = useState<string | null>(null);
  const [matureUnlocked, setMatureUnlocked] = useState(false);
  const [pendingMatureGate, setPendingMatureGate] = useState<PendingMatureGate | null>(null);

  const refreshPublicProfiles = useCallback(async () => {
    try {
      const res = await fetch('/api/profiles/public');
      if (!res.ok) return;
      const json = (await res.json()) as { profiles?: PublicProfilePreview[] };
      if (Array.isArray(json.profiles)) {
        setPublicProfiles(json.profiles);
      }
    } catch {
      // Ignore transient preview errors
    }
  }, []);

  useEffect(() => {
    refreshPublicProfiles();
  }, [refreshPublicProfiles]);

  const loadSupabaseUserData = useCallback(async (userId: string) => {
    if (!supabase) return;
    const [{ data: profileRow }, { data: savedRows }, { data: progressRows }] =
      await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase
          .from('saved_books')
          .select('book_id, saved_at, book_snapshot')
          .eq('user_id', userId)
          .order('saved_at', { ascending: false }),
        supabase
          .from('listening_progress')
          .select('*')
          .eq('user_id', userId)
          .order('last_listened_at', { ascending: false }),
      ]);

    if (profileRow) {
      setUser((prev) => ({
        id: userId,
        email: profileRow.email || prev?.email || '',
        emailVisible: Boolean(profileRow.email_visible),
        displayName:
          profileRow.display_name ||
          prev?.displayName ||
          (profileRow.email ? profileRow.email.split('@')[0] : 'Reader'),
        bio: profileRow.bio || '',
        avatarUrl: profileRow.avatar_url || '',
        hasMaturePassword: Boolean(profileRow.has_mature_password),
        authProvider: 'supabase',
      }));
    }

    if (Array.isArray(savedRows)) {
      setSavedBooks(
        savedRows
          .filter((r) => r.book_snapshot)
          .map((r) => ({
            bookId: r.book_id,
            savedAt: r.saved_at,
            bookSnapshot: r.book_snapshot as Audiobook,
          }))
      );
    }

    if (Array.isArray(progressRows)) {
      const nextMap: Record<string, ListeningProgress> = {};
      for (const r of progressRows) {
        nextMap[r.book_id] = {
          bookId: r.book_id,
          chapterIndex: Number(r.chapter_index) || 0,
          chapterTitle: r.chapter_title || '',
          positionSeconds: Number(r.position_seconds) || 0,
          chapterDurationSeconds: Number(r.chapter_duration_seconds) || 0,
          totalElapsedSeconds: Number(r.total_elapsed_seconds) || 0,
          totalBookDurationSeconds: Number(r.total_book_duration_seconds) || 0,
          playbackSpeed: Number(r.playback_speed) || 1,
          completed: Boolean(r.completed),
          lastListenedAt: r.last_listened_at,
          bookSnapshot: r.book_snapshot as Audiobook | undefined,
        };
      }
      setProgressMap(nextMap);
    }
  }, []);

  // Initialize Supabase session listener if configured
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setIsAuthLoading(false);
      return;
    }

    let active = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      if (session?.user) {
        const email = session.user.email || '';
        setUser({
          id: session.user.id,
          email,
          emailVisible: false,
          displayName:
            (session.user.user_metadata?.display_name as string) ||
            (email ? email.split('@')[0] : 'Reader'),
          bio: '',
          avatarUrl: '',
          hasMaturePassword: false,
          authProvider: 'supabase',
        });
        loadSupabaseUserData(session.user.id);
      }
      setIsAuthLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        const email = session.user.email || '';
        setUser({
          id: session.user.id,
          email,
          emailVisible: false,
          displayName:
            (session.user.user_metadata?.display_name as string) ||
            (email ? email.split('@')[0] : 'Reader'),
          bio: '',
          avatarUrl: '',
          hasMaturePassword: false,
          authProvider: 'supabase',
        });
        loadSupabaseUserData(session.user.id);
      } else {
        setUser(null);
        setSavedBooks([]);
        setProgressMap({});
      }
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadSupabaseUserData]);

  const openProfileModal = useCallback((reason?: string) => {
    setProfilePromptReason(reason || null);
    setProfileModalOpen(true);
  }, []);

  const closeProfileModal = useCallback(() => {
    setProfileModalOpen(false);
    setProfilePromptReason(null);
  }, []);

  const saveProfile = useCallback(
    async (input: SaveProfileInput): Promise<{ error?: string }> => {
      if (isSupabaseConfigured && supabase && user?.authProvider === 'supabase') {
        const { error } = await supabase.from('profiles').upsert({
          id: user.id,
          email: input.email,
          email_visible: input.emailVisible,
          display_name: input.displayName,
          bio: input.bio,
          avatar_url: input.avatarUrl,
          has_mature_password: input.clearMaturePassword
            ? false
            : Boolean(input.maturePassword || user.hasMaturePassword),
        });
        if (error) return { error: error.message };
        setUser((prev) =>
          prev
            ? {
                ...prev,
                displayName: input.displayName,
                bio: input.bio,
                email: input.email,
                emailVisible: input.emailVisible,
                avatarUrl: input.avatarUrl,
                hasMaturePassword: input.clearMaturePassword
                  ? false
                  : Boolean(input.maturePassword || prev.hasMaturePassword),
              }
            : null
        );
        closeProfileModal();
        return {};
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (localToken) {
        headers.Authorization = `Bearer ${localToken}`;
      }

      const res = await fetch('/api/profile', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      const json = (await res.json()) as {
        token?: string;
        profile?: UserProfile;
        error?: string;
      };
      if (!res.ok || !json.token || !json.profile) {
        return { error: json.error || 'Unable to save profile.' };
      }

      setLocalToken(json.token);
      setUser(json.profile);
      await refreshPublicProfiles();
      closeProfileModal();
      return {};
    },
    [localToken, user, closeProfileModal, refreshPublicProfiles]
  );

  const requestMatureAccess = useCallback(
    (book: Audiobook, onUnlocked: () => void) => {
      if (!book.isMature || matureUnlocked) {
        onUnlocked();
        return;
      }
      setPendingMatureGate({ book, onUnlocked });
    },
    [matureUnlocked]
  );

  const closeMatureGate = useCallback(() => {
    setPendingMatureGate(null);
  }, []);

  const unlockMatureContent = useCallback(
    async (password: string): Promise<{ error?: string }> => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (localToken) {
        headers.Authorization = `Bearer ${localToken}`;
      }

      const res = await fetch('/api/profile/mature-unlock', {
        method: 'POST',
        headers,
        body: JSON.stringify({ password }),
      });
      const json = (await res.json()) as {
        unlocked?: boolean;
        hasMaturePassword?: boolean;
        error?: string;
      };

      if (!res.ok || !json.unlocked) {
        return { error: json.error || 'Incorrect password.' };
      }

      setMatureUnlocked(true);
      if (json.hasMaturePassword) {
        setUser((prev) => (prev ? { ...prev, hasMaturePassword: true } : prev));
      }

      const callback = pendingMatureGate?.onUnlocked;
      setPendingMatureGate(null);
      if (callback) {
        callback();
      }
      return {};
    },
    [localToken, pendingMatureGate]
  );

  const lockMatureContent = useCallback(() => {
    setMatureUnlocked(false);
  }, []);

  const signOut = useCallback(async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    setLocalToken(null);
    setUser(null);
    setSavedBooks([]);
    setProgressMap({});
    setMatureUnlocked(false);
  }, []);

  const isBookSaved = useCallback(
    (bookId: string) => savedBooks.some((b) => b.bookId === bookId),
    [savedBooks]
  );

  const toggleSaveBook = useCallback(
    async (book: Audiobook) => {
      if (!user) {
        openProfileModal(
          `Create your reader profile to save "${book.title}" to your library.`
        );
        return;
      }

      const alreadySaved = savedBooks.some((b) => b.bookId === book.id);

      if (alreadySaved) {
        setSavedBooks((prev) => prev.filter((b) => b.bookId !== book.id));
        if (isSupabaseConfigured && supabase && user.authProvider === 'supabase') {
          await supabase
            .from('saved_books')
            .delete()
            .eq('user_id', user.id)
            .eq('book_id', book.id);
        } else if (localToken) {
          await fetch(`/api/library/${encodeURIComponent(book.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${localToken}` },
          });
        }
      } else {
        const newItem: SavedBook = {
          bookId: book.id,
          savedAt: new Date().toISOString(),
          bookSnapshot: book,
        };
        setSavedBooks((prev) => [newItem, ...prev.filter((b) => b.bookId !== book.id)]);

        if (isSupabaseConfigured && supabase && user.authProvider === 'supabase') {
          await supabase.from('saved_books').upsert(
            {
              user_id: user.id,
              book_id: book.id,
              title: book.title,
              author: book.author,
              cover_url: book.coverUrl,
              genre: book.genre,
              total_duration_seconds: book.totalDurationSeconds,
              book_snapshot: book,
              saved_at: newItem.savedAt,
            },
            { onConflict: 'user_id,book_id' }
          );
        } else if (localToken) {
          await fetch('/api/library', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${localToken}`,
            },
            body: JSON.stringify({ bookId: book.id, bookSnapshot: book }),
          });
        }
      }
    },
    [user, savedBooks, localToken, openProfileModal]
  );

  const upsertProgress = useCallback(
    async (entry: Omit<ListeningProgress, 'lastListenedAt'>) => {
      if (!user) return;
      const nowIso = new Date().toISOString();
      const fullEntry: ListeningProgress = {
        ...entry,
        lastListenedAt: nowIso,
      };

      setProgressMap((prev) => ({
        ...prev,
        [entry.bookId]: fullEntry,
      }));

      if (isSupabaseConfigured && supabase && user.authProvider === 'supabase') {
        await supabase.from('listening_progress').upsert(
          {
            user_id: user.id,
            book_id: entry.bookId,
            chapter_index: entry.chapterIndex,
            chapter_title: entry.chapterTitle,
            position_seconds: entry.positionSeconds,
            chapter_duration_seconds: entry.chapterDurationSeconds,
            total_elapsed_seconds: entry.totalElapsedSeconds,
            total_book_duration_seconds: entry.totalBookDurationSeconds,
            playback_speed: entry.playbackSpeed,
            completed: entry.completed,
            book_snapshot: entry.bookSnapshot,
            last_listened_at: nowIso,
          },
          { onConflict: 'user_id,book_id' }
        );
      } else if (localToken) {
        await fetch('/api/progress', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${localToken}`,
          },
          body: JSON.stringify(fullEntry),
        });
      }
    },
    [user, localToken]
  );

  const continueListening = useMemo(() => {
    return Object.values(progressMap)
      .filter((p) => p.bookSnapshot && !p.completed && p.totalElapsedSeconds > 2)
      .sort((a, b) => b.lastListenedAt.localeCompare(a.lastListenedAt));
  }, [progressMap]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthLoading,
        isSupabaseMode: isSupabaseConfigured,
        publicProfiles,
        refreshPublicProfiles,
        savedBooks,
        progressMap,
        continueListening,
        isBookSaved,
        toggleSaveBook,
        upsertProgress,
        saveProfile,
        matureUnlocked,
        pendingMatureGate,
        requestMatureAccess,
        closeMatureGate,
        unlockMatureContent,
        lockMatureContent,
        signOut,
        profileModalOpen,
        profilePromptReason,
        openProfileModal,
        closeProfileModal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
