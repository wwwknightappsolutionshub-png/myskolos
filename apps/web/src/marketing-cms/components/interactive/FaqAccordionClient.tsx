'use client';

import React, { useState } from 'react';

type Item = { id?: string | null; question?: string | null; answer?: string | null };

export function FaqAccordionClient({ items, blockId }: { items: Item[]; blockId?: string }) {
  const [open, setOpen] = useState(0);

  return (
    <div className="faq">
      {items.map((item, index) => {
        const isOpen = open === index;
        return (
          <div className="faq-item" key={item.id || index}>
            <h3>
              <button
                type="button"
                className="faq-toggle"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? -1 : index)}
              >
                <span data-cms-block={blockId} data-cms-field={`items.${index}.question`}>
                  {item.question}
                </span>
                <span className="faq-icon" aria-hidden="true">
                  {isOpen ? '−' : '+'}
                </span>
              </button>
            </h3>
            <div className="faq-panel" hidden={!isOpen}>
              <p data-cms-block={blockId} data-cms-field={`items.${index}.answer`}>
                {item.answer}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
