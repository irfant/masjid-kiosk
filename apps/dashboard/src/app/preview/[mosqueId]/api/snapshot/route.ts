import { requireMember } from '@/lib/access';
import { previewHeaders, previewSnapshot } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string }> };

/** The snapshot as it would be published now (live from the database). 422 with issues when it cannot be built. */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  const r = await previewSnapshot(mosqueId);
  if (!r) return Response.json({ error: 'not_found' }, { status: 404, headers: previewHeaders() });
  if (!r.ok) return Response.json({ error: 'invalid_content', issues: r.issues }, { status: 422, headers: previewHeaders() });
  return Response.json(r.snapshot, { headers: previewHeaders() });
}
