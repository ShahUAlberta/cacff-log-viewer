export interface Sha256 {
  update(bytes: Uint8Array): Sha256;
  /** Finishes and returns the fingerprint as 64 hexadecimal characters. */
  digest(): string;
}
export function createSha256(): Sha256;
export function sha256Hex(bytes: Uint8Array): string;
