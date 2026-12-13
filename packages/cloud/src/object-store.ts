import { createHash } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface ObjectStore {
  put(bucket: string, key: string, body: Uint8Array | string, contentType: string, cacheControl?: string): Promise<void>;
  head(bucket: string, key: string): Promise<{ bytes: number } | null>;
  presignGet(bucket: string, key: string, ttlS: number): Promise<string>;
  /**
   * A presigned PUT. The content type is signed, and so is `contentLength` when given: the store
   * then refuses a body of any other size.
   */
  presignPut(bucket: string, key: string, contentType: string, ttlS: number, opts?: PresignPutOptions): Promise<string>;
  /** Lower-case hex SHA-256 of the stored object (streamed, never held in memory), or null when missing. */
  sha256(bucket: string, key: string): Promise<string | null>;
  /**
   * The public URL of `key` in the PUBLIC bucket: `<publicBaseUrl>/<key>`. The base already names
   * the bucket (an R2 public URL has no bucket segment; Supabase Storage's is
   * `<api>/storage/v1/object/public/<bucket>`), so nothing is inserted between base and key.
   */
  publicUrl(key: string): string;
  delete(bucket: string, key: string): Promise<void>;
}

export type PresignPutOptions = { contentLength?: number };

export type S3ObjectStoreConfig = {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: true;
  /**
   * The public bucket's base URL, bucket included: `<api>/storage/v1/object/public/masjid-public`
   * locally, `https://pub-<id>.r2.dev` or a custom domain on R2. publicUrl(key) is `<base>/<key>`.
   */
  publicBaseUrl: string;
};

const trimSlash = (s: string) => s.replace(/\/+$/, '');

export class S3ObjectStore implements ObjectStore {
  private readonly client: S3Client;
  private readonly publicBase: string;

  constructor(cfg: S3ObjectStoreConfig) {
    this.client = new S3Client({
      endpoint: cfg.endpoint,
      region: cfg.region,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      forcePathStyle: cfg.forcePathStyle,
      // The SDK default adds a CRC32 of the (empty) body to presigned URLs, which breaks real uploads.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    this.publicBase = trimSlash(cfg.publicBaseUrl);
  }

  async put(bucket: string, key: string, body: Uint8Array | string, contentType: string, cacheControl?: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType, CacheControl: cacheControl }),
    );
  }

  async head(bucket: string, key: string): Promise<{ bytes: number } | null> {
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return { bytes: r.ContentLength ?? 0 };
    } catch (e) {
      const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NotFound' || err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }

  presignGet(bucket: string, key: string, ttlS: number): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: ttlS });
  }

  presignPut(bucket: string, key: string, contentType: string, ttlS: number, opts: PresignPutOptions = {}): Promise<string> {
    const sizeKnown = opts.contentLength !== undefined;
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ...(sizeKnown ? { ContentLength: opts.contentLength } : {}) }),
      {
        expiresIn: ttlS,
        // Sign content-type (and the declared length) so the upload must use exactly those.
        signableHeaders: new Set(sizeKnown ? ['content-type', 'content-length'] : ['content-type']),
      },
    );
  }

  async sha256(bucket: string, key: string): Promise<string | null> {
    let body: unknown;
    try {
      body = (await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))).Body;
    } catch (e) {
      const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NoSuchKey' || err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
    const hash = createHash('sha256');
    for await (const chunk of body as AsyncIterable<Uint8Array>) hash.update(chunk);
    return hash.digest('hex');
  }

  async delete(bucket: string, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  publicUrl(key: string): string {
    return `${this.publicBase}/${key}`;
  }
}

/** In-memory store for tests of code that publishes or presigns. URLs are fake `memory://` ones. */
export class MemoryObjectStore implements ObjectStore {
  readonly objects = new Map<string, { body: Uint8Array; contentType: string; cacheControl?: string }>();

  private id(bucket: string, key: string) {
    return `${bucket}/${key}`;
  }

  async put(bucket: string, key: string, body: Uint8Array | string, contentType: string, cacheControl?: string): Promise<void> {
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    this.objects.set(this.id(bucket, key), { body: bytes, contentType, cacheControl });
  }

  async head(bucket: string, key: string): Promise<{ bytes: number } | null> {
    const o = this.objects.get(this.id(bucket, key));
    return o ? { bytes: o.body.byteLength } : null;
  }

  async presignGet(bucket: string, key: string, ttlS: number): Promise<string> {
    return `memory://${bucket}/${key}?method=GET&expires=${ttlS}`;
  }

  async presignPut(bucket: string, key: string, contentType: string, ttlS: number, opts: PresignPutOptions = {}): Promise<string> {
    const len = opts.contentLength === undefined ? '' : `&length=${opts.contentLength}`;
    return `memory://${bucket}/${key}?method=PUT&type=${encodeURIComponent(contentType)}${len}&expires=${ttlS}`;
  }

  async sha256(bucket: string, key: string): Promise<string | null> {
    const o = this.objects.get(this.id(bucket, key));
    return o ? createHash('sha256').update(o.body).digest('hex') : null;
  }

  async delete(bucket: string, key: string): Promise<void> {
    this.objects.delete(this.id(bucket, key));
  }

  publicUrl(key: string): string {
    return `memory://public/${key}`;
  }

  /** Test helper: the stored object as text, or undefined. */
  getText(bucket: string, key: string): string | undefined {
    const o = this.objects.get(this.id(bucket, key));
    return o ? new TextDecoder().decode(o.body) : undefined;
  }
}
