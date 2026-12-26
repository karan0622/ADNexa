// The studio works on Indian time: "today", due dates and overdue checks depend on it.
process.env.TZ = process.env.ADNEXA_TZ || 'Asia/Kolkata';

/** Set by the Supabase integration on Vercel (POSTGRES_URL), or by hand (DATABASE_URL). */
export const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

/** What still has to be set up before the live app can run safely. */
export function setupProblems() {
  if (process.env.NODE_ENV !== 'production') return [];
  const problems = [];
  if (!DATABASE_URL) problems.push('Connect Supabase: DATABASE_URL is missing.');
  if ((process.env.ADNEXA_ADMIN_PASSWORD || '').length < 12) {
    problems.push('Set ADNEXA_ADMIN_PASSWORD to a private password of 12 characters or more.');
  }
  return problems;
}
