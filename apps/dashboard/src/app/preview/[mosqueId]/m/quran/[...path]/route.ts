import { requireMember } from '@/lib/access';
import { previewHeaders, previewQuranFile } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string; path: string[] }> };

/** The phone reader's Quran data: quran/index.json and quran/surah/NNN.json from apps/phone/dist. 404 when not built. */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId, path } = await params;
  await requireMember(mosqueId);
  const body = await previewQuranFile(path);
  if (!body) return new Response('Not found', { status: 404, headers: previewHeaders() });
  return new Response(Buffer.from(body), { headers: previewHeaders({ 'content-type': 'application/json; charset=utf-8' }) });
}
