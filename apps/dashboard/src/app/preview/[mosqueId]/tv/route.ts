import { requireMember } from '@/lib/access';
import { previewHeaders, previewHtml } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string }> };

/** The TV page (apps/screen) for this mosque, fed by /preview/<id>/api/*. Members only. */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  const html = await previewHtml(mosqueId);
  if (html === null) {
    return new Response('TV preview not built: run node apps/screen/build.mjs', { status: 503, headers: previewHeaders({ 'content-type': 'text/plain; charset=utf-8' }) });
  }
  return new Response(html, { headers: previewHeaders({ 'content-type': 'text/html; charset=utf-8' }) });
}
