/** 200 keys that share one array of 20,001 holes. */
export function holesInput(): unknown {
  const holes = new Array<number>(20_001);
  const root: Record<string, unknown> = {};
  for (let index = 0; index < 200; index += 1) {
    root[`k${String(index)}`] = holes;
  }
  return root;
}

/** 90 keys that share one array of 20,001 holes (1,800,090 entries: under the copy budget). */
export function fewHolesInput(): unknown {
  const holes = new Array<number>(20_001);
  const root: Record<string, unknown> = {};
  for (let index = 0; index < 90; index += 1) {
    root[`k${String(index)}`] = holes;
  }
  return root;
}

/** 1,100 keys that share one object of 2,000 getters. */
export function gettersInput(): unknown {
  const inner: Record<string, unknown> = {};
  for (let index = 0; index < 2_000; index += 1) {
    Object.defineProperty(inner, `g${String(index)}`, {
      get: () => 1,
      enumerable: true,
      configurable: true,
    });
  }
  const root: Record<string, unknown> = {};
  for (let index = 0; index < 1_100; index += 1) {
    root[`k${String(index)}`] = inner;
  }
  return root;
}

/** 950 keys that share one object of 2,000 getters (1,900,950 entries: under the copy budget). */
export function fewGettersInput(): unknown {
  const inner: Record<string, unknown> = {};
  for (let index = 0; index < 2_000; index += 1) {
    Object.defineProperty(inner, `g${String(index)}`, {
      get: () => 1,
      enumerable: true,
      configurable: true,
    });
  }
  const root: Record<string, unknown> = {};
  for (let index = 0; index < 950; index += 1) {
    root[`k${String(index)}`] = inner;
  }
  return root;
}
