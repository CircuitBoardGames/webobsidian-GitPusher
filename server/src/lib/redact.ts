/**
 * Strip credentials from text that is about to leave the process: an error
 * returned to a client, or a log line. Git error messages echo the full command,
 * including an authenticated remote `https://<token>@github.com/...`, so any git
 * error would otherwise leak the token. Apply this to every git error before it
 * leaves the process.
 *
 * Masked (webobsidian-GitPusher#24):
 * - URL userinfo: in each whitespace-free run, everything between the first
 *   `scheme://` and the LAST `@`. A password may hold `/` or `@`
 *   (`https://u:ab/cd@host`, a base64 token), and the old `[^/@\s]+@` matched
 *   nothing then, returning the whole credential. Masking to the last `@` can
 *   over-mask a run holding two URLs or an `@` in a path; that errs the safe way.
 *   It is a linear scan, not a regex: `scheme://\S*@` backtracks quadratically
 *   on a long run with no `@` (`'http://'.repeat(n)`), and this runs in the
 *   error middleware, where one slow error stalls every request.
 * - Header forms: `Authorization` followed by `:` or `=`, quoted or not
 *   (`{"Authorization":"Basic x"}`), with or without a scheme word
 *   (Basic, Bearer, token, Negotiate, NTLM), and the credential itself may be
 *   quoted (`Bearer "x"`).
 * - Bare forms: `Bearer <cred>`, and `Basic`/`token` followed by 8 or more
 *   credential characters (so `token expired` is left alone).
 */
const SCHEME_CHAR = /[a-z0-9+.-]/i;

function maskUserinfo(run: string): string {
  const at = run.lastIndexOf('@');
  if (at < 0) return run;
  for (let i = run.indexOf('://'); i >= 0 && i < at; i = run.indexOf('://', i + 1)) {
    if (i > 0 && SCHEME_CHAR.test(run[i - 1])) {
      return at > i + 3 ? `${run.slice(0, i + 3)}***${run.slice(at)}` : run;
    }
  }
  return run;
}

export function redactUrlCreds(input: unknown): string {
  const s = typeof input === 'string' ? input : String(input ?? '');
  return s
    .replace(/\S+/g, maskUserinfo)
    .replace(/(authorization["']?\s*[:=]\s*["']?(?:(?:basic|bearer|token|negotiate|ntlm)\s+["']?)?)[^\s"']+/gi, '$1***')
    .replace(/(\bbearer\s+["']?)[^\s"']+/gi, '$1***')
    .replace(/(\b(?:basic|token)\s+)[A-Za-z0-9+/=._~-]{8,}/gi, '$1***');
}
