import Link from 'next/link';

export function AuthShell({ title, sub, children, foot }: { title: string; sub?: string; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <header className="top">
        <div className="wrap">
          <Link href="/" className="brand">
            <svg width="32" height="32" viewBox="0 0 64 64" aria-hidden="true" fill="#17130a"><rect x="27" y="9" width="10" height="7" rx="3" /><rect x="30" y="15" width="4" height="7" /><path d="M10 44A22 22 0 0 1 54 44Z" /><rect x="6" y="48" width="52" height="7" rx="3.5" /></svg>
            Relève
          </Link>
        </div>
      </header>
      <main className="wrap" style={{ maxWidth: 480, padding: '36px 18px 48px', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div className="stack" style={{ gap: 6 }}>
          <h1>{title}</h1>
          {sub && <div className="soft">{sub}</div>}
        </div>
        {children}
        {foot}
      </main>
    </div>
  );
}
