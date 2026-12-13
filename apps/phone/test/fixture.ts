import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSnapshot, type Snapshot } from '@masjid/core';

const HERE = dirname(fileURLToPath(import.meta.url));
export const sampleJson = readFileSync(join(HERE, '../../../fixtures/sample-snapshot.json'), 'utf8');

/** A fresh sample snapshot, optionally with its content changed first. */
export function sample(edit?: (j: any) => void): Snapshot {
  const j = JSON.parse(sampleJson);
  edit?.(j);
  return parseSnapshot(j);
}
