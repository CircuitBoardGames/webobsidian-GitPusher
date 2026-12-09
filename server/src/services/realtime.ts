/** Shared broadcaster so any route/service can push messages to all WS clients. */
type Broadcaster = (msg: unknown) => void;

let _broadcast: Broadcaster = () => {};

export function setBroadcaster(fn: Broadcaster): void {
  _broadcast = fn;
}

export function broadcast(msg: unknown): void {
  _broadcast(msg);
}

/**
 * Closes live connections whose session no longer verifies. The WS server
 * registers it; a password change calls it so a session issued before the change
 * loses its open socket too, not only its next request.
 */
type Reaper = () => Promise<void>;

let _reap: Reaper = async () => {};

export function setStaleSessionReaper(fn: Reaper): void {
  _reap = fn;
}

export function closeStaleSessions(): Promise<void> {
  return _reap();
}
