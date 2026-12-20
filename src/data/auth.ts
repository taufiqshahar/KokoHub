// Who is signed in, and the token the data API and the Workers accept for them.
// The repository depends only on this, so the sign-in service can change (Supabase
// Auth today, Better Auth later) without touching data code.
import type { AuthUser } from './repo';

export interface AuthProvider {
  currentUser(): Promise<AuthUser | null>;
  /** A valid (refreshed if needed) access token for the signed-in user, or null. */
  accessToken(): Promise<string | null>;
  onAuthChange(cb: (user: AuthUser | null) => void): () => void;
  signInWithEmail(email: string): Promise<void>;
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
}
