import type { LocalText } from '@masjid/core';
import { getT, type MessageKey } from './index';

/** A message in both languages, from the dictionaries (for API errors the browser shows in its own language). */
export const lm = (key: MessageKey, vars?: Record<string, string | number>): LocalText => ({ id: getT('id')(key, vars), en: getT('en')(key, vars) });
