import Link from 'next/link';
import { BrandMark } from '@myskolos/ui';
import { fontDisplay } from '@/app/fonts';

export function MarketingNotFound({ homeHref = '/' }: { homeHref?: string }) {
  return (
    <section className="mkt-not-found" aria-labelledby="not-found-title">
      <div className="mkt-not-found-card">
        <BrandMark className="mkt-not-found-mark" size={56} />
        <p className="mkt-not-found-code">404</p>
        <h1 id="not-found-title" className={fontDisplay.className}>
          This page is not on your school map
        </h1>
        <p className="mkt-not-found-lede">
          The link may be mistyped, expired, or pointing at a route that was moved. Head back to the
          marketing home or open contact if you need the operator team.
        </p>
        <div className="mkt-not-found-actions">
          <Link className="btn btn-action" href={homeHref}>
            Back to home <span aria-hidden="true">→</span>
          </Link>
          <Link className="btn btn-text" href="/contact">
            Contact operator
          </Link>
        </div>
      </div>
    </section>
  );
}