// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Theme } from '@masjid/core';
import { applyTheme } from '../src/theme-apply';

// happy-dom replaces the global URL, so resolve paths from the file path instead.
const HERE = dirname(fileURLToPath(import.meta.url));

const theme = JSON.parse(
  readFileSync(join(HERE, '../../../themes/langit-nusantara.json'), 'utf8'),
) as Theme;

describe('applyTheme', () => {
  it('applyTheme sets sky and role variables', () => {
    const el = document.createElement('div');
    applyTheme(el, theme, 'maghrib');
    expect(el.style.getPropertyValue('--next-bg')).toBe(theme.roles.next.bg);
    expect(el.style.getPropertyValue('--sky')).toContain(theme.sky.maghrib.gradient[0]);
    expect(el.style.getPropertyValue('--f-display')).toContain('Bricolage Grotesque');
    expect(el.style.getPropertyValue('--f-display')).toContain('sans-serif');
    expect(el.style.getPropertyValue('--f-ar')).toContain('serif');
    expect(el.dataset.per).toBe('maghrib');
  });
});
