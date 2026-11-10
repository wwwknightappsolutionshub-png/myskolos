import type { NavIconName } from '@myskolos/ui';

export type RoleDeskCard = {
  href: string;
  label: string;
  detail: string;
  icon: NavIconName;
};

export const MEDICS_DESK_CARDS: RoleDeskCard[] = [
  {
    href: '/app/facilities/medics/behaviour',
    label: 'Behaviour',
    detail: 'Incidents and discipline waiting for a decision',
    icon: 'behaviour',
  },
  {
    href: '/app/facilities/medics/health',
    label: 'Health',
    detail: 'Pupil health files for this school',
    icon: 'health',
  },
  {
    href: '/app/facilities/medics/sickbay',
    label: 'Sickbay',
    detail: 'Today’s clinic visits and send-home slips',
    icon: 'sickbay',
  },
  {
    href: '/app/facilities/medics/cards',
    label: 'Allergy cards',
    detail: 'Allergies and chronic conditions teachers may see',
    icon: 'allergy',
  },
  {
    href: '/app/facilities/medics/vaccinations',
    label: 'Vaccinations',
    detail: 'School-wide vaccination register',
    icon: 'vaccine',
  },
  {
    href: '/app/facilities/medics/cupboard',
    label: 'First-aid cupboard',
    detail: 'Medicines and first-aid stock on hand',
    icon: 'cupboard',
  },
  {
    href: '/app/facilities/medics/excuses',
    label: 'PE excuses',
    detail: 'Games excuses and return-to-class',
    icon: 'pe',
  },
];

export const HOSTEL_DESK_CARDS: RoleDeskCard[] = [
  {
    href: '/app/facilities/hostels/list',
    label: 'House Lists',
    detail: 'Houses, rooms, fees and who lives there',
    icon: 'layers',
  },
  {
    href: '/app/facilities/hostels/masters',
    label: 'House Masters',
    detail: 'Staff assigned to a hostel',
    icon: 'staff',
  },
  {
    href: '/app/facilities/hostels/boys',
    label: 'Boys Only',
    detail: 'Boarders in boys hostels this term',
    icon: 'boys',
  },
  {
    href: '/app/facilities/hostels/girls',
    label: 'Girls Only',
    detail: 'Boarders in girls hostels this term',
    icon: 'girls',
  },
  {
    href: '/app/facilities/hostels/visitors',
    label: 'Visitors Log',
    detail: 'Sign visitors in and out of a hostel',
    icon: 'chat',
  },
  {
    href: '/app/facilities/hostels/leave',
    label: 'Leave-Out',
    detail: 'Record and follow approved leave-outs',
    icon: 'leaveout',
  },
  {
    href: '/app/facilities/hostels/incidents',
    label: 'Incident',
    detail: 'Hostel incidents and school-admin notice',
    icon: 'shield',
  },
  {
    href: '/app/facilities/hostels/occupancy',
    label: 'Occupancy',
    detail: 'Beds taken and free by room this term',
    icon: 'layers',
  },
];

export const TRANSPORT_DESK_CARDS: RoleDeskCard[] = [
  {
    href: '/app/facilities/transport?tab=today',
    label: 'Today list',
    detail: 'Routes running today',
    icon: 'attendance',
  },
  {
    href: '/app/facilities/transport?tab=vehicles',
    label: 'Vehicles',
    detail: 'Fleet records',
    icon: 'vehicle',
  },
  {
    href: '/app/facilities/transport?tab=drivers',
    label: 'Drivers',
    detail: 'Driver directory',
    icon: 'staff',
  },
  {
    href: '/app/facilities/transport?tab=routes',
    label: 'Routes',
    detail: 'Stops and times',
    icon: 'route',
  },
  {
    href: '/app/facilities/transport?tab=scanner',
    label: 'Scanner',
    detail: 'Boarding scans',
    icon: 'scan',
  },
  {
    href: '/app/facilities/transport?tab=incidents',
    label: 'Incidents',
    detail: 'On-route reports',
    icon: 'shield',
  },
  {
    href: '/app/facilities/transport?tab=sos',
    label: 'SOS',
    detail: 'Emergency alerts',
    icon: 'sos',
  },
];

