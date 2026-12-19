import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Envelope encryption for secrets at rest (LLM API keys, job env vars).
 * Each value gets its own random data key, which is wrapped by the master key (KEK).
 * Swap `wrap`/`unwrap` for your KMS in production; the stored format stays the same.
 */
export class SecretBox {
  private kek: Buffer;
  constructor(kekHex: string) {
    this.kek = Buffer.from(kekHex, "hex");
    if (this.kek.length !== 32) throw new Error("KEY_ENCRYPTION_KEY must be 32 bytes hex");
  }

  private static gcmEncrypt(key: Buffer, plain: Buffer): string {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
  }

  private static gcmDecrypt(key: Buffer, packed: string): Buffer {
    const buf = Buffer.from(packed, "base64url");
    const d = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
  }

  encrypt(plain: string): string {
    const dek = randomBytes(32);
    const wrapped = SecretBox.gcmEncrypt(this.kek, dek);
    const body = SecretBox.gcmEncrypt(dek, Buffer.from(plain, "utf8"));
    dek.fill(0);
    return `v1.${wrapped}.${body}`;
  }

  decrypt(token: string): string {
    const [v, wrapped, body] = token.split(".");
    if (v !== "v1" || !wrapped || !body) throw new Error("bad ciphertext");
    const dek = SecretBox.gcmDecrypt(this.kek, wrapped);
    try {
      return SecretBox.gcmDecrypt(dek, body).toString("utf8");
    } finally {
      dek.fill(0);
    }
  }
}

export function hmacHex(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Compact signed session token: base64url(json).hmac */
export function signSession(secret: string, payload: { w: string; exp: number }): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmacHex(secret, body)}`;
}

export function verifySession(secret: string, token: string): { w: string; exp: number } | null {
  const [body, sig] = token.split(".");
  if (!body || !sig || !safeEqual(sig, hmacHex(secret, body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { w: string; exp: number };
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}
