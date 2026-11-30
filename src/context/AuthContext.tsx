import type { SupabaseClient } from '@supabase/supabase-js';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  browserDeleteBook,
  browserListPublicProfiles,
  browserLoadUserData,
  browserSaveBook,
  browserSaveProfile,
  browserSignIn,
  browserSignUp,
  browserUnlockMature,
  browserUpsertProgress,
} from '../lib/browserAccountStore';
import {
  resolveSupabaseClient,
  supabase as initialSupabaseClient,
} from '../lib/supabase';
import {
  Audiobook,
  ListeningProgress,
  PublicProfilePreview,
  SavedBook,
  UserProfile,
} from '../types/audiobook';

export type AuthMode = 'signin' | 'signup';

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
  supabaseClient: SupabaseClient | null;
  supabaseConfigIssue: string | null;
  needsProfileOnboarding: boolean;
  dismissProfileOnboarding: () => void;
  publicProfiles: PublicProfilePreview[];
  refreshPublicProfiles: () => Promise<void>;
  savedBooks: SavedBook[];
  progressMap: Record<string, ListeningProgress>;
  continueListening: ListeningProgress[];
  isBookSaved: (bookId: string) => boolean;
  toggleSaveBook: (book: Audiobook) => Promise<void>;
  upsertProgress: (entry: Omit<ListeningProgress, 'lastListenedAt'>) => Promise<void>;
  signIn: (email: string, password: string) => Promise<{ error?: string }>;
  signUp: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<{ error?: string; notice?: string }>;
  saveProfile: (input: SaveProfileInput) => Promise<{ error?: string }>;
  matureUnlocked: boolean;
  pendingMatureGate: PendingMatureGate | null;
  requestMatureAccess: (book: Audiobook, onUnlocked: () => void) => void;
  closeMatureGate: () => void;
  unlockMatureContent: (password: string) => Promise<{ error?: string }>;
  lockMatureContent: () => void;
  signOut: () => Promise<void>;
  authModalOpen: boolean;
  authMode: AuthMode;
  authPromptReason: string | null;
  openAuthModal: (mode?: AuthMode, reason?: string) => void;
  closeAuthModal: () => void;
  profileModalOpen: boolean;
  profilePromptReason: string | null;
  openProfileModal: (reason?: string) => void;
  closeProfileModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const GUEST_PROGRESS_USER_ID = '__guest__';

