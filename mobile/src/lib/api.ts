// Calls the same Vercel API the website uses (api/*.js), signed in with the same Clerk account.
import { API_BASE } from '@/constants/theme';

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

type GetToken = () => Promise<string | null>;

export async function api<T = any>(path: string, getToken: GetToken | null, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken ? await getToken() : null;
  const res = await fetch(API_BASE + path, {
    method: init.method || (init.body ? 'POST' : 'GET'),
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch {}
  // The API never sends raw errors; a failed load must look different from "nothing found".
  if (!res.ok) throw new ApiError(data?.error || "Couldn't load. Try again in a minute.", res.status);
  return data as T;
}

/** The Clerk publishable key is public; the website reads it from /api/config the same way. */
export async function loadClerkKey(): Promise<string> {
  const fromEnv = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (fromEnv) return fromEnv;
  const d = await api<{ clerkPublishableKey: string | null }>('/api/config', null);
  if (!d?.clerkPublishableKey) throw new ApiError('Sign-in is not set up', 503);
  return d.clerkPublishableKey;
}
