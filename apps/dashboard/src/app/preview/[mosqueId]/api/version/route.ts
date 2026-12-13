import { requireMember } from '@/lib/access';
import { previewHeaders, previewVersion } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string }> };

/** The published version: the preview reloads its snapshot whenever this changes (every save publishes). */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  return Response.json({ version: await previewVersion(mosqueId) }, { headers: previewHeaders() });
}
