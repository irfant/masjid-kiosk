/** Online = a heartbeat within the last 45 minutes. */
export const ONLINE_WINDOW_MS = 45 * 60 * 1000;
export const isOnline = (d: { last_heartbeat_at: string | null }, now: Date) =>
  !!d.last_heartbeat_at && now.getTime() - new Date(d.last_heartbeat_at).getTime() <= ONLINE_WINDOW_MS;
