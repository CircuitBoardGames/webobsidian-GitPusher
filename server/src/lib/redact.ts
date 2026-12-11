/**
 * Strip credentials from text that is about to leave the process: an error
 * returned to a client, or a log line. Git error messages echo the full command,
 * including an authenticated remote `https://<token>@github.com/...`, so any git
 * error would otherwise leak the token. Apply this to every git error before it
 * leaves the process.
 *
 * Two shapes are masked (webobsidian-GitPusher#24):
 * - URL userinfo: everything between `scheme://` and the LAST `@` before the next
 *   whitespace. A password may hold `/` or `@` (`https://u:ab/cd@host`, a base64
 *   token), and the old `[^/@\s]+@` matched nothing at all then, returning the
 *   whole credential. Greedy to the last `@` over-masks a URL that has an `@` in
 *   its path; that errs the safe way.
 * - Header and CLI forms: `Authorization: Basic|Bearer|token <cred>`, and a bare
 *   `Bearer <cred>`.
 */
export function redactUrlCreds(input: unknown): string {
  const s = typeof input === 'string' ? input : String(input ?? '');
  return s
    .replace(/([a-z][a-z0-9+.-]*:\/\/)\S*@/gi, '$1***@')
    .replace(/(authorization:\s*(?:basic|bearer|token)\s+)\S+/gi, '$1***')
    .replace(/(\bbearer\s+)(?!\*\*\*)\S+/gi, '$1***');
}
