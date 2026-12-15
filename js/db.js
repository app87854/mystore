import { SUPABASE_KEY, SUPABASE_URL } from './util.js';

export const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
