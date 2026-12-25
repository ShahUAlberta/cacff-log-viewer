// SHA-256 in plain JavaScript. It makes a "fingerprint" of a file.
// It is used by the "Is this the real file?" checker and by the report helper.
// It reads the file piece by piece, so a large file never has to be in memory at once.
// Plain JavaScript (not TypeScript) on purpose: the checker page uses this same file with no build step.

function primes(count) {
  const out = [];
  for (let n = 2; out.length < count; n++) if (out.every((p) => n % p)) out.push(n);
  return out;
}
const frac32 = (x) => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
const P = primes(64);
// The constants of SHA-256 come from the square roots and cube roots of the first primes.
const K = new Uint32Array(P.map((p) => frac32(Math.cbrt(p))));
const H0 = P.slice(0, 8).map((p) => frac32(Math.sqrt(p)));
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

export function createSha256() {
  const h = new Uint32Array(H0);
  const w = new Uint32Array(64);
  const block = new Uint8Array(64);
  const view = new DataView(block.buffer);
  let used = 0;
  let total = 0;

  function compress() {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }

  return {
    update(bytes) {
      total += bytes.length;
      let at = 0;
      while (at < bytes.length) {
        const take = Math.min(64 - used, bytes.length - at);
        block.set(bytes.subarray(at, at + take), used);
        used += take;
        at += take;
        if (used === 64) {
          compress();
          used = 0;
        }
      }
      return this;
    },
    /** Finishes and returns the fingerprint as 64 hexadecimal characters. */
    digest() {
      const bits = total * 8;
      block[used++] = 0x80;
      if (used > 56) {
        block.fill(0, used);
        compress();
        used = 0;
      }
      block.fill(0, used);
      view.setUint32(56, Math.floor(bits / 4294967296));
      view.setUint32(60, bits >>> 0);
      compress();
      return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
    },
  };
}

export function sha256Hex(bytes) {
  return createSha256().update(bytes).digest();
}
