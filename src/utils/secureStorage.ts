const OBFUSCATION_PREFIX = 'NW_ENC_V1:';
const OBFUSCATION_SALT = 'NusantaraWealth#2026!VaultKey';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const getDerivedMaskBytes = (): Uint8Array => {
  const originPart =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'nusantara-wealth-app';
  return textEncoder.encode(`${OBFUSCATION_SALT}::${originPart}`);
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

const base64ToBytes = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

/**
 * Applies lightweight client-side obfuscation (XOR + Base64) for non-sensitive UI metadata
 * stored in localStorage.
 *
 * SECURITY NOTICE: This is NOT cryptographic encryption and MUST NEVER be used to store
 * credentials, session tokens, or authoritative financial records. Real cryptographic
 * confidentiality lives in PostgreSQL TLS/field encryption and Web Crypto AES-256-GCM
 * (`src/utils/cryptoBackup.ts`).
 */
export const encryptStorageValue = (plainText: string): string => {
  if (!plainText) return plainText;
  try {
    const inputBytes = textEncoder.encode(plainText);
    const keyBytes = getDerivedMaskBytes();
    const outBytes = new Uint8Array(inputBytes.length);

    for (let i = 0; i < inputBytes.length; i++) {
      const keyByte = keyBytes[i % keyBytes.length];
      const mix = (i * 31 + keyByte) & 0xff;
      outBytes[i] = inputBytes[i] ^ keyByte ^ mix;
    }

    return `${OBFUSCATION_PREFIX}${bytesToBase64(outBytes)}`;
  } catch {
    return plainText;
  }
};

/**
 * Decodes values written by `encryptStorageValue`, preserving transparent fallback
 * for plain unprefixed localStorage entries.
 */
export const decryptStorageValue = (storedValue: string): string => {
  if (!storedValue || !storedValue.startsWith(OBFUSCATION_PREFIX)) {
    return storedValue;
  }

  try {
    const payload = storedValue.slice(OBFUSCATION_PREFIX.length);
    const cipherBytes = base64ToBytes(payload);
    const keyBytes = getDerivedMaskBytes();
    const outBytes = new Uint8Array(cipherBytes.length);

    for (let i = 0; i < cipherBytes.length; i++) {
      const keyByte = keyBytes[i % keyBytes.length];
      const mix = (i * 31 + keyByte) & 0xff;
      outBytes[i] = cipherBytes[i] ^ keyByte ^ mix;
    }

    return textDecoder.decode(outBytes);
  } catch {
    return storedValue;
  }
};

/**
 * Lightweight browser localStorage wrapper reserved strictly for non-sensitive UI state
 * (active profile display metadata, onboarding flags, and client diagnostics).
 * Never store passwords, bearer tokens, or sensitive financial secrets here.
 */
export const secureStorage = {
  getItem(key: string): string | null {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      const raw = window.localStorage.getItem(key);
      if (raw === null) return null;
      return decryptStorageValue(raw);
    } catch {
      return null;
    }
  },

  setItem(key: string, value: string): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const encoded = encryptStorageValue(value);
      window.localStorage.setItem(key, encoded);
    } catch {
      // Ignore storage quota errors safely
    }
  },

  removeItem(key: string): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors safely
    }
  },

  getJSON<T>(key: string, fallback: T): T {
    try {
      const decoded = this.getItem(key);
      if (!decoded) return fallback;
      return JSON.parse(decoded) as T;
    } catch {
      return fallback;
    }
  },

  setJSON(key: string, value: unknown): void {
    this.setItem(key, JSON.stringify(value));
  },
};
