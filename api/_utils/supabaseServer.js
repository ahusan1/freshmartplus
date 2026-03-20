/**
 * Server-only Supabase clients.
 *
 * Security guarantees:
 * - Never initializes in browser context.
 * - Service role client is created lazily and only when requested.
 * - Throws clear errors when required env vars are missing.
 */

import { createClient } from '@supabase/supabase-js';

const isServerRuntime = typeof window === 'undefined';

if (!isServerRuntime) {
  throw new Error('api/_utils/supabaseServer.js must only be used on the server runtime');
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error('Missing required env vars: SUPABASE_URL and SUPABASE_ANON_KEY');
}

const supabasePublicClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let supabaseAdminClient = null;

export function getSupabasePublicClient() {
  return supabasePublicClient;
}

export function getSupabaseAdminClient() {
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured');
  }

  if (!supabaseAdminClient) {
    supabaseAdminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  }

  return supabaseAdminClient;
}
