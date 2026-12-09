import { scrypt, randomBytes, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { getSettings, updateSettings, type Settings } from './settings.js';
import { closeStaleSessions } from './realtime.js';
import { config } from '../config.js';

const scryptAsync = promisify(scrypt);
const KEYLEN = 64;

/** Mật khẩu mặc định khi cài đặt — dùng được ngay, không cần bước setup. */
export const DEFAULT_PASSWORD = '123456';
export const MIN_PASSWORD_LEN = 6;

/** So sánh chuỗi an toàn về timing (cho override pass dạng plaintext). */
function safeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** scrypt$<saltHex>$<hashHex> */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scryptAsync(password, salt, KEYLEN)) as Buffer;
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const derived = (await scryptAsync(password, salt, KEYLEN)) as Buffer;
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/**
 * Luôn true: hệ thống luôn có mật khẩu đăng nhập hiệu dụng (tối thiểu là mặc
 * định 123456). Giữ lại cho `/auth/status` và endpoint setup legacy.
 */
export async function isPasswordSet(): Promise<boolean> {
  return true;
}

/** Đã đổi pass khỏi mặc định chưa? */
export async function hasCustomPassword(): Promise<boolean> {
  const s = await getSettings();
  return Boolean(s.auth.userPasswordHash);
}

/**
 * Lưu mật khẩu người dùng mới (ghi đè pass mặc định/pass cũ). Mọi phiên cấp trước
 * đó hết hiệu lực (xem passwordVersion) và WebSocket đang mở của chúng bị đóng.
 */
export async function setUserPassword(password: string): Promise<Settings> {
  if (password.length < MIN_PASSWORD_LEN) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LEN} characters`);
  }
  const hash = await hashPassword(password);
  const out = await updateSettings((d) => {
    d.auth.userPasswordHash = hash;
  });
  await closeStaleSessions();
  return out;
}

/**
 * Kiểm tra mật khẩu đăng nhập. Chấp nhận:
 *  1) Mật khẩu người dùng (userPasswordHash), hoặc mặc định 123456 nếu chưa đổi.
 *  2) Mật khẩu override để khôi phục: auth.passwordHash (hash, sửa tay) hoặc
 *     env WEBOBSIDIAN_PASSWORD (plaintext) — luôn được chấp nhận.
 */
export async function checkPassword(password: string): Promise<boolean> {
  const s = await getSettings();

  // (1) Mật khẩu đăng nhập hiệu dụng.
  if (s.auth.userPasswordHash) {
    if (await verifyPassword(password, s.auth.userPasswordHash)) return true;
  } else if (safeEqualStr(password, DEFAULT_PASSWORD)) {
    return true;
  }

  // (2) Mật khẩu override (recovery) — luôn kiểm tra, kể cả khi đã đổi pass.
  if (s.auth.passwordHash && (await verifyPassword(password, s.auth.passwordHash))) return true;
  if (config.initialPassword && safeEqualStr(password, config.initialPassword)) return true;

  return false;
}

/** Đổi mật khẩu: xác minh pass hiện tại rồi lưu pass mới. */
export async function changePassword(current: string, next: string): Promise<Settings> {
  if (!(await checkPassword(current))) throw new Error('Current password is incorrect');
  return setUserPassword(next);
}

const TOKEN_TTL = '30d';

/**
 * Which password a session was issued under: a MAC of the stored user password hash
 * (empty while on the default 123456). Carried in the token as `pwv` and compared on
 * every request, so changing the password, or clearing it by hand in settings.json,
 * ends every session issued before. Keyed by jwtSecret so the token reveals nothing
 * about the hash.
 */
function passwordVersion(s: Settings): string {
  return createHmac('sha256', s.auth.jwtSecret).update(`pwv:${s.auth.userPasswordHash}`).digest('base64url');
}

export async function issueToken(snap?: Settings): Promise<string> {
  const s = snap ?? (await getSettings());
  return jwt.sign({ sub: 'owner', pwv: passwordVersion(s) }, s.auth.jwtSecret, {
    expiresIn: TOKEN_TTL,
    algorithm: 'HS256',
  });
}

/**
 * Xác minh token phiên CHỦ SỞ HỮU. Ngoài chữ ký hợp lệ, token bắt buộc phải có
 * `sub === 'owner'` và dùng đúng thuật toán HS256. Điều này ngăn các token khác
 * cũng ký bằng cùng `jwtSecret` (ví dụ unlock-cookie của share công khai, mang
 * `sub: 'share'`) bị tái sử dụng như một phiên owner đầy đủ. Token còn phải mang
 * `pwv` của mật khẩu hiện tại: phiên cấp trước lần đổi pass gần nhất bị từ chối.
 */
export async function verifyToken(token: string): Promise<boolean> {
  try {
    const s = await getSettings();
    const payload = jwt.verify(token, s.auth.jwtSecret, { algorithms: ['HS256'] });
    return (
      typeof payload === 'object' &&
      payload !== null &&
      payload.sub === 'owner' &&
      payload.pwv === passwordVersion(s)
    );
  } catch {
    return false;
  }
}

/** ---- API keys ----------------------------------------------------------- */

export function hashApiKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** Returns { raw, record-fields }. `raw` is shown to the user exactly once. */
export function generateApiKey(): { raw: string; hash: string; prefix: string } {
  const raw = `wok_${randomBytes(24).toString('base64url')}`;
  return { raw, hash: hashApiKey(raw), prefix: raw.slice(0, 12) };
}
