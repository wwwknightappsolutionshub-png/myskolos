import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Button({
  children,
  variant = 'primary',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: 'primary' | 'secondary';
}) {
  const className = variant === 'secondary' ? 'ms-btn ms-btn-secondary' : 'ms-btn';
  const { type = 'button', ...rest } = props;
  return (
    <button type={type} className={className} {...rest}>
      {children}
    </button>
  );
}
