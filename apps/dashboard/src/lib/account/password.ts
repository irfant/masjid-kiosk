// Password rules shared by the form and the server action (pure).
export const PASSWORD_MIN = 8;
/** bcrypt, which Supabase Auth uses, reads at most 72 bytes. */
export const PASSWORD_MAX = 72;

export type PasswordProblem = 'short' | 'long' | 'mismatch';

export function checkPassword(password: string, confirm: string): PasswordProblem | null {
  if (password.length < PASSWORD_MIN) return 'short';
  if (new TextEncoder().encode(password).length > PASSWORD_MAX) return 'long';
  if (password !== confirm) return 'mismatch';
  return null;
}
