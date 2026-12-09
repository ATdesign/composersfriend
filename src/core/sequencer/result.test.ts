import { describe, expect, it } from 'vitest';
import { accepted, refused } from './result.ts';

describe('accepted and refused', () => {
  it('wrap a value as a successful result', () => {
    expect(accepted(42)).toEqual({ ok: true, value: 42 });
  });

  it('wrap a message as a failed result', () => {
    expect(refused('no good')).toEqual({ ok: false, message: 'no good' });
  });
});
