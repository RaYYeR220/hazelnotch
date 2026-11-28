import Link from 'next/link';

export default function Home() {
  return (
    <main style={{ padding: 48 }}>
      <h1>Hazelnotch</h1>
      <Link href="/demo">Run a circle</Link>
    </main>
  );
}
