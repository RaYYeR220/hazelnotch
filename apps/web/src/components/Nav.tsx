import Link from 'next/link';
import styles from './Nav.module.css';

export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
      <rect x="1" y="1" width="20" height="20" rx="10" fill="none" stroke="#f2f1ec" strokeWidth="1.4" />
      <path d="M8 6.5v9M11 6.5v9M14 6.5v6" stroke="#3ccb8f" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function Nav({ cta = true }: { cta?: boolean }) {
  return (
    <header className={styles.nav}>
      <div className={styles.wrap}>
        <Link className={styles.brand} href="/">
          <Mark />
          Hazelnotch
        </Link>
        <nav className={styles.links} aria-label="Primary">
          <Link href="/#how">How it works</Link>
          <Link href="/notch/G87zqReBxAaeGh2g9DAGpbbWsifHFTu7EQhCWbr39U1Z">Notch passport</Link>
          <Link href="/developers">SDK</Link>
          <a href="https://github.com/RaYYeR220/hazelnotch" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
        {cta && (
          <Link className={styles.open} href="/demo">
            Run a circle
          </Link>
        )}
      </div>
    </header>
  );
}
