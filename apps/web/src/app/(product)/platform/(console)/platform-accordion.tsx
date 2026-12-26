'use client';

import { useEffect } from 'react';

/** Shared group for all platform Control Centre `<details>` carets on one page. */
export const PLATFORM_CC_ACCORDION_GROUP = 'myskolos-platform-cc';

const GROUP_SELECTOR = `details[data-plat-accordion="${PLATFORM_CC_ACCORDION_GROUP}"]`;

/**
 * Ensures only one platform disclosure is open at a time (fallback where `details[name]` is unsupported).
 */
export function PlatformAccordionCoordinator() {
  useEffect(() => {
    const shell = document.querySelector('.ms-shell--platform-enterprise');
    if (!shell) return;

    const onToggle = (event: Event) => {
      const details = event.target;
      if (!(details instanceof HTMLDetailsElement)) return;
      if (!details.open) return;
      if (details.dataset.platAccordion !== PLATFORM_CC_ACCORDION_GROUP) return;

      shell.querySelectorAll(GROUP_SELECTOR).forEach((node) => {
        if (node !== details && node instanceof HTMLDetailsElement) {
          node.open = false;
        }
      });
    };

    shell.addEventListener('toggle', onToggle, true);
    return () => shell.removeEventListener('toggle', onToggle, true);
  }, []);

  return null;
}