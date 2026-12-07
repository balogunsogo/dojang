/** Build identifier (commit), set in vite.config.ts. */
declare const __BUILD_ID__: string;

interface ImportMetaEnv {
  readonly VITE_NET_URL?: string;
  readonly VITE_ONLINE?: string;
  readonly VITE_INVITE_URL?: string;
  /** Phase 14: Supabase project (public anon key; RLS protects the data). */
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
