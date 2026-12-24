import React from 'react';
import { BrandMark } from '@myskolos/ui';
import { RichText as LexicalRichText } from '@payloadcms/richtext-lexical/react';
import { AtlasCarouselClient } from './interactive/AtlasCarouselClient';
import { FeatureBoardClient } from './interactive/FeatureBoardClient';
import { PublishedPriceSection } from './PublishedPlanPrices';
import { PublishedPricing } from '../../components/marketing/PublishedPricing';
import { JoinFormClient } from './interactive/JoinFormClient';
import { FaqAccordionClient } from './interactive/FaqAccordionClient';
import { PainCarouselClient } from './interactive/PainCarouselClient';
import { ContactForm } from '../../app/(marketing)/contact/contact-form';
import { PublishedNotice } from '../../components/marketing/PublishedNotice';
import { ResultsTool } from './tools/ResultsTool';
import { FeesTool } from './tools/FeesTool';
import { fontDisplay } from '../../app/fonts';

type Block = {
  blockType?: string;
  id?: string | null;
  [key: string]: unknown;
};

function cmsField(block: Block, field: string): Record<string, string> {
  if (!block.id) return {};
  return { 'data-cms-block': String(block.id), 'data-cms-field': field };
}

function normalizeLandingHeroBlock(block: Block): Block {
  return {
    ...block,
    trustItems: [],
    eyebrow:
      typeof block.eyebrow === 'string' && block.eyebrow.trim()
        ? block.eyebrow
        : 'Centralizing All',
  };
}

function renderHeroLineTwo(lineTwo: string, brandInLineTwo: boolean) {
  const match = lineTwo.match(/^([\s\S]*?)(one school record)([\s\S]*)$/i);
  if (!match) {
    return (
      <>
        {lineTwo}
        {brandInLineTwo ? (
          <>
            {' '}
            <span className="hero-brand-mark">MySkolOS</span>
          </>
        ) : null}
      </>
    );
  }
  const [, before, , after] = match;
  return (
    <>
      {before}
      <span className="hero-record-highlight">One school record</span>
      {after}
      {brandInLineTwo ? (
        <>
          {' '}
          <span className="hero-brand-mark">MySkolOS</span>
        </>
      ) : null}
    </>
  );
}

function LandingHeroView({ block }: { block: Block }) {
  const hero = normalizeLandingHeroBlock(block);
  const lanes = Array.isArray(hero.lanes) ? hero.lanes : [];
  const eyebrow = String(hero.eyebrow || 'Centralizing All');
  return (
    <section className="hero" id="top" aria-labelledby="hero-heading">
      <div className="hero-grid">
        <div className="hero-copy">
          <p className="hero-eyebrow">
            <span className="hero-dot" aria-hidden="true" />
            {eyebrow}
          </p>
          <h1 id="hero-heading" className={`${fontDisplay.className} hero-heading`}>
            <span className="hero-line">{String(hero.lineOne || '')}</span>
            <span className="hero-line hero-line-brand">
              {renderHeroLineTwo(String(hero.lineTwo || ''), Boolean(hero.brandInLineTwo))}
            </span>
          </h1>
          {typeof hero.support === 'string' ? <p className="hero-support">{hero.support}</p> : null}
          <div className="cta-row">
            {typeof hero.primaryCtaHref === 'string' && hero.primaryCtaLabel ? (
              <a className="btn btn-action" href={hero.primaryCtaHref}>
                {String(hero.primaryCtaLabel)} <span aria-hidden="true">→</span>
              </a>
            ) : null}
            {typeof hero.secondaryCtaHref === 'string' && hero.secondaryCtaLabel ? (
              <a className="btn btn-text" href={hero.secondaryCtaHref}>
                {String(hero.secondaryCtaLabel)}
              </a>
            ) : null}
          </div>
          {typeof hero.micro === 'string' && hero.micro ? <p className="hero-micro">{hero.micro}</p> : null}
        </div>
        <div className="hero-visual">
          <div className="pulse-stage" role="list" aria-label="MySkolOS school lanes">
            <svg className="pulse-paths" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <path d="M50 50 L12 14" />
              <path d="M50 50 L88 12" />
              <path d="M50 50 L10 86" />
              <path d="M50 50 L90 88" />
            </svg>
            <div className="pulse-ring r1" aria-hidden="true" />
            <div className="pulse-ring r2" aria-hidden="true" />
            <div className="pulse-ring r3" aria-hidden="true" />
            <div className="pulse-core" aria-hidden="true">
              <BrandMark className="pulse-glyph" size={96} />
            </div>
            {lanes.slice(0, 4).map((lane, i) => {
              const row = lane as { label?: string; detail?: string; id?: string };
              return (
                <button key={row.id || i} type="button" className={`pulse-node n${i + 1}`} role="listitem">
                  <span className="pulse-label">{row.label}</span>
                  <span className="pulse-detail">{row.detail}</span>
                </button>
              );
            })}
          </div>
          {typeof hero.caption === 'string' && hero.caption ? <p className="hero-caption">{hero.caption}</p> : null}
        </div>
      </div>
    </section>
  );
}

