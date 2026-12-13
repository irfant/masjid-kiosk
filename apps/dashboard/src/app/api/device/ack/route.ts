import { deviceAck } from '@masjid/cloud';
import { deviceLimits, deviceRoute } from '@/lib/device-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/device/ack — the hub reports the version it shows (Bearer token). */
export const POST = deviceRoute('ack', deviceAck, { ip: deviceLimits.tokenIp, token: deviceLimits.token });
