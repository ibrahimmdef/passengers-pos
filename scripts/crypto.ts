// ─────────────────────────────────────────────────────────────
// BACKUP ŞİFRƏLƏMƏSİ
// AES-256-GCM, açar .env-dəki BACKUP_PASSWORD-dan yaranır.
// Parol olmadan fayl açılmır. Parolu itirsəniz backup da itir!
//
// Fayl quruluşu: "PSGB1" | salt (16) | iv (12) | şifrəli data | yoxlama kodu (16)
// ─────────────────────────────────────────────────────────────
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const MAGIC = Buffer.from('PSGB1');

function keyFrom(password: string, salt: Buffer): Buffer {
  return scryptSync(password, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

export function encryptFile(inputPath: string, outputPath: string, password: string): void {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(password, salt), iv);
  const encrypted = Buffer.concat([cipher.update(readFileSync(inputPath)), cipher.final()]);
  writeFileSync(outputPath, Buffer.concat([MAGIC, salt, iv, encrypted, cipher.getAuthTag()]));
}

export function decryptBuffer(data: Buffer, password: string): Buffer {
  if (!data.subarray(0, 5).equals(MAGIC)) throw new Error('This is not a Passengers encrypted backup.');
  const salt = data.subarray(5, 21);
  const iv = data.subarray(21, 33);
  const tag = data.subarray(data.length - 16);
  const encrypted = data.subarray(33, data.length - 16);

  const decipher = createDecipheriv('aes-256-gcm', keyFrom(password, salt), iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(encrypted), decipher.final()]);
  } catch {
    throw new Error('Wrong password or damaged file.');
  }
}
