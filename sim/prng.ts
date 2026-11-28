/**
 * Deterministic randomness for the Hazelnotch circle model.
 *
 * Every stream is an sfc32 generator seeded (through splitmix32) from a
 * 32-bit hash of a text label. A cell of the sweep is fully described by its
 * label, so any number in results/sim.json can be re-derived bit-for-bit.
 */

export type Rng = () => number;

/** FNV-1a over the label, finished with the murmur3 avalanche step. */
export function hash32(label: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < label.length; i++) {
    h ^= label.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function splitmix32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t ^= t >>> 15;
    t = Math.imul(t, 0x735a2d97);
    t ^= t >>> 15;
    return t >>> 0;
  };
}

/** Uniform [0, 1) stream for a label. */
export function makeRng(label: string): Rng {
  const sm = splitmix32(hash32(label));
  let a = sm();
  let b = sm();
  let c = sm();
  let d = sm();
  const next: Rng = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 16; i++) next();
  return next;
}
