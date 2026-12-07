// Thunder Charge live-beta settings.
//
// Leave SUPABASE_URL empty and every page stays in demo mode (the hardcoded pitch
// data, exactly as before). Both values come from Supabase > Project Settings >
// API Keys. They switch the site to live data. The anon key is meant to be public: row
// level security in supabase/migrations decides what each visitor can read or write.
//
// Any page can still be forced into demo mode with ?demo=1 (for pitch meetings).
export const SUPABASE_URL = 'https://olvoinmdaklhjxzwivqz.supabase.co';
// Supabase "publishable" key (the newer name for the anon key).
export const SUPABASE_ANON_KEY = 'sb_publishable_5RwMO5BAnmBN71wKpoIP8Q_vQS4yvK6';
