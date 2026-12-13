import Link from 'next/link';

import { StarMark, StarPattern } from './star';

/** Full-page message (403, 404) on the brand's deep indigo. */
export function StatusPage({ code, title, body, hint, action }: { code: string; title: string; body: string; hint?: string; action?: { href: string; label: string } }) {
  return (
    <main id="main" className="on-dark relative isolate flex min-h-dvh items-center bg-indigo-deep px-6 py-16 text-on-dark">
      <StarPattern size={148} opacity={0.08} className="-z-10 text-on-dark" />
      <div className="mx-auto w-full max-w-xl">
        <div className="flex items-center gap-3">
          <StarMark className="size-10 text-turmeric" />
          <span className="num text-2xl font-bold text-turmeric">{code}</span>
        </div>
        <h1 className="mt-8 text-4xl font-extrabold sm:text-5xl">{title}</h1>
        <p className="mt-4 text-xl leading-relaxed">{body}</p>
        {hint && <p className="mt-3 text-on-dark-muted">{hint}</p>}
        {action && (
          <Link href={action.href} className="btn-primary mt-10">
            {action.label}
          </Link>
        )}
      </div>
    </main>
  );
}

