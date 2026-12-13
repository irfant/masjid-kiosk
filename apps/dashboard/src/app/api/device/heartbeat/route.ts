import { deviceHeartbeat } from '@masjid/cloud';
import { deviceLimits, deviceRoute } from '@/lib/device-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/device/heartbeat — the hub's health report (Bearer token). */
export const POST = deviceRoute('heartbeat', deviceHeartbeat, { ip: deviceLimits.tokenIp, token: deviceLimits.token });
