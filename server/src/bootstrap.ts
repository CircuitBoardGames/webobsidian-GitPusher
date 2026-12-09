import { loadSettings as _load, getSettings } from './services/settings.js';
import { config } from './config.js';
import { ensureInitialPassword, INITIAL_PASSWORD_FILE } from './services/auth.js';

export { getSettings };

export async function loadSettings() {
  return _load();
}

/**
 * WEBOBSIDIAN_PASSWORD is the recovery/override password, checked at login, never stored. Without it and without
 * a login password, the first start generates one (#13) and prints it here, once; it is also in
 * INITIAL_PASSWORD_FILE until the owner changes it.
 */
export async function setPasswordIfInitial(): Promise<void> {
  if (config.initialPassword) {
    console.log('[boot] WEBOBSIDIAN_PASSWORD active as recovery/override password');
  }
  const generated = await ensureInitialPassword();
  if (generated) {
    console.log('[boot] ==================================================================');
    console.log(`[boot] First start: generated login password: ${generated}`);
    console.log(`[boot] It is also in ${INITIAL_PASSWORD_FILE} (0600) until you change it.`);
    console.log('[boot] ==================================================================');
  }
}
