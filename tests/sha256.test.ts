import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createSha256, sha256Hex } from '../src/sha256.js';

const expected = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('SHA-256 fingerprint', () => {
  it('matches the standard test values', () => {
    expect(sha256Hex(new Uint8Array())).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('matches the built-in implementation for every length near a block edge', () => {
    for (const n of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 1000, 65537]) {
      const bytes = new Uint8Array(randomBytes(n));
      expect(sha256Hex(bytes), `length ${n}`).toBe(expected(bytes));
    }
  });

  it('gives the same answer when the bytes arrive in pieces', () => {
    const bytes = new Uint8Array(randomBytes(300_000));
    const h = createSha256();
    for (let at = 0; at < bytes.length; at += 7919) h.update(bytes.subarray(at, at + 7919));
    expect(h.digest()).toBe(expected(bytes));
  });
});
