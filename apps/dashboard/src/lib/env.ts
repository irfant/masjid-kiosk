// Browser-safe settings. Server secrets are read in server-only modules (supabase/service.ts, cloud.ts).
export function supabaseUrl(): string {
  return required('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/+$/, '');
}

export function supabaseAnonKey(): string {
  return required('NEXT_PUBLIC_SUPABASE_ANON_KEY', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

/** Throws naming the variable only, never a value. */
export function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing environment variable ${name} (see apps/dashboard/.env.example)`);
  return value;
}
