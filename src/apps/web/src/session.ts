import { getAuth } from './api';

/** Id of the signed-in user (display only; the server re-checks every request). */
export function currentUserId(): string | null {
  return getAuth()?.user.id ?? null;
}
