import { requireMember } from '@/lib/access';
import { phoneDist, previewHeaders, previewHtml } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string }> };

/**
 * The phone page (apps/phone) for this mosque, fed by /preview/<id>/api/* and /preview/<id>/media/*.
 * Its canonical URL is /preview/<id>/m/ (ruling P3-R4): the page's relative assets/ and
 * quran/ paths resolve under it. Members only.
 */
export async function GET(req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  const url = new URL(req.url);
  if (!url.pathname.endsWith('/')) {
    return new Response(null, { status: 301, headers: previewHeaders({ location: `${url.pathname}/${url.search}` }) });
  }
  const html = await previewHtml(mosqueId, phoneDist());
  if (html === null) {
    return new Response('Phone preview not built: run corepack pnpm@9.15.0 --filter @masjid/phone build', { status: 503, headers: previewHeaders({ 'content-type': 'text/plain; charset=utf-8' }) });
  }
  return new Response(html, { headers: previewHeaders({ 'content-type': 'text/html; charset=utf-8' }) });
}