async function parseJsonSafe<T>(res: Response): Promise<{ okJson: boolean; data: T | null }> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  if (!contentType.includes('application/json')) {
    return { okJson: false, data: null };
  }
  try {
    return { okJson: true, data: JSON.parse(text) as T };
  } catch {
    return { okJson: false, data: null };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [supabaseClient, setSupabaseClient] = useState<SupabaseClient | null>(
    initialSupabaseClient
  );
  const [supabaseConfigIssue, setSupabaseConfigIssue] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [localToken, setLocalToken] = useState<string | null>(null);
  const [usingBrowserFallback, setUsingBrowserFallback] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [needsProfileOnboarding, setNeedsProfileOnboarding] = useState(false);

  const [publicProfiles, setPublicProfiles] = useState<PublicProfilePreview[]>([]);
  const [savedBooks, setSavedBooks] = useState<SavedBook[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, ListeningProgress>>({});

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [authPromptReason, setAuthPromptReason] = useState<string | null>(null);

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profilePromptReason, setProfilePromptReason] = useState<string | null>(null);

  const [matureUnlocked, setMatureUnlocked] = useState(false);
  const [pendingMatureGate, setPendingMatureGate] = useState<PendingMatureGate | null>(null);

  const refreshPublicProfiles = useCallback(async () => {
    if (usingBrowserFallback) {
      const list = await browserListPublicProfiles();
      setPublicProfiles(list);
      return;
    }
    try {
      const res = await fetch('/api/profiles/public');
      const parsed = await parseJsonSafe<{ profiles?: PublicProfilePreview[] }>(res);
      if (res.ok && parsed.okJson && Array.isArray(parsed.data?.profiles)) {
        setPublicProfiles(parsed.data.profiles);
        return;
      }
    } catch {
      // Fallback to browser store below
    }
    const localList = await browserListPublicProfiles();
    if (localList.length > 0) {
      setPublicProfiles(localList);
    }
  }, [usingBrowserFallback]);

  useEffect(() => {
    refreshPublicProfiles();
  }, [refreshPublicProfiles]);

  const loadLocalUserData = useCallback(async (token: string) => {
    try {
      const [libRes, progRes] = await Promise.all([
        fetch('/api/library', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/progress', { headers: { Authorization: `Bearer ${token}` } }),
      ]);

      const libParsed = await parseJsonSafe<{
        savedBooks?: Array<{
          bookId: string;
          savedAt: string;
          bookSnapshot: Audiobook;
        }>;
      }>(libRes);
      if (libRes.ok && libParsed.okJson && Array.isArray(libParsed.data?.savedBooks)) {
        setSavedBooks(
          libParsed.data.savedBooks
            .filter((item) => item.bookSnapshot)
            .map((item) => ({
              bookId: item.bookId,
              savedAt: item.savedAt,
              bookSnapshot: item.bookSnapshot,
            }))
        );
      }

      const progParsed = await parseJsonSafe<{ progress?: ListeningProgress[] }>(progRes);
      if (progRes.ok && progParsed.okJson && Array.isArray(progParsed.data?.progress)) {
        const nextMap: Record<string, ListeningProgress> = {};
        for (const item of progParsed.data.progress) {
          nextMap[item.bookId] = item;
        }
        setProgressMap(nextMap);
      }
    } catch {
      // Non-blocking sync failure
    }
  }, []);

  const loadSupabaseUserData = useCallback(
    async (client: SupabaseClient, userId: string) => {
      const [{ data: profileRow }, { data: savedRows }, { data: progressRows }] =
        await Promise.all([
          client.from('profiles').select('*').eq('id', userId).maybeSingle(),
          client
            .from('saved_books')
            .select('book_id, saved_at, book_snapshot')
            .eq('user_id', userId)
            .order('saved_at', { ascending: false }),
          client
            .from('listening_progress')
            .select('*')
            .eq('user_id', userId)
            .order('last_listened_at', { ascending: false }),
        ]);

      if (profileRow) {
        const completed = Boolean(
          profileRow.profile_completed || profileRow.bio || profileRow.avatar_url
        );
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
          profileCompleted: completed,
          authProvider: 'supabase',
        }));
        if (!completed) {
          setNeedsProfileOnboarding(true);
        }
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
    },
    []
  );

  // Resolve runtime Supabase config & attach auth state listener
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    async function init() {
      const { client, configIssue } = await resolveSupabaseClient();
      if (!active) return;
      setSupabaseConfigIssue(configIssue || null);

      if (!client) {
        setSupabaseClient(null);
        try {
          const guestData = await browserLoadUserData(GUEST_PROGRESS_USER_ID);
          if (active) {
            setProgressMap(guestData.progressMap);
          }
        } catch {
          // Non-blocking IndexedDB fallback
        }
        if (active) setIsAuthLoading(false);
        return;
      }

      setSupabaseClient(client);
      const {
        data: { session },
      } = await client.auth.getSession();
      if (!active) return;

      if (session?.user) {
        const email = session.user.email || '';
        setUser((prev) =>
          prev?.id === session.user.id
            ? prev
            : {
                id: session.user.id,
                email,
                emailVisible: false,
                displayName:
                  (session.user.user_metadata?.display_name as string) ||
                  (email ? email.split('@')[0] : 'Reader'),
                bio: '',
                avatarUrl: '',
                hasMaturePassword: false,
                profileCompleted: false,
                authProvider: 'supabase',
              }
        );
        await loadSupabaseUserData(client, session.user.id);
      } else {
        try {
          const guestData = await browserLoadUserData(GUEST_PROGRESS_USER_ID);
          if (active) {
            setProgressMap(guestData.progressMap);
          }
        } catch {
          // Non-blocking IndexedDB fallback
        }
      }
      if (active) setIsAuthLoading(false);

      const { data: sub } = client.auth.onAuthStateChange((_event, nextSession) => {
        if (nextSession?.user) {
          const email = nextSession.user.email || '';
          setUser((prev) =>
            prev?.id === nextSession.user.id
              ? prev
              : {
                  id: nextSession.user.id,
                  email,
                  emailVisible: false,
                  displayName:
                    (nextSession.user.user_metadata?.display_name as string) ||
                    (email ? email.split('@')[0] : 'Reader'),
                  bio: '',
                  avatarUrl: '',
                  hasMaturePassword: false,
                  profileCompleted: false,
                  authProvider: 'supabase',
                }
          );
          loadSupabaseUserData(client, nextSession.user.id);
        } else {
          setUser(null);
          setSavedBooks([]);
          browserLoadUserData(GUEST_PROGRESS_USER_ID)
            .then((guestData) => setProgressMap(guestData.progressMap))
            .catch(() => setProgressMap({}));
        }
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    }

    init();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [loadSupabaseUserData]);

  const dismissProfileOnboarding = useCallback(() => {
    setNeedsProfileOnboarding(false);
  }, []);

  const openAuthModal = useCallback((mode: AuthMode = 'signin', reason?: string) => {
    setAuthMode(mode);
    setAuthPromptReason(reason || null);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthPromptReason(null);
  }, []);

  const openProfileModal = useCallback(
    (reason?: string) => {
      if (!user) {
        openAuthModal(
          'signin',
          reason || 'Sign in or create an account before setting up your profile.'
        );
        return;
      }
      setProfilePromptReason(reason || null);
      setProfileModalOpen(true);
    },
    [user, openAuthModal]
  );

  const closeProfileModal = useCallback(() => {
    setProfileModalOpen(false);
    setProfilePromptReason(null);
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error?: string }> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        return { error: 'Please enter both your email and password.' };
      }

      const resolved = supabaseClient
        ? { client: supabaseClient, configIssue: supabaseConfigIssue || undefined }
        : await resolveSupabaseClient();
      const client = resolved.client;
      if (resolved.configIssue) setSupabaseConfigIssue(resolved.configIssue);

      if (client) {
        setSupabaseClient(client);
        const { data, error } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          return { error: error.message };
        }
        if (data.user) {
          await loadSupabaseUserData(client, data.user.id);
        }
        closeAuthModal();
        return {};
      }

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        const parsed = await parseJsonSafe<{
          token?: string;
          profile?: UserProfile;
          error?: string;
        }>(res);

        if (parsed.okJson && parsed.data) {
          if (!res.ok || !parsed.data.token || !parsed.data.profile) {
            return { error: parsed.data.error || 'Invalid email or password.' };
          }
          setUsingBrowserFallback(false);
          setLocalToken(parsed.data.token);
          setUser(parsed.data.profile);
          setNeedsProfileOnboarding(!parsed.data.profile.profileCompleted);
          closeAuthModal();
          await loadLocalUserData(parsed.data.token);
          return {};
        }
      } catch {
        // Static preview fallback below
      }

      try {
        const fallback = await browserSignIn(cleanEmail, password);
        if (fallback.error || !fallback.profile) {
          return { error: fallback.error || 'Invalid email or password.' };
        }
        setUsingBrowserFallback(true);
        setUser(fallback.profile);
        setNeedsProfileOnboarding(!fallback.profile.profileCompleted);
        const data = await browserLoadUserData(fallback.profile.id);
        setSavedBooks(data.savedBooks);
        setProgressMap(data.progressMap);
        closeAuthModal();
        return {};
      } catch {
        return { error: 'Unable to sign in right now. Please try again.' };
      }
    },
    [supabaseClient, supabaseConfigIssue, closeAuthModal, loadLocalUserData, loadSupabaseUserData]
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string
    ): Promise<{ error?: string; notice?: string }> => {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = displayName?.trim() || '';
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { error: 'Please enter a valid email address.' };
      }
      if (password.length < 6) {
        return { error: 'Password must be at least 6 characters.' };
      }

      const resolved = supabaseClient
        ? { client: supabaseClient, configIssue: supabaseConfigIssue || undefined }
        : await resolveSupabaseClient();
      const client = resolved.client;
      if (resolved.configIssue) setSupabaseConfigIssue(resolved.configIssue);

      if (client) {
        setSupabaseClient(client);
        const resolvedName = cleanName || cleanEmail.split('@')[0] || 'Reader';
        const { data, error } = await client.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              display_name: resolvedName,
            },
          },
        });
        if (error) {
          return { error: error.message };
        }
        if (!data.session) {
          return {
            notice:
              'Account created! Please check your email to confirm your address, then sign in.',
          };
        }

        // Ensure profile row exists in Supabase even if trigger isn't installed yet
        if (data.user) {
          await client.from('profiles').upsert({
            id: data.user.id,
            email: cleanEmail,
            display_name: resolvedName,
          });
        }
        setNeedsProfileOnboarding(true);
        closeAuthModal();
        return {};
      }

      try {
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password,
            displayName: cleanName,
          }),
        });
        const parsed = await parseJsonSafe<{
          token?: string;
          profile?: UserProfile;
          error?: string;
        }>(res);

        if (parsed.okJson && parsed.data) {
          if (!res.ok || !parsed.data.token || !parsed.data.profile) {
            return { error: parsed.data.error || 'Unable to create account.' };
          }
          setUsingBrowserFallback(false);
          setLocalToken(parsed.data.token);
          setUser(parsed.data.profile);
          setSavedBooks([]);
          setProgressMap({});
          setNeedsProfileOnboarding(true);
          closeAuthModal();
          return {};
        }
      } catch {
        // Static preview fallback below
      }

      try {
        const fallback = await browserSignUp(cleanEmail, password, cleanName);
        if (fallback.error || !fallback.profile) {
          return { error: fallback.error || 'Unable to create account.' };
        }
        setUsingBrowserFallback(true);
        setUser(fallback.profile);
        setSavedBooks([]);
        setProgressMap({});
        setNeedsProfileOnboarding(true);
        closeAuthModal();
        return {};
      } catch {
        return { error: 'Unable to create account right now. Please try again.' };
      }
    },
    [supabaseClient, supabaseConfigIssue, closeAuthModal]
  );

  const saveProfile = useCallback(
    async (input: SaveProfileInput): Promise<{ error?: string }> => {
      if (!user) {
        return { error: 'Please sign in or create an account before editing your profile.' };
      }

      if (supabaseClient && user.authProvider === 'supabase') {
        const fullPayload = {
          id: user.id,
          email: input.email || user.email,
          email_visible: input.emailVisible,
          display_name: input.displayName,
          bio: input.bio,
          avatar_url: input.avatarUrl,
          has_mature_password: input.clearMaturePassword
            ? false
            : Boolean(input.maturePassword || user.hasMaturePassword),
          profile_completed: true,
        };
        let { error } = await supabaseClient.from('profiles').upsert(fullPayload);
        // If user ran an earlier SQL migration before bio/email_visible columns were added, fallback safely
        if (error && /column .* does not exist|schema cache/i.test(error.message)) {
          const baseRes = await supabaseClient.from('profiles').upsert({
            id: user.id,
            email: input.email || user.email,
            display_name: input.displayName,
            avatar_url: input.avatarUrl,
          });
          error = baseRes.error;
        }
        if (error) return { error: error.message };

        setUser((prev) =>
          prev
            ? {
                ...prev,
                displayName: input.displayName,
                bio: input.bio,
                email: input.email || prev.email,
                emailVisible: input.emailVisible,
                avatarUrl: input.avatarUrl,
                hasMaturePassword: input.clearMaturePassword
                  ? false
                  : Boolean(input.maturePassword || prev.hasMaturePassword),
                profileCompleted: true,
              }
            : null
        );
        setNeedsProfileOnboarding(false);
        closeProfileModal();
        return {};
      }

      if (usingBrowserFallback || !localToken) {
        const res = await browserSaveProfile(user.id, input);
        if (res.error || !res.profile) {
          return { error: res.error || 'Unable to save profile.' };
        }
        setUser(res.profile);
        setNeedsProfileOnboarding(false);
        await refreshPublicProfiles();
        closeProfileModal();
        return {};
      }

      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localToken}`,
        },
        body: JSON.stringify(input),
      });
      const parsed = await parseJsonSafe<{
        profile?: UserProfile;
        error?: string;
      }>(res);
      if (!res.ok || !parsed.okJson || !parsed.data?.profile) {
        return { error: parsed.data?.error || 'Unable to save profile.' };
      }

      setUser(parsed.data.profile);
      setNeedsProfileOnboarding(false);
      await refreshPublicProfiles();
      closeProfileModal();
      return {};
    },
    [
      supabaseClient,
      localToken,
      usingBrowserFallback,
      user,
      closeProfileModal,
      refreshPublicProfiles,
    ]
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
      if (usingBrowserFallback) {
        const res = await browserUnlockMature(user?.id, password);
        if (res.error || !res.unlocked) {
          return { error: res.error || 'Incorrect password.' };
        }
        setMatureUnlocked(true);
        if (res.hasMaturePassword) {
          setUser((prev) => (prev ? { ...prev, hasMaturePassword: true } : prev));
        }
        const callback = pendingMatureGate?.onUnlocked;
        setPendingMatureGate(null);
        callback?.();
        return {};
      }

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (localToken) {
          headers.Authorization = `Bearer ${localToken}`;
        }

        const res = await fetch('/api/profile/mature-unlock', {
          method: 'POST',
          headers,
          body: JSON.stringify({ password }),
        });
        const parsed = await parseJsonSafe<{
          unlocked?: boolean;
          hasMaturePassword?: boolean;
          error?: string;
        }>(res);

        if (parsed.okJson && parsed.data) {
          if (!res.ok || !parsed.data.unlocked) {
            return { error: parsed.data.error || 'Incorrect password.' };
          }
          setMatureUnlocked(true);
          if (parsed.data.hasMaturePassword) {
            setUser((prev) => (prev ? { ...prev, hasMaturePassword: true } : prev));
          }
          const callback = pendingMatureGate?.onUnlocked;
          setPendingMatureGate(null);
          callback?.();
          return {};
        }
      } catch {
        // Fallback below
      }

      const fallbackRes = await browserUnlockMature(user?.id, password);
      if (fallbackRes.error || !fallbackRes.unlocked) {
        return { error: fallbackRes.error || 'Incorrect password.' };
      }
      setMatureUnlocked(true);
      const callback = pendingMatureGate?.onUnlocked;
      setPendingMatureGate(null);
      callback?.();
      return {};
    },
    [localToken, usingBrowserFallback, user?.id, pendingMatureGate]
  );

  const lockMatureContent = useCallback(() => {
    setMatureUnlocked(false);
  }, []);

  const signOut = useCallback(async () => {
    if (supabaseClient) {
      await supabaseClient.auth.signOut();
    }
    setLocalToken(null);
    setUsingBrowserFallback(false);
    setUser(null);
    setSavedBooks([]);
    setMatureUnlocked(false);
    setNeedsProfileOnboarding(false);
    try {
      const guestData = await browserLoadUserData(GUEST_PROGRESS_USER_ID);
      setProgressMap(guestData.progressMap);
    } catch {
      setProgressMap({});
    }
  }, [supabaseClient]);

  const isBookSaved = useCallback(
    (bookId: string) => savedBooks.some((b) => b.bookId === bookId),
    [savedBooks]
  );

  const toggleSaveBook = useCallback(
    async (book: Audiobook) => {
      if (!user) {
        openAuthModal(
          'signin',
          `Sign in or create an account to save "${book.title}" to your library.`
        );
        return;
      }

      const alreadySaved = savedBooks.some((b) => b.bookId === book.id);

      if (alreadySaved) {
        setSavedBooks((prev) => prev.filter((b) => b.bookId !== book.id));
        if (supabaseClient && user.authProvider === 'supabase') {
          await supabaseClient
            .from('saved_books')
            .delete()
            .eq('user_id', user.id)
            .eq('book_id', book.id);
        } else if (usingBrowserFallback || !localToken) {
          await browserDeleteBook(user.id, book.id);
        } else {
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

        if (supabaseClient && user.authProvider === 'supabase') {
          await supabaseClient.from('saved_books').upsert(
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
        } else if (usingBrowserFallback || !localToken) {
          await browserSaveBook(user.id, newItem);
        } else {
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
    [user, savedBooks, supabaseClient, localToken, usingBrowserFallback, openAuthModal]
  );

  const upsertProgress = useCallback(
    async (entry: Omit<ListeningProgress, 'lastListenedAt'>) => {
      const nowIso = new Date().toISOString();
      const fullEntry: ListeningProgress = {
        ...entry,
        lastListenedAt: nowIso,
      };

      setProgressMap((prev) => ({
        ...prev,
        [entry.bookId]: fullEntry,
      }));

      if (!user) {
        await browserUpsertProgress(GUEST_PROGRESS_USER_ID, fullEntry);
        return;
      }

      if (supabaseClient && user.authProvider === 'supabase') {
        await supabaseClient.from('listening_progress').upsert(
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
      } else if (usingBrowserFallback || !localToken) {
        await browserUpsertProgress(user.id, fullEntry);
      } else {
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
    [user, supabaseClient, localToken, usingBrowserFallback]
  );

  const continueListening = useMemo(() => {
    return Object.values(progressMap)
      .filter((p) => !p.completed)
      .sort((a, b) => b.lastListenedAt.localeCompare(a.lastListenedAt))
      .slice(0, 15);
  }, [progressMap]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthLoading,
        isSupabaseMode: Boolean(supabaseClient),
        supabaseClient,
        supabaseConfigIssue,
        needsProfileOnboarding,
        dismissProfileOnboarding,
        publicProfiles,
        refreshPublicProfiles,
        savedBooks,
        progressMap,
        continueListening,
        isBookSaved,
        toggleSaveBook,
        upsertProgress,
        signIn,
        signUp,
        saveProfile,
        matureUnlocked,
        pendingMatureGate,
        requestMatureAccess,
        closeMatureGate,
        unlockMatureContent,
        lockMatureContent,
        signOut,
        authModalOpen,
        authMode,
        authPromptReason,
        openAuthModal,
        closeAuthModal,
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
