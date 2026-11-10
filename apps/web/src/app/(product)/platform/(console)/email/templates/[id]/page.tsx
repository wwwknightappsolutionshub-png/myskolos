import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../../cc-components';
import { TemplateEditor } from './template-editor';

export default async function PlatformEmailTemplateEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const group = getPlatformMenuGroup('services')!;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Edit email template"
      purpose="WYSIWYG sections for subject, body, CTA and footer. Brand shell applied on send."
      actions={[
        { href: '/platform/email?tab=templates', label: 'Templates' },
        { href: '/platform/email', label: 'Delivery' },
      ]}
    >
      <TemplateEditor templateId={id} />
    </PlatformModuleShell>
  );
}
