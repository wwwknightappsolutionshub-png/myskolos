import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { PlatformEmailConsole } from './email-console';

/**
 * Platform provider dashboard — delivery settings + branded email templates.
 */
export default function PlatformEmailSettingsPage() {
  const group = getPlatformMenuGroup('services')!;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Email"
      purpose="System From address, delivery mode, and branded templates (registration, onboarding, trial ending preview, success)."
      actions={[
        { href: '/platform/services', label: 'Services' },
        { href: '/platform/configuration', label: 'Configuration', primary: true },
      ]}
    >
      <PlatformEmailConsole />
    </PlatformModuleShell>
  );
}
