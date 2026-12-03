import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="cloud-access">
      <h1>הדף לא נמצא</h1>
      <Link href="/">חזרה ללוח</Link>
    </main>
  );
}
