import { requireMember } from '@/lib/access';
import { phoneDist, previewAsset, previewHeaders } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string; file: string }> };

/** The phone page's script, styles and fonts (files directly in apps/phone/dist/assets). */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId, file } = await params;
  await requireMember(mosqueId);
  const a = await previewAsset(file, phoneDist());
  if (!a) return new Response('Not found', { status: 404, headers: previewHeaders() });
  return new Response(Buffer.from(a.body), { headers: previewHeaders({ 'content-type': a.type }) });
}
