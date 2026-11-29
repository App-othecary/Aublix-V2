import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const buildTimeUrl =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const buildTimeAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export function isValidSupabaseConfig(url: string, anonKey: string): boolean {
  if (
    !url ||
    url === 'undefined' ||
    url === 'null' ||
    url.includes('your-project-ref')
  ) {
    return false;
  }
  if (
    !anonKey ||
    anonKey === 'undefined' ||
    anonKey === 'null' ||
    anonKey.startsWith('sb_secret_')
  ) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildSupabaseClient(url: string, anonKey: string): SupabaseClient | null {
  if (!isValidSupabaseConfig(url, anonKey)) {
    return null;
  }
  try {
    return createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  } catch {
    return null;
  }
}

let activeClient: SupabaseClient | null = buildSupabaseClient(
  buildTimeUrl,
  buildTimeAnonKey
);

export const isSupabaseConfigured = Boolean(activeClient);
export const supabase: SupabaseClient | null = activeClient;

export async function resolveSupabaseClient(): Promise<{
  client: SupabaseClient | null;
  configIssue?: string;
}> {
  if (activeClient) return { client: activeClient };
  try {
    const res = await fetch('/api/config');
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return { client: null };
    }
    const json = (await res.json()) as {
      supabaseUrl?: string;
      supabaseAnonKey?: string;
      configIssue?: string;
    };
    const url = (json.supabaseUrl || '').trim();
    const anonKey = (json.supabaseAnonKey || '').trim();
    const runtimeClient = buildSupabaseClient(url, anonKey);
    if (runtimeClient) {
      activeClient = runtimeClient;
    }
    return { client: runtimeClient, configIssue: json.configIssue };
  } catch {
    return { client: null };
  }
}
