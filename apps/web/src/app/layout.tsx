import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { JetBrains_Mono } from 'next/font/google';
import './globals.css';

const satoshi = localFont({
  variable: '--font-body',
  display: 'swap',
  src: [
    { path: './fonts/Satoshi-400.woff2', weight: '400', style: 'normal' },
    { path: './fonts/Satoshi-500.woff2', weight: '500', style: 'normal' },
    { path: './fonts/Satoshi-700.woff2', weight: '700', style: 'normal' },
  ],
});
const mono = JetBrains_Mono({ variable: '--font-code', subsets: ['latin'], weight: ['400', '500'] });

export const metadata: Metadata = {
  metadataBase: new URL('https://hazelnotch.vercel.app'),
  title: 'Hazelnotch — your good name, in every circle',
  description:
    'Savings circles on Solana where every turn you keep becomes a notch: a credit record signed by the program through the Solana Attestation Service. Your notches let the next circle pay you more of the pot up front.',
  openGraph: { title: 'Hazelnotch — your good name, in every circle', siteName: 'Hazelnotch' },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${satoshi.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
