import { pairStatus } from '@masjid/cloud';
import { deviceLimits, deviceRoute } from '@/lib/device-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/device/pair/status — a hub polls its pairing (60 per minute per IP). */
export const POST = deviceRoute('pair/status', pairStatus, { ip: deviceLimits.pairStatus });
