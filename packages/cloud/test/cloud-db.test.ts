import { MemoryCloudDb } from '../src/cloud-db';
import { cloudDbContract } from './cloud-db.contract';
import { sampleContent } from './fixtures';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

cloudDbContract('MemoryCloudDb', async () => {
  const db = new MemoryCloudDb();
  db.addMosque(sampleContent(A), 'pk-a');
  db.addMosque(sampleContent(B, { screens: [{ id: `${B}-s1`, key: 'main', name_id: 'Ruang utama', name_en: '' }] }), 'pk-b');
  return {
    db,
    mosqueId: A,
    otherMosqueId: B,
    publicKey: 'pk-a',
    async screenId(m, key) {
      const id = await db.screenIdByKey(m, key);
      if (!id) throw new Error(`no screen ${key}`);
      return id;
    },
    async publishRow(m) {
      const r = db.publishRows.get(m)!;
      return { ...r, published_media: r.published_media };
    },
    async deviceRow(id) {
      return db.devices.get(id) ?? null;
    },
    async setNetwork(m, n) {
      db.networks.set(m, n);
    },
    track() {},
    async cleanup() {},
  };
});
