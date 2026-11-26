import { describe, it } from 'vitest';
import fc from 'fast-check';

describe('fast-check toolchain smoke test', () => {
  it('runs a trivial property (addition is commutative)', () => {
    fc.assert(fc.property(fc.integer(), fc.integer(), (a, b) => a + b === b + a));
  });
});
