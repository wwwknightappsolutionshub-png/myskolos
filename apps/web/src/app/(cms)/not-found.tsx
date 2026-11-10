import Link from 'next/link';
import { SiteShell } from '@/marketing-cms/components/SiteShell';

export default function NotFound() {
  return (
    <SiteShell>
      <section className="mkt-band">
        <h1>Page not found</h1>
        <p>
          <Link href="/">Back home</Link>
        </p>
      </section>
    </SiteShell>
  );
}
