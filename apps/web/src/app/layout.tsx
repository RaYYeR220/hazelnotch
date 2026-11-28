import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const body = Geist({ variable: '--font-body', subsets: ['latin'] });
const head = Geist({ variable: '--font-head', subsets: ['latin'] });
const code = Geist_Mono({ variable: '--font-code', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Hazelnotch — savings circles that remember',
  description:
    'Savings circles on Solana where every turn you keep becomes a portable credit record, and that record lets the circle pay you more of the pot up front.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${body.variable} ${head.variable} ${code.variable}`}>
      <body>{children}</body>
    </html>
  );
}
