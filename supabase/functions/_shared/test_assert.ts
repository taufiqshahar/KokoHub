// Tiny assertion helpers — keeps the functions free of any dependency.
export const assert = {
  equal(actual: unknown, expected: unknown, msg = '') {
    if (actual !== expected) throw new Error(`${msg} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  },
  deepEqual(actual: unknown, expected: unknown, msg = '') {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${msg} expected ${e}, got ${a}`);
  },
  ok(cond: unknown, msg = '') {
    if (!cond) throw new Error(`assertion failed ${msg}`);
  },
  async rejects(p: Promise<unknown>, re: RegExp) {
    try {
      await p;
    } catch (e) {
      if (!re.test(String(e))) throw new Error(`rejected with ${e}, expected ${re}`);
      return;
    }
    throw new Error('expected rejection');
  },
};
