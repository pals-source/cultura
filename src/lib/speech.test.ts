import { describe, expect, it } from 'vitest';
import { chunk } from './speech';
describe('sesli okuma', () => {
  it('metni cümlelerden böler', () => {
    const parts = chunk('Bir. '.repeat(100), 50);
    expect(parts.every((p) => p.length <= 50)).toBe(true);
    expect(parts.join(' ').split('Bir.').length - 1).toBe(100);
  });
});
