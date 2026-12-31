import type { Metadata, Viewport } from 'next';
import { assetPath } from '@/lib/assetPath';
import './globals.css';

export const metadata: Metadata = {
  title: 'GeoPath — The No-Return Geography Challenge',
  description:
    'One map. One journey. No second visits. Navigate every territory in a country, continent, or world using Hamiltonian path strategy and geographical mastery.',
  manifest: assetPath('/manifest.webmanifest'),
  icons: { icon: assetPath('/icon.svg'), apple: assetPath('/icon.svg') },
};

export const viewport: Viewport = {
  themeColor: '#0F172A',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased selection:bg-blue-600 selection:text-white">
        {children}
      </body>
    </html>
  );
}
