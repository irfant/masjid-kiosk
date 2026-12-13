import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { SnapshotStore } from '../src/snapshot-store';
import { dataDirWithSnapshot, tempDir } from './helpers';

const silent = { warn: () => {} };

describe('SnapshotStore', () => {
  it('loads valid snapshot', async () => {
    const store = new SnapshotStore(dataDirWithSnapshot(), undefined, silent);
    await store.load();
    expect(store.current()?.mosque.name).toBe('Masjid Al-Ikhlas');
    expect(store.version()).toBe(1);
  });

  it('is null when there is no snapshot file', async () => {
    const store = new SnapshotStore(tempDir(), undefined, silent);
    await store.load();
    expect(store.current()).toBeNull();
    expect(store.version()).toBeNull();
  });

  it('keeps last good snapshot when file is invalid', async () => {
    const dir = dataDirWithSnapshot();
    const warn = vi.fn();
    const store = new SnapshotStore(dir, undefined, { warn });
    await store.load();
    writeFileSync(join(dir, 'current.json'), '{"broken":');
    await store.load();
    expect(store.current()?.version).toBe(1);
    writeFileSync(join(dir, 'current.json'), '{"version":"x"}');
    await store.load();
    expect(store.current()?.version).toBe(1);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('watch fires once after a debounced change', async () => {
    const dir = dataDirWithSnapshot();
    const store = new SnapshotStore(dir, undefined, silent);
    const onChange = vi.fn();
    const stop = store.watch(onChange);
    try {
      await new Promise((r) => setTimeout(r, 200)); // let the OS watcher arm
      writeFileSync(join(dir, 'current.json'), '{}');
      writeFileSync(join(dir, 'current.json'), '{"a":1}');
      await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 3000 });
      await new Promise((r) => setTimeout(r, 700));
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
  });

  it('survives a watcher error and re-arms', async () => {
    const dir = dataDirWithSnapshot();
    const warn = vi.fn();
    const store = new SnapshotStore(dir, undefined, { warn });
    const watchers: EventEmitter[] = [];
    const fake = (() => {
      const w = Object.assign(new EventEmitter(), { close: vi.fn() });
      watchers.push(w);
      return w;
    }) as never;
    const stop = store.watch(() => {}, fake);
    try {
      expect(watchers).toHaveLength(1);
      expect(() => watchers[0]!.emit('error', new Error('EMFILE'))).not.toThrow();
      expect(warn).toHaveBeenCalled();
      await vi.waitFor(() => expect(watchers).toHaveLength(2), { timeout: 3000 });
    } finally {
      stop();
    }
  });
});
