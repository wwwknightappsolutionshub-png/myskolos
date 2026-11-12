import React from 'react';
import { fontDisplay } from '../../app/fonts';
import { FaqAccordionClient } from './interactive/FaqAccordionClient';
import { PainCarouselClient } from './interactive/PainCarouselClient';
import type { FeatureStory } from './featureStories';

export function FeatureStoryPage({ story }: { story: FeatureStory }) {
  return (
    <div className="feature-story">
      <section className="page-hero" aria-labelledby="page-hero-heading">
        <div className="band-inner">
          <div className="page-hero-copy">
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <a href="/">Home</a>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{story.crumb}</span>
            </nav>
            <h1 id="page-hero-heading" className={`${fontDisplay.className} display page-hero-title`}>
              {story.title}
            </h1>
            <p className="page-hero-lede">{story.lede}</p>
          </div>
        </div>
      </section>

      <PainCarouselClient heading="What happens today" cards={story.pains} />

      <section className="band does-band" aria-labelledby="does-heading">
        <div className="band-inner">
          <h2 id="does-heading" className="display section-title">
            What we offer
          </h2>
          <ul className="does-grid">
            {story.offers.map((card) => (
              <li className="offer-card" key={card.title}>
                <h3 className="display">{card.title}</h3>
                <p>{card.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="band band-alt" id="how" aria-labelledby="how-heading">
        <div className="band-inner">
          <h2 id="how-heading" className="display section-title">
            We&apos;ve simplified the process
          </h2>
          <ol className="steps">
            {story.steps.map((step, index) => (
              <li key={step.title} className="step-card" style={{ ['--step' as string]: index }}>
                <span className="step-rail" aria-hidden="true" />
                <span className="step-num" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="step-body">
                  <h3 className="display">{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="band" id="faq" aria-labelledby="faq-heading">
        <div className="band-inner faq-layout">
          <h2 id="faq-heading" className="display section-title">
            Frequently asked questions
          </h2>
          <FaqAccordionClient items={story.questions} />
        </div>
      </section>

      <section className="band band-alt more-band" aria-labelledby="more-heading">
        <div className="band-inner">
          <h2 id="more-heading" className="display section-title">
            See More possibilities
          </h2>
          <div className="more-grid">
            {story.related.map((card) => (
              <a className="more-card" key={card.href} href={card.href}>
                <h3 className="display">{card.title}</h3>
                <p>{card.body}</p>
                <span className="more-go">Learn more →</span>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="features-cta" aria-labelledby="cta-heading">
        <div className="band-inner features-cta-inner">
          <div className="features-cta-copy">
            <h2 id="cta-heading" className="display on-dark">
              Ready to try this with your school?
            </h2>
            <p>Join the early-access list and we will help you take the next step.</p>
          </div>
          <a className="btn btn-on-dark" href="/#join">
            Request early access <span aria-hidden="true">→</span>
          </a>
        </div>
      </section>
    </div>
  );
}
