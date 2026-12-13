import { requireMember } from '@/lib/access';
import { previewHeaders } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string }> };

/** The preview holds no recitation audio (it lives on the hub), so the reader hides its play buttons. */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  return Response.json({ reciter: null }, { headers: previewHeaders() });
}
