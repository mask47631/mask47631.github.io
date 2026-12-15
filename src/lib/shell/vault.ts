import { readJson, removeKey, writeJson } from './storage';
import type { ServerSecret } from './types';

/** 加密后的数据：iv 和密文都是 base64 */
export type Envelope = { iv: string; data: string };

type VaultMeta = { salt: string; verifier: Envelope };

const META_KEY = 'webshell.vault';
const VERIFIER_TEXT = 'mask47631-webshell';
const ITERATIONS = 210000;

// 主密码派生出的密钥只放在内存里：刷新页面或关闭标签页后需要重新输入
let masterKey: CryptoKey | null = null;

/** Web Crypto 只在安全上下文（HTTPS 或 localhost）可用 */
export function vaultSupported(): boolean {
  return typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined';
}

function readMeta(): VaultMeta | null {
  const meta = readJson<VaultMeta>(META_KEY);
  if (!meta || typeof meta.salt !== 'string' || !meta.verifier) return null;
  if (typeof meta.verifier.iv !== 'string' || typeof meta.verifier.data !== 'string') return null;
  return meta;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveKey'
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encrypt(key: CryptoKey, text: string): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}

async function decrypt(key: CryptoKey, envelope: Envelope): Promise<string> {
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(envelope.iv) }, key, fromBase64(envelope.data));
  return new TextDecoder().decode(data);
}

export function vaultExists(): boolean {
  return readMeta() !== null;
}

export function vaultUnlocked(): boolean {
  return masterKey !== null;
}

export function lockVault(): void {
  masterKey = null;
}

/** 第一次设置主密码 */
export async function createVault(password: string): Promise<void> {
  if (!vaultSupported()) throw new Error('当前页面不是安全上下文，无法加密保存凭据');
  if (vaultExists()) throw new Error('主密码已经设置');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt);
  const verifier = await encrypt(key, VERIFIER_TEXT);
  writeJson(META_KEY, { salt: toBase64(salt), verifier } satisfies VaultMeta);
  masterKey = key;
}

/** 用主密码解锁；密码不对返回 false */
export async function unlockVault(password: string): Promise<boolean> {
  const meta = readMeta();
  if (!meta || !vaultSupported()) return false;
  try {
    const key = await deriveKey(password, fromBase64(meta.salt));
    if ((await decrypt(key, meta.verifier)) !== VERIFIER_TEXT) return false;
    masterKey = key;
    return true;
  } catch {
    return false;
  }
}

/** 删除主密码；已保存的凭据会随之作废，调用方需要同时清空它们 */
export function destroyVault(): void {
  masterKey = null;
  removeKey(META_KEY);
}

export async function sealSecret(secret: ServerSecret): Promise<Envelope> {
  if (!masterKey) throw new Error('主密码未解锁');
  return encrypt(masterKey, JSON.stringify(secret));
}

export async function openSecret(envelope: Envelope): Promise<ServerSecret> {
  if (!masterKey) throw new Error('主密码未解锁');
  return JSON.parse(await decrypt(masterKey, envelope)) as ServerSecret;
}

/** 换主密码：用当前密钥解开全部凭据，再用新密码重新加密，返回新的凭据表 */
export async function changeVaultPassword(
  secrets: Record<string, Envelope>,
  newPassword: string
): Promise<Record<string, Envelope>> {
  if (!masterKey) throw new Error('主密码未解锁');
  const opened: Array<[string, ServerSecret]> = [];
  for (const [id, envelope] of Object.entries(secrets)) opened.push([id, await openSecret(envelope)]);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(newPassword, salt);
  const verifier = await encrypt(key, VERIFIER_TEXT);
  const next: Record<string, Envelope> = {};
  for (const [id, secret] of opened) next[id] = await encrypt(key, JSON.stringify(secret));

  writeJson(META_KEY, { salt: toBase64(salt), verifier } satisfies VaultMeta);
  masterKey = key;
  return next;
}
