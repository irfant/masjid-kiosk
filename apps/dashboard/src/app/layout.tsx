import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { getServerT } from '@/i18n/server';
import { arabic, body, display } from './fonts';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return {
    title: { default: t('app.name'), template: `%s · ${t('app.name')}` },
    description: t('app.tagline'),
    robots: { index: false, follow: false },
    icons: { icon: '/icon.svg' },
  };
}

export const viewport: Viewport = { themeColor: '#0f1838', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { lang, t } = await getServerT();
  return (
    <html lang={lang} className={`${display.variable} ${body.variable} ${arabic.variable}`}>
      <body className="min-h-dvh">
        <a
          href="#main"
          className="sr-only z-50 rounded-lg bg-turmeric px-4 py-3 font-semibold text-indigo-deep focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          {t('app.skip')}
        </a>
        {children}
      </body>
    </html>
  );
}
