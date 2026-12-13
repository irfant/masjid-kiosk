import 'server-only';
import { S3ObjectStore, SupabaseCloudDb, type DeviceApiDeps } from '@masjid/cloud';
import { required, supabaseUrl } from '@/lib/env';
import { serviceClient } from '@/lib/supabase/service';

let deps: DeviceApiDeps | undefined;

/**
 * packages/cloud wired to this deployment: the service-role database and the S3 store (Supabase
 * Storage locally, R2 in production). Holds the service-role key and S3 secret, hence server-only.
 */
export function getCloudDeps(): DeviceApiDeps {
  if (deps) return deps;
  const env = process.env;
  const buckets = { public: env.S3_PUBLIC_BUCKET || 'masjid-public', private: env.S3_PRIVATE_BUCKET || 'masjid-private' };
  const store = new S3ObjectStore({
    endpoint: required('S3_ENDPOINT', env.S3_ENDPOINT),
    region: env.S3_REGION || 'auto',
    accessKeyId: required('S3_ACCESS_KEY_ID', env.S3_ACCESS_KEY_ID),
    secretAccessKey: required('S3_SECRET_ACCESS_KEY', env.S3_SECRET_ACCESS_KEY),
    forcePathStyle: true,
    // The public bucket's base URL, bucket included; the version file is `<base>/v/<key>.json`.
    // Locally Supabase Storage serves it at <api>/storage/v1/object/public/<bucket>. In production
    // set S3_PUBLIC_BASE_URL to the R2 bucket's public URL (https://pub-<id>.r2.dev or a custom
    // domain), which has no bucket segment (Plan 4).
    publicBaseUrl: env.S3_PUBLIC_BASE_URL || `${supabaseUrl()}/storage/v1/object/public/${buckets.public}`,
  });
  deps = {
    db: new SupabaseCloudDb(serviceClient()),
    store,
    now: () => new Date(),
    buckets,
  };
  return deps;
}
