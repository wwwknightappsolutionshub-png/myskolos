import { NavIcon } from '@myskolos/ui';
import type { RoleDeskCard } from '@/lib/role-desk';

export function RoleDeskCards({
  cards,
  label,
  onSelect,
}: {
  cards: RoleDeskCard[];
  label: string;
  /** When set, cards pick an in-page tool instead of navigating. */
  onSelect?: (id: string) => void;
}) {
  return (
    <nav className="ms-role-dash" aria-label={label}>
      {cards.map((card, index) => {
        const inner = (
          <>
            <span className="ms-role-dash-copy">
              <strong>{card.label}</strong>
              <span>{card.detail}</span>
            </span>
            <span className="ms-role-dash-mark" aria-hidden="true">
              <NavIcon name={card.icon} />
            </span>
          </>
        );
        const style = { animationDelay: `${index * 55}ms` };
        if (onSelect) {
          return (
            <button
              key={card.href}
              type="button"
              style={style}
              onClick={() => onSelect(card.href)}
            >
              {inner}
            </button>
          );
        }
        return (
          <a key={card.href} href={card.href} style={style}>
            {inner}
          </a>
        );
      })}
    </nav>
  );
}
