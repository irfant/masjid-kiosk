import type { ReactNode } from 'react';
import { requirePlatformAdmin } from '@/lib/access';

/** Admin Platform is for platform admins only; anyone else gets a 404. Pages, loaders and actions check again. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requirePlatformAdmin();
  return children;
}
