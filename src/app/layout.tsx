import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'לוח חיפוש עבודה',
  description: 'מעקב פרטי אחר משרות ומועמדויות',
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="he" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
