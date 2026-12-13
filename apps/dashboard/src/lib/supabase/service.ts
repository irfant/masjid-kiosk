import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { required, supabaseUrl } from '@/lib/env';

let client: SupabaseClient | undefined;

/** Service-role client: bypasses RLS. Only for server code that has already checked the caller's rights. */
export function serviceClient(): SupabaseClient {
  client ??= createClient(supabaseUrl(), required('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}
