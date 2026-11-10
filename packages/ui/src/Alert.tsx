import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';

export const Alert = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & {
    children: ReactNode;
    tone?: 'info' | 'error';
  }
>(function Alert({ children, tone = 'info', role = 'alert', tabIndex = -1, ...rest }, ref) {
  const cls = tone === 'error' ? 'ms-alert ms-alert-error' : 'ms-alert ms-alert-info';
  return (
    <div ref={ref} role={role} className={cls} tabIndex={tabIndex} {...rest}>
      {children}
    </div>
  );
});
