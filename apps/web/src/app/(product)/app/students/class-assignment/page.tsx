import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ClassAssignmentClient } from './class-assignment-client';

export default async function ClassAssignmentPage() {
  return (
    <SchoolModuleShell title="Class assignment" purpose="Who is placed in a class. Print uses this list.">
      <ClassAssignmentClient />
    </SchoolModuleShell>
  );
}