import type { ReactNode } from 'react';
import { requireMember } from '@/lib/access';

/** Every page of a mosque requires membership (403 otherwise). */
export default async function MosqueLayout({ children, params }: { children: ReactNode; params: Promise<{ mosqueId: string }> }) {
  await requireMember((await params).mosqueId);
  return children;
}
