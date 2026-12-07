// Thunder Charge live-beta settings.
//
// Leave SUPABASE_URL empty and every page stays in demo mode (the hardcoded pitch
// data, exactly as before). Fill both values in from Supabase > Project Settings >
// API to switch the site to live data. The anon key is meant to be public: row
// level security in supabase/migrations decides what each visitor can read or write.
//
// Any page can still be forced into demo mode with ?demo=1 (for pitch meetings).
export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';
