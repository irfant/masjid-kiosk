import { pairStart } from '@masjid/cloud';
import { deviceLimits, deviceRoute } from '@/lib/device-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/device/pair/start — a hub asks for a pairing code (5 per minute per IP). */
export const POST = deviceRoute('pair/start', pairStart, { ip: deviceLimits.pairStart });
