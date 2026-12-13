import { deviceSync } from '@masjid/cloud';
import { deviceLimits, deviceRoute } from '@/lib/device-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/device/sync — signed URLs for the published snapshot and media (Bearer token). */
export const POST = deviceRoute('sync', deviceSync, { ip: deviceLimits.tokenIp, token: deviceLimits.token });