function PageHeroView({ block }: { block: Block }) {
  return (
    <section className="page-hero" aria-labelledby="page-hero-heading">
      <div className="band-inner">
        <div className="page-hero-copy">
          {typeof block.breadcrumbLabel === 'string' && block.breadcrumbLabel ? (
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <a href="/">Home</a>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{block.breadcrumbLabel}</span>
            </nav>
          ) : null}
          <h1 id="page-hero-heading" className={`${fontDisplay.className} display page-hero-title`} {...cmsField(block, 'title')}>
            {String(block.title || '')}
          </h1>
          {typeof block.lede === 'string' && block.lede ? (
            <p className="page-hero-lede" {...cmsField(block, 'lede')}>
              {block.lede}
            </p>
          ) : null}
          {(typeof block.primaryCtaHref === 'string' && block.primaryCtaLabel) ||
          (typeof block.secondaryCtaHref === 'string' && block.secondaryCtaLabel) ? (
            <div className="cta-row">
              {typeof block.primaryCtaHref === 'string' && block.primaryCtaLabel ? (
                <a className="btn btn-action" href={block.primaryCtaHref}>
                  {String(block.primaryCtaLabel)}
                </a>
              ) : null}
              {typeof block.secondaryCtaHref === 'string' && block.secondaryCtaLabel ? (
                <a className="btn btn-text page-hero-link" href={block.secondaryCtaHref}>
                  {String(block.secondaryCtaLabel)}
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function SpineView({ block }: { block: Block }) {
  const panels = Array.isArray(block.panels) ? block.panels : [];
  return (
    <section className="spine-section" id={String(block.anchorId || 'platform')} aria-labelledby="platform-heading">
      <div className="spine-intro band-inner">
        <h2 id="platform-heading" className="display spine-title">
          {String(block.heading || '')}
        </h2>
        {typeof block.lede === 'string' && block.lede ? <p className="lede spine-lede">{block.lede}</p> : null}
      </div>
      <div className="spine-dock">
        <div className="spine-rail" aria-hidden="true">
          <span className="spine-bead" />
          <span className="spine-bead" />
          <span className="spine-bead" />
        </div>
        <div className="spine-panels band-inner">
          {panels.map((panel, i) => {
            const p = panel as {
              id?: string;
              tag?: string;
              title?: string;
              body?: string;
              ticks?: Array<{ label?: string; value?: string; live?: boolean; id?: string }>;
              cascade?: Array<{ label?: string; id?: string }>;
              ctaLabel?: string;
              ctaHref?: string;
            };
            return (
              <article className="spine-panel" key={p.id || i}>
                {p.tag ? <p className="spine-tag">{p.tag}</p> : null}
                <h3 className="display">{p.title}</h3>
                <p>{p.body}</p>
                {p.ticks?.length ? (
                  <ul className="spine-ticks">
                    {p.ticks.map((t, ti) => (
                      <li key={t.id || ti} className={t.live ? 'is-live' : undefined}>
                        <span>{t.label}</span>
                        <span>{t.value}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {p.cascade?.length ? (
                  <div className="spine-cascade" aria-hidden="true">
                    {p.cascade.map((c, ci) => (
                      <span key={c.id || ci} style={{ ['--d' as string]: ci }}>
                        {c.label}
                      </span>
                    ))}
                  </div>
                ) : null}
                {p.ctaHref && p.ctaLabel ? (
                  <a className="spine-cta" href={p.ctaHref}>
                    {p.ctaLabel}
                  </a>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function HowItWorksView({ block }: { block: Block }) {
  const steps = Array.isArray(block.steps) ? block.steps : [];
  return (
    <section className="band band-alt" id={String(block.anchorId || 'how')} aria-labelledby="how-heading">
      <div className="band-inner">
        <div className="how-head">
          <div className="how-copy">
            <h2 id="how-heading" className="display section-title">
              {String(block.heading || '')}
            </h2>
            {typeof block.lede === 'string' && block.lede ? <p className="lede">{block.lede}</p> : null}
          </div>
          {typeof block.ctaHref === 'string' && block.ctaLabel ? (
            <div className="how-cta">
              <a className="btn btn-soft" href={block.ctaHref}>
                {String(block.ctaLabel)} <span aria-hidden="true">→</span>
              </a>
            </div>
          ) : null}
        </div>
        <ol className="steps">
          {steps.map((step, i) => {
            const s = step as { id?: string; title?: string; body?: string; focus?: boolean };
            return (
              <li key={s.id || i} className={`step-card${s.focus ? ' step-card--focus' : ''}`} style={{ ['--step' as string]: i }}>
                <span className="step-rail" aria-hidden="true" />
                <span className="step-num" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="step-body">
                  <h3 className="display">{s.title}</h3>
                  <p>{s.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function JoinView({ block }: { block: Block }) {
  return (
    <section className="join" id={String(block.anchorId || 'join')} aria-labelledby="join-heading">
      <div className="join-layout band-inner">
        <div className="join-pitch">
          <h2 id="join-heading" className="display on-dark">
            {String(block.heading || '')}
          </h2>
          {typeof block.pitch === 'string' && block.pitch ? <p className="join-pitch-copy">{block.pitch}</p> : null}
        </div>
        <JoinFormClient
          panelTitle={String(block.panelTitle || '')}
          panelCopy={typeof block.panelCopy === 'string' ? block.panelCopy : null}
          submitLabel={typeof block.submitLabel === 'string' ? block.submitLabel : null}
          formNote={typeof block.formNote === 'string' ? block.formNote : null}
        />
      </div>
    </section>
  );
}

function GuideRailView({ block }: { block: Block }) {
  const guides = Array.isArray(block.guides) ? block.guides : [];
  return (
    <section className="band band-ink" id={String(block.anchorId || 'guides')} aria-labelledby="guides-heading">
      <div className="band-inner">
        <h2 id="guides-heading" className="display section-title on-dark">
          {String(block.heading || '')}
        </h2>
        <div className="guide-rail guide-rail--on-ink">
          {guides.map((g, i) => {
            const row = g as { id?: string; title?: string; body?: string; linkLabel?: string; linkHref?: string };
            return (
              <article key={row.id || i}>
                <h3 className="display">{row.title}</h3>
                <p>{row.body}</p>
                {row.linkHref && row.linkLabel ? (
                  <a className="text-link" href={row.linkHref}>
                    {row.linkLabel}
                  </a>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function VoiceRailView({ block }: { block: Block }) {
  const quotes = Array.isArray(block.quotes) ? block.quotes : [];
  return (
    <section className="band band-alt" id={String(block.anchorId || 'voices')} aria-labelledby="voices-heading">
      <div className="band-inner">
        <h2 id="voices-heading" className="display section-title">
          {String(block.heading || '')}
        </h2>
        <div className="voice-rail">
          {quotes.map((q, i) => {
            const row = q as { id?: string; quote?: string; attribution?: string };
            return (
              <blockquote key={row.id || i}>
                <p>{row.quote}</p>
                <footer>{row.attribution}</footer>
              </blockquote>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function FeatureCatalogueView({ block }: { block: Block }) {
  const cards = Array.isArray(block.cards) ? block.cards : [];
  return (
    <section className="band features-catalogue" id={String(block.anchorId || 'catalogue')}>
      <div className="band-inner">
        <h2 className="sr-only">Feature catalogue</h2>
        <div className="feature-grid">
          {cards.map((c, i) => {
            const row = c as { id?: string; title?: string; body?: string; href?: string; linkLabel?: string };
            const index = String(i + 1).padStart(2, '0');
            return (
              <a className="feature-card feature-card--link" key={row.id || i} href={row.href || '#'}>
                <span className="feature-index" aria-hidden="true">
                  {index}
                </span>
                <h3 className="display">{row.title}</h3>
                <p>{row.body}</p>
                <span className="feature-more">{row.linkLabel || 'Learn more'}</span>
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function ToolCardsView({ block }: { block: Block }) {
  const cards = Array.isArray(block.cards) ? block.cards : [];
  return (
    <section className="band tools-section">
      <div className="band-inner">
        <h2 className="sr-only">Available tools</h2>
        <div className="tools-grid">
          {cards.map((c, i) => {
            const row = c as { id?: string; title?: string; body?: string; href?: string; linkLabel?: string };
            return (
              <article className="tool-card" key={row.id || i}>
                <h3 className="display">{row.title}</h3>
                <p>{row.body}</p>
                <a className="text-link" href={row.href || '#'}>
                  {row.linkLabel || 'Open the tool →'}
                </a>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function CtaHeading({ heading }: { heading: string }) {
  if (heading === 'Free for schools with up to 100 students') {
    return (
      <>
        <span className="cta-line">Free for schools</span>
        <span className="cta-line">with up to 100 students</span>
      </>
    );
  }
  if (heading === 'Want the whole school day automated?') {
    return <span className="cta-line cta-line--single">Want the whole school day automated?</span>;
  }
  return heading;
}

function CenteredCtaView({ block }: { block: Block }) {
  return (
    <section className="features-cta" aria-labelledby="cta-heading">
      <div className="band-inner features-cta-inner">
        <div className="features-cta-copy">
          <h2 id="cta-heading" className="display on-dark" {...cmsField(block, 'heading')}>
            <CtaHeading heading={String(block.heading || '')} />
          </h2>
          {typeof block.body === 'string' && block.body ? <p {...cmsField(block, 'body')}>{block.body}</p> : null}
        </div>
        {typeof block.buttonHref === 'string' && block.buttonLabel ? (
          <div className="cta-row tools-cta-row">
            <a className={block.buttonStyle === 'onDark' ? 'btn btn-on-dark' : 'btn btn-light'} href={block.buttonHref}>
              {String(block.buttonLabel)}
              {block.buttonStyle === 'onDark' ? <span aria-hidden="true"> →</span> : null}
            </a>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function FaqView({ block }: { block: Block }) {
  const items = Array.isArray(block.items) ? block.items : [];
  let heading = String(block.heading || '');
  let headingEmphasis =
    typeof block.headingEmphasis === 'string' && block.headingEmphasis ? block.headingEmphasis : '';
  // Legacy seed stored both lines in heading; split so the lead stays one row.
  if (!headingEmphasis) {
    const legacy = heading.match(/^(.*?)\s+(No sales fog\.)$/i);
    if (legacy) {
      heading = legacy[1];
      headingEmphasis = legacy[2];
    }
  }
  return (
    <section className="band" id={String(block.anchorId || 'faq')} aria-labelledby="faq-heading">
      <div className="band-inner faq-layout">
        <div>
          <h2 id="faq-heading" className="display section-title" {...cmsField(block, 'heading')}>
            {heading}
            {headingEmphasis ? <span className="title-em"> {headingEmphasis}</span> : null}
          </h2>
          {typeof block.lede === 'string' && block.lede ? <p className="lede">{block.lede}</p> : null}
        </div>
        <FaqAccordionClient items={items as never} blockId={block.id || undefined} />
      </div>
    </section>
  );
}

function StoryOffersView({ block }: { block: Block }) {
  const cards = Array.isArray(block.cards) ? block.cards : [];
  return (
    <section className="band does-band" aria-labelledby="does-heading">
      <div className="band-inner">
        <h2 id="does-heading" className="display section-title" {...cmsField(block, 'heading')}>
          {String(block.heading || '')}
        </h2>
        <ul className="does-grid">
          {cards.map((card, i) => {
            const row = card as { id?: string; title?: string; body?: string };
            return (
              <li className="offer-card" key={row.id || i}>
                <h3 className="display" {...cmsField(block, `cards.${i}.title`)}>{row.title}</h3>
                <p {...cmsField(block, `cards.${i}.body`)}>{row.body}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function StoryStepsView({ block }: { block: Block }) {
  const steps = Array.isArray(block.steps) ? block.steps : [];
  return (
    <section className="band band-alt" id={String(block.anchorId || 'how')} aria-labelledby="how-heading">
      <div className="band-inner">
        <h2 id="how-heading" className="display section-title" {...cmsField(block, 'heading')}>
          {String(block.heading || '')}
        </h2>
        <ol className="steps">
          {steps.map((step, index) => {
            const row = step as { id?: string; title?: string; body?: string };
            return (
              <li key={row.id || index} className="step-card" style={{ ['--step' as string]: index }}>
                <span className="step-rail" aria-hidden="true" />
                <span className="step-num" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="step-body">
                  <h3 className="display" {...cmsField(block, `steps.${index}.title`)}>{row.title}</h3>
                  <p {...cmsField(block, `steps.${index}.body`)}>{row.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function StoryRelatedView({ block }: { block: Block }) {
  const cards = Array.isArray(block.cards) ? block.cards : [];
  return (
    <section className="band band-alt more-band" aria-labelledby="more-heading">
      <div className="band-inner">
        <h2 id="more-heading" className="display section-title" {...cmsField(block, 'heading')}>
          {String(block.heading || '')}
        </h2>
        <div className="more-grid">
          {cards.map((card, i) => {
            const row = card as { id?: string; href?: string; title?: string; body?: string; linkLabel?: string };
            return (
              <a className="more-card" key={row.id || i} href={row.href || '#'}>
                <h3 className="display" {...cmsField(block, `cards.${i}.title`)}>{row.title}</h3>
                <p {...cmsField(block, `cards.${i}.body`)}>{row.body}</p>
                <span className="more-go">{row.linkLabel || 'Learn more →'}</span>
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function TextSectionView({ block }: { block: Block }) {
  const paragraphs = Array.isArray(block.paragraphs) ? block.paragraphs : [];
  const bullets = Array.isArray(block.bullets) ? block.bullets : [];
  const cards = Array.isArray(block.cards) ? block.cards : [];
  const links = Array.isArray(block.links) ? block.links : [];
  const buttons = Array.isArray(block.buttons) ? block.buttons : [];
  const headingId = String(block.anchorId || 'section-heading');
  const isInquiry = block.embed === 'contactForm';
  return (
    <section
      className={isInquiry ? 'band band--inquiry' : 'band'}
      id={block.anchorId ? String(block.anchorId) : undefined}
      aria-labelledby={block.heading ? headingId : undefined}
    >
      <div className={isInquiry ? 'band-inner band-inner--inquiry' : 'band-inner'}>
        {block.heading ? (
          <h2 id={headingId} className="display section-title" {...cmsField(block, 'heading')}>
            {String(block.heading)}
          </h2>
        ) : null}
        {paragraphs.map((row, i) => {
          const item = row as { text?: string; id?: string };
          return <p key={item.id || i}>{item.text}</p>;
        })}
        {bullets.length ? (
          <ul>
            {bullets.map((row, i) => {
              const item = row as { text?: string; id?: string };
              return <li key={item.id || i}>{item.text}</li>;
            })}
          </ul>
        ) : null}
        {cards.length ? (
          <ul className="does-grid">
            {cards.map((row, i) => {
              const item = row as { id?: string; title?: string; body?: string; href?: string; status?: string };
              return (
                <li className="offer-card" key={item.id || i}>
                  <h3 className="display">{item.href ? <a href={item.href}>{item.title}</a> : item.title}</h3>
                  {item.body ? <p>{item.body}</p> : null}
                  {item.status ? <p>{item.status}</p> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {links.length ? (
          <p>
            {links.map((row, i) => {
              const item = row as { id?: string; label?: string; href?: string };
              return (
                <React.Fragment key={item.id || i}>
                  {i > 0 ? ' · ' : null}
                  <a href={item.href || '#'}>{item.label}</a>
                </React.Fragment>
              );
            })}
          </p>
        ) : null}
        {buttons.length ? (
          <div className="cta-row">
            {buttons.map((row, i) => {
              const item = row as { id?: string; label?: string; href?: string; variant?: string };
              return (
                <a key={item.id || i} className={item.variant === 'secondary' ? 'btn btn-ghost-ink' : 'btn btn-action'} href={item.href || '#'}>
                  {item.label}
                </a>
              );
            })}
          </div>
        ) : null}
        {typeof block.note === 'string' && block.note ? <p>{block.note}</p> : null}
        {block.embed === 'contactForm' ? <ContactForm /> : null}
        {block.embed === 'privacyNotice' ? <PublishedNotice kind="privacy" /> : null}
        {block.embed === 'dataProcessingNotice' ? <PublishedNotice kind="data_processing" /> : null}
        {block.embed === 'publishedPlans' ? <PublishedPricing /> : null}
      </div>
    </section>
  );
}

function RichTextView({ block }: { block: Block }) {
  if (!block.content) return null;
  return (
    <section className="band">
      <div className="band-inner mkt-richtext">
        <LexicalRichText data={block.content as never} />
      </div>
    </section>
  );
}

export function RenderBlocks({ blocks }: { blocks: Block[] | null | undefined }) {
  if (!blocks?.length) return null;
  return (
    <>
      {blocks.map((block, index) => {
        const key = block.id || `${block.blockType}-${index}`;
        switch (block.blockType) {
          case 'landingHero':
            return <LandingHeroView key={key} block={block} />;
          case 'pageHero':
            return <PageHeroView key={key} block={block} />;
          case 'atlasCarousel':
            return (
              <AtlasCarouselClient
                key={key}
                anchorId={block.anchorId as string}
                kicker={block.kicker as string}
                heading={String(block.heading || '')}
                lede={block.lede as string}
                lanes={(block.lanes as never) || []}
              />
            );
          case 'spineSection':
            return <SpineView key={key} block={block} />;
          case 'howItWorks':
            return <HowItWorksView key={key} block={block} />;
          case 'joinWaitlist':
            return <JoinView key={key} block={block} />;
          case 'pricingPlans':
            return (
              <PublishedPriceSection
                key={key}
                blockId={block.id || undefined}
                anchorId={block.anchorId as string}
                kicker={block.kicker as string}
                heading={String(block.heading || '')}
                headingEmphasis={block.headingEmphasis as string}
                lede={block.lede as string}
                cards={(block.plans as never) || []}
              />
            );
          case 'faq':
            return <FaqView key={key} block={block} />;
          case 'storyCarousel':
            return (
              <PainCarouselClient
                key={key}
                heading={String(block.heading || '')}
                cards={(block.cards as never) || []}
                blockId={block.id || undefined}
              />
            );
          case 'storyOffers':
            return <StoryOffersView key={key} block={block} />;
          case 'storySteps':
            return <StoryStepsView key={key} block={block} />;
          case 'storyRelated':
            return <StoryRelatedView key={key} block={block} />;
          case 'textSection':
            return <TextSectionView key={key} block={block} />;
          case 'guideRail':
            return <GuideRailView key={key} block={block} />;
          case 'voiceRail':
            return <VoiceRailView key={key} block={block} />;
          case 'featureCatalogue':
            return <FeatureCatalogueView key={key} block={block} />;
          case 'featureBoard':
            return (
              <FeatureBoardClient key={key} anchorId={block.anchorId as string} panels={(block.panels as never) || []} />
            );
          case 'toolCards':
            return <ToolCardsView key={key} block={block} />;
          case 'freeToolEmbed':
            return block.tool === 'fees' ? <FeesTool key={key} /> : <ResultsTool key={key} />;
          case 'richText':
            return <RichTextView key={key} block={block} />;
          case 'centeredCta':
            return <CenteredCtaView key={key} block={block} />;
          default:
            return null;
        }
      })}
    </>
  );
}
