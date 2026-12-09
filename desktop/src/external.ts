// Which URLs the window may open in-app, and which it may hand to the OS.
// Kept free of electron imports so it can be tested under plain Node.

/** Same origin as the bundled server (not a string prefix: `http://127.0.0.1:8787@evil` is not). */
export function isAppUrl(url: string, base: string): boolean {
  try {
    return new URL(url).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

/**
 * Only web links go to shell.openExternal. Any other scheme reaches the OS's
 * protocol handler: file:// opens local files, smb:// and UNC paths leak NTLM
 * credentials, and custom schemes run whatever app registered them. A canvas
 * link node's url comes from the vault, which can come from a pulled PR.
 */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

type OpenExternal = (url: string) => void;

/**
 * The window's `setWindowOpenHandler`: app URLs open in-app, web links go to the
 * OS browser, anything else is dropped. main.ts passes this straight through, so
 * the test drives the same code the window runs.
 */
export function windowOpenHandler(base: string, openExternal: OpenExternal) {
  return ({ url }: { url: string }): { action: 'allow' } | { action: 'deny' } => {
    if (isAppUrl(url, base)) return { action: 'allow' };
    if (isSafeExternalUrl(url)) openExternal(url);
    return { action: 'deny' };
  };
}

/** The window's `will-navigate` listener: the window itself never leaves the app's origin. */
export function willNavigateHandler(base: string, openExternal: OpenExternal) {
  return (event: { preventDefault(): void }, url: string): void => {
    if (isAppUrl(url, base)) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) openExternal(url);
  };
}
