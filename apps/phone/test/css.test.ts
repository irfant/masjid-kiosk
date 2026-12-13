import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('css fallbacks for the iOS 14 baseline', () => {
  it('every overflow-wrap: anywhere has break-word fallbacks before it', () => {
    // overflow-wrap: anywhere needs iOS 15.4 / Chrome 80+ partial; a long URL must still wrap on iOS 14.
    const rules = [...CSS.matchAll(/\{([^}]*overflow-wrap:\s*anywhere[^}]*)\}/g)].map((m) => m[1]!);
    expect(rules.length).toBeGreaterThan(0);
    for (const body of rules) {
      const decls = body.split(';').map((d) => d.trim().replace(/\s+/g, ' '));
      const at = decls.indexOf('overflow-wrap: anywhere');
      expect(decls.slice(0, at), body).toContain('word-break: break-word');
      expect(decls.slice(0, at), body).toContain('overflow-wrap: break-word');
    }
  });

  it('the slot is on its own line and notes keep line breaks', () => {
    expect(CSS).toMatch(/\.slot \{[^}]*display: block/);
    expect(CSS).toMatch(/\.notice \{[^}]*white-space: pre-wrap/);
  });
});
