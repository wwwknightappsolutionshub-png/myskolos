import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import type { ReactNode } from 'react';

export type FieldAsk = 'off' | 'optional' | 'required';

export type ControlSettings = {
  admissionAuto: boolean;
  admissionMode: 'school' | 'class' | 'random';
  admissionFormat: string;
  notifyEmail: boolean;
  notifySms: boolean;
  notifyPush: boolean;
  whatsappSchoolEnabled?: boolean;
  smsSenderName: string | null;
  smsSenderStatus: 'none' | 'requested';
  admissionsOnline: boolean;
  admissionsIntro: string;
  admissionsNotifySms: boolean;
  admissionsCopyEmail: string | null;
  admissionsOfferLetter: string;
  admissionsOpenGradeIds: string[];
  admissionsFields: Record<string, FieldAsk>;
  principalAccountIds: string[];
  headTeacherAccountIds: string[];
  inboxOfficerAccountIds: string[];
  admissionsOfficerAccountIds: string[];
  extraQuestions: string[];
  extraDocuments: string[];
  dataProtectionConfirmedAt: string | null;
  dataProtectionConfirmedByName: string | null;
  reportPositionPrint: boolean;
  reportPositionFamilies: boolean;
  behaviourPointsEnabled: boolean;
  weeklyUpdatesEnabled: boolean;
  feePaymentRecordRoles?: string[];
};

export type ControlBundle = {
  tenantId: string;
  host: string;
  slug: string;
  settings: ControlSettings;
  profile: {
    displayName: string;
    phone: string | null;
    email: string | null;
    addressLine1: string | null;
    motto: string | null;
    logoDocumentId: string | null;
  } | null;
  preview: { auto: boolean; mode: string; format: string; nextSample: string };
  enrolled: number;
  grades: Array<{ id: string; displayName: string; active: boolean }>;
  staff: Array<{ id: string; displayName: string; email: string; isOwner: boolean }>;
  invitations: Array<{
    id: string;
    email: string;
    invitedBy: string;
    sentAt: string;
    expiresAt: string;
  }>;
  accounts: Array<{
    id: string;
    email: string;
    displayName: string;
    status: string;
    roles: string[];
  }>;
  me: { staffProfileId: string | null; hasBvn: boolean; photoDocumentId: string | null };
  behaviourCategories: Array<{
    id: string;
    kind: 'commendation' | 'concern';
    name: string;
    points: number;
  }>;
  parentConsentLetter: string;
  plan: { name: string; code: string; seatsLimit: number; announcementEmailDailyCap: number };
  ai: {
    enabled: boolean;
    monthlyTokenAllowance: number;
    usedTokens: number;
    generations: number;
    platformCostUsd: number;
  };
};

export async function loadControlCentre(): Promise<
  { ok: true; data: ControlBundle } | { ok: false; node: ReactNode }
> {
  const me = await fetchMeServer();
  if (!me) return { ok: false, node: <Alert tone="error">Session required.</Alert> };
  if (!me.roles.includes('school_admin')) {
    return { ok: false, node: <Alert tone="error">school_admin is required to open Control Centre.</Alert> };
  }
  const res = await serverApiFetch('/api/v1/school/control-centre');
  if (!res.ok) {
    return { ok: false, node: <Alert tone="error">Unable to load Control Centre ({res.status}).</Alert> };
  }
  return { ok: true, data: (await res.json()) as ControlBundle };
}
