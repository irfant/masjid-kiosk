import { requireMember } from '@/lib/access';
import { previewHeaders, previewMediaUrl } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string; file: string }> };

/** A photo or video of the snapshot (`<sha256>.<ext>`): 302 to a short-lived signed URL. */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId, file } = await params;
  await requireMember(mosqueId);
  const url = await previewMediaUrl(mosqueId, file);
  if (!url) return new Response('Not found', { status: 404, headers: previewHeaders() });
  return new Response(null, { status: 302, headers: previewHeaders({ location: url }) });
}
