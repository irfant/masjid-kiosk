import { describe, expect, it } from 'vitest';
import { pairedScreenOf, resolveScreenKey } from '../src/screen-key';

describe('screen key', () => {
  it('the URL wins, then the screen the hub was paired for, then main', () => {
    expect(resolveScreenKey('women', 'aula')).toBe('women');
    expect(resolveScreenKey(null, 'women')).toBe('women');
    expect(resolveScreenKey('', 'women')).toBe('women');
    // Plan 1: no cloud (no /api/pairing) or paired without a screen
    expect(resolveScreenKey(null, null)).toBe('main');
    expect(resolveScreenKey(null, 'Bad Key')).toBe('main');
  });

  it('reads the paired screen from /api/pairing only when paired with a well-formed key', () => {
    expect(pairedScreenOf({ state: 'paired', screen: 'women' })).toBe('women');
    expect(pairedScreenOf({ state: 'paired' })).toBeNull();
    expect(pairedScreenOf({ state: 'pending', code: 'ABC234', screen: 'women' })).toBeNull();
    expect(pairedScreenOf({ state: 'paired', screen: '<script>' })).toBeNull();
    expect(pairedScreenOf(null)).toBeNull();
  });
});
