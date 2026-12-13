import type { ClockAssessment } from '@masjid/core';
import { requireMember } from '@/lib/access';
import { previewHeaders } from '@/lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ mosqueId: string }> };

const TRUSTED: ClockAssessment = { state: 'trusted', reason: 'ntp' };

/** The server's clock, which is NTP-synchronised, as the hub would report it. */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  return Response.json({ now: new Date().toISOString(), clock: TRUSTED }, { headers: previewHeaders() });
}
