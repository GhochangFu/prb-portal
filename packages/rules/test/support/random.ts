/** A seeded random source (mulberry32). The same seed gives the same numbers. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEXTS = ['', 'a', 'text', 'Rahim Sheikh', '2000-06-15', '__proto__', 'বাংলা', 'ধর্ম', 'eq'];

function pick<T>(next: () => number, list: readonly T[]): T {
  return list[Math.floor(next() * list.length)] as T;
}

function randomScalar(next: () => number): unknown {
  switch (Math.floor(next() * 5)) {
    case 0:
      return null;
    case 1:
      return next() < 0.5;
    case 2:
      return Math.floor(next() * 4000) - 1000;
    case 3:
      return next() * 100;
    default:
      return pick(next, TEXTS);
  }
}

/** A random JSON value with a depth up to `depth`. The keys come from `keys`. */
export function randomJson(next: () => number, depth: number, keys: string[]): unknown {
  const roll = next();
  if (depth <= 0 || roll < 0.35) {
    return randomScalar(next);
  }
  if (roll < 0.6) {
    const list: unknown[] = [];
    const length = Math.floor(next() * 3);
    for (let index = 0; index < length; index += 1) {
      list.push(randomJson(next, depth - 1, keys));
    }
    return list;
  }
  const object: Record<string, unknown> = {};
  const count = 1 + Math.floor(next() * 3);
  for (let index = 0; index < count; index += 1) {
    const key = next() < 0.1 ? '__proto__' : pick(next, keys);
    Object.defineProperty(object, key, {
      value: randomJson(next, depth - 1, keys),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return object;
}