export const STORE_DESK_CARDS: RoleDeskCard[] = [
  {
    href: '/app/facilities/store?tab=items',
    label: 'Items',
    detail: 'Uniforms, books and stationery on the shelf',
    icon: 'catalogue',
  },
  {
    href: '/app/facilities/store?tab=counts',
    label: 'Stock Counts',
    detail: 'Physical count and admin approval',
    icon: 'assessments',
  },
  {
    href: '/app/facilities/store?tab=reports',
    label: 'Reports',
    detail: 'Value, sales and movement history',
    icon: 'reports',
  },
  {
    href: '/app/facilities/store?tab=reorder',
    label: 'Reorder board',
    detail: 'Items at or below the reorder point',
    icon: 'reorder',
  },
  {
    href: '/app/facilities/store?tab=goods',
    label: 'Goods in',
    detail: 'Deliveries received with supplier and note',
    icon: 'receive',
  },
  {
    href: '/app/facilities/store?tab=issues',
    label: 'Issue notes',
    detail: 'Who collected stock — print a chit',
    icon: 'issue',
  },
  {
    href: '/app/facilities/store/locations',
    label: 'Locations',
    detail: 'Named store rooms on this school host',
    icon: 'layers',
  },
  {
    href: '/app/facilities/store/requisitions',
    label: 'Requisitions',
    detail: 'Staff or class requests, then pack from stock',
    icon: 'issue',
  },
  {
    href: '/app/facilities/store/packs',
    label: 'Uniform packs',
    detail: 'Issue a named pack as ordinary stock movements',
    icon: 'catalogue',
  },
];

export const TEACHER_DESK_CARDS: RoleDeskCard[] = [
  {
    href: '/app/attendance',
    label: 'Attendance',
    detail: 'Assigned classes',
    icon: 'attendance',
  },
  {
    href: '/app/assignments',
    label: 'Assignments',
    detail: 'Class work',
    icon: 'assignments',
  },
  {
    href: '/app/assessments',
    label: 'Assessments',
    detail: 'Score entry',
    icon: 'assessments',
  },
  {
    href: '/app/results',
    label: 'Results',
    detail: 'Release workflow',
    icon: 'results',
  },
  {
    href: '/app/portal/staff',
    label: 'About Me',
    detail: 'Staff profile',
    icon: 'portal',
  },
  {
    href: '/app/payroll',
    label: 'Payslip',
    detail: 'Posted pay',
    icon: 'payroll',
  },
];

export const FORM_CLASS_DESK_CARD: RoleDeskCard = {
  href: '/app/form-class',
  label: 'Form class',
  detail: 'Form teacher tools',
  icon: 'students',
};

export const FINANCE_DESK_CARDS: RoleDeskCard[] = [
  {
    href: '/app/fees',
    label: 'Accounts Hub',
    detail: 'Invoices and ledger',
    icon: 'fees',
  },
  {
    href: '/app/payroll',
    label: 'Payroll',
    detail: 'Deduction tickets',
    icon: 'payroll',
  },
  {
    href: '/app/payments',
    label: 'Payments',
    detail: 'Bank and Paystack setup',
    icon: 'settings',
  },
  {
    href: '/app/account',
    label: 'My account',
    detail: 'Security & MFA',
    icon: 'shield',
  },
];

export const LIBRARY_DESK_CARDS: RoleDeskCard[] = [
  {
    href: '/app/library/catalogue',
    label: 'Catalogue',
    detail: 'Titles, copies and what is on the shelf',
    icon: 'catalogue',
  },
  {
    href: '/app/library/issue',
    label: 'Issue a copy',
    detail: 'Loan a physical copy to a pupil',
    icon: 'issue',
  },
  {
    href: '/app/library/loans',
    label: 'Open loans',
    detail: 'Copies out and mark returned',
    icon: 'loans',
  },
  {
    href: '/app/library/overdue',
    label: 'Overdue',
    detail: 'Loans past the due date',
    icon: 'overdue',
  },
  {
    href: '/app/library/requests',
    label: 'Family requests',
    detail: 'Accept or decline guardian loan requests',
    icon: 'requests',
  },
  {
    href: '/app/library/holds',
    label: 'Holds',
    detail: 'Queue a title until a copy is returned',
    icon: 'loans',
  },
];
