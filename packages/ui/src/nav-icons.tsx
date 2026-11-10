import type { ReactNode } from 'react';

export type NavIconName =
  | 'home'
  | 'overview'
  | 'megaphone'
  | 'setup'
  | 'settings'
  | 'academics'
  | 'admissions'
  | 'students'
  | 'attendance'
  | 'assignments'
  | 'assessments'
  | 'results'
  | 'fees'
  | 'staff'
  | 'payroll'
  | 'documents'
  | 'imports'
  | 'reports'
  | 'portal'
  | 'chat'
  | 'email'
  | 'grants'
  | 'shield'
  | 'bell'
  | 'health'
  | 'behaviour'
  | 'sickbay'
  | 'allergy'
  | 'vaccine'
  | 'cupboard'
  | 'pe'
  | 'catalogue'
  | 'issue'
  | 'loans'
  | 'overdue'
  | 'requests'
  | 'backup'
  | 'lifecycle'
  | 'privacy'
  | 'layers'
  | 'ops'
  | 'releases'
  | 'account'
  | 'boys'
  | 'girls'
  | 'leaveout'
  | 'vehicle'
  | 'route'
  | 'scan'
  | 'sos'
  | 'reorder'
  | 'receive';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      className="ms-nav-icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

/** Small original line icons for application / platform sidebars. */
export function NavIcon({ name }: { name: NavIconName }) {
  switch (name) {
    case 'home':
    case 'overview':
      return (
        <Svg>
          <path {...stroke} d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z" />
        </Svg>
      );
    case 'megaphone':
      return (
        <Svg>
          <path {...stroke} d="M4 14v-4l12-5v14L4 14Z" />
          <path {...stroke} d="M16 9.5a4 4 0 0 1 0 5" />
          <path {...stroke} d="M7 14v3.5a2.5 2.5 0 0 0 5 0V15" />
        </Svg>
      );
    case 'setup':
      return (
        <Svg>
          <circle {...stroke} cx="12" cy="12" r="3" />
          <path
            {...stroke}
            d="M12 3.5v2.2M12 18.3v2.2M4.9 6.4l1.6 1.6M17.5 16l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.9 17.6l1.6-1.6M17.5 8l1.6-1.6"
          />
        </Svg>
      );
    case 'settings':
      return (
        <Svg>
          <path {...stroke} d="M4 7h16M4 12h10M4 17h13" />
          <circle {...stroke} cx="18" cy="12" r="2" />
          <circle {...stroke} cx="15" cy="17" r="2" />
          <circle {...stroke} cx="9" cy="7" r="2" />
        </Svg>
      );
    case 'academics':
      return (
        <Svg>
          <path {...stroke} d="M3 9.5 12 5l9 4.5-9 4.5L3 9.5Z" />
          <path {...stroke} d="M7 12v4.5c0 1.2 2.2 2.5 5 2.5s5-1.3 5-2.5V12" />
          <path {...stroke} d="M21 10v6" />
        </Svg>
      );
    case 'admissions':
      return (
        <Svg>
          <path {...stroke} d="M8 7h11v12H8a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
          <path {...stroke} d="M10 11h7M10 14h5" />
          <path {...stroke} d="M6 9V6.5A1.5 1.5 0 0 1 7.5 5H16" />
        </Svg>
      );
    case 'students':
      return (
        <Svg>
          <circle {...stroke} cx="9" cy="8" r="2.5" />
          <circle {...stroke} cx="16" cy="9" r="2" />
          <path {...stroke} d="M4.5 18.5c.4-3 2.4-4.5 4.5-4.5s4.1 1.5 4.5 4.5" />
          <path {...stroke} d="M13.5 18.5c.2-1.8 1.2-3 2.5-3 1.5 0 2.7 1 3 3" />
        </Svg>
      );
    case 'attendance':
      return (
        <Svg>
          <rect {...stroke} x="4" y="5" width="16" height="15" rx="2" />
          <path {...stroke} d="M8 3.5v3M16 3.5v3M4 10h16" />
          <path {...stroke} d="m9 15 2 2 4-4" />
        </Svg>
      );
    case 'assignments':
      return (
        <Svg>
          <path {...stroke} d="M9 4h6l1 2h3v14H5V6h3l1-2Z" />
          <path {...stroke} d="M9 12h6M9 15h4" />
        </Svg>
      );
    case 'assessments':
      return (
        <Svg>
          <path {...stroke} d="M7 4h10v16H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
          <path {...stroke} d="m9 12 2 2 4-4" />
        </Svg>
      );
    case 'results':
      return (
        <Svg>
          <path {...stroke} d="M5 19V9M10 19V5M15 19v-7M20 19V8" />
        </Svg>
      );
    case 'fees':
      return (
        <Svg>
          <circle {...stroke} cx="12" cy="12" r="8" />
          <path {...stroke} d="M12 7v10M9.5 9.5c.6-1 1.5-1.5 2.5-1.5 1.7 0 3 1 3 2.5S13.7 13 12 13s-3 1-3 2.5 1.3 2.5 3 2.5c1 0 1.9-.5 2.5-1.5" />
        </Svg>
      );
    case 'staff':
      return (
        <Svg>
          <circle {...stroke} cx="12" cy="8" r="3" />
          <path {...stroke} d="M5.5 19c.8-3.5 3-5 6.5-5s5.7 1.5 6.5 5" />
        </Svg>
      );
    case 'payroll':
      return (
        <Svg>
          <rect {...stroke} x="4" y="6" width="16" height="12" rx="2" />
          <path {...stroke} d="M4 10h16M8 14h3" />
        </Svg>
      );
    case 'documents':
      return (
        <Svg>
          <path {...stroke} d="M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" />
          <path {...stroke} d="M14 3.5V8h4.5M9 12h6M9 15h4" />
        </Svg>
      );
    case 'imports':
      return (
        <Svg>
          <path {...stroke} d="M12 4v10" />
          <path {...stroke} d="m8 10 4 4 4-4" />
          <path {...stroke} d="M5 18h14" />
        </Svg>
      );
    case 'reports':
      return (
        <Svg>
          <path {...stroke} d="M5 19h14" />
          <path {...stroke} d="M7 16V9M12 16V5M17 16v-4" />
        </Svg>
      );
    case 'portal':
      return (
        <Svg>
          <rect {...stroke} x="4" y="5" width="16" height="14" rx="2" />
          <path {...stroke} d="M4 9h16M9 13h2M9 16h4" />
        </Svg>
      );
    case 'chat':
      return (
        <Svg>
          <path
            {...stroke}
            d="M5 6.5h14a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2H10l-4.5 3v-3H5a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2Z"
          />
          <path {...stroke} d="M8 11h8M8 14h5" />
        </Svg>
      );
    case 'bell':
      return (
        <Svg>
          <path
            {...stroke}
            d="M6 17h12l-1.2-1.8a6.2 6.2 0 0 1-1-3.4V9.5a4.8 4.8 0 1 0-9.6 0v2.3c0 1.2-.35 2.4-1 3.4L6 17Z"
          />
          <path {...stroke} d="M10 19a2 2 0 0 0 4 0" />
        </Svg>
      );
    case 'email':
      return (
        <Svg>
          <rect {...stroke} x="3.5" y="6" width="17" height="12" rx="2" />
          <path {...stroke} d="m4.5 8 7.5 5 7.5-5" />
        </Svg>
      );
    case 'grants':
      return (
        <Svg>
          <path {...stroke} d="M7 11V8a5 5 0 0 1 10 0v3" />
          <rect {...stroke} x="6" y="11" width="12" height="9" rx="2" />
          <circle {...stroke} cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
        </Svg>
      );
    case 'shield':
      return (
        <Svg>
          <path {...stroke} d="M12 3.5 19 6.5v5c0 4.5-3 7.5-7 8.5-4-1-7-4-7-8.5v-5L12 3.5Z" />
          <path {...stroke} d="m9 12 2 2 4-4" />
        </Svg>
      );
    case 'health':
      return (
        <Svg>
          <path {...stroke} d="M3 12h3l2-5 3 10 2-6 2 3h6" />
        </Svg>
      );
    case 'behaviour':
      return (
        <Svg>
          <path {...stroke} d="M8 5h8l1 2h3v13H4V7h3l1-2Z" />
          <path {...stroke} d="M9 12h6M9 15h4" />
        </Svg>
      );
    case 'sickbay':
      return (
        <Svg>
          <path {...stroke} d="M4 18h16M5 18V10h14v8" />
          <path {...stroke} d="M5 12h6M8 10v4" />
          <path {...stroke} d="M15 8h4M17 6v4" />
        </Svg>
      );
    case 'allergy':
      return (
        <Svg>
          <path {...stroke} d="M12 4 20 19H4L12 4Z" />
          <path {...stroke} d="M12 10v4" />
          <circle cx="12" cy="16.2" r="0.9" fill="currentColor" />
        </Svg>
      );
    case 'vaccine':
      return (
        <Svg>
          <path {...stroke} d="M14.5 4.5 19 9l-8.5 8.5H6v-4.5L14.5 4.5Z" />
          <path {...stroke} d="m12 7 5 5M6 19l-2 2" />
        </Svg>
      );
    case 'cupboard':
      return (
        <Svg>
          <rect {...stroke} x="5" y="4" width="14" height="16" rx="1.5" />
          <path {...stroke} d="M5 10h14M12 4v16" />
          <circle cx="9.2" cy="13.5" r="0.7" fill="currentColor" />
          <circle cx="14.8" cy="13.5" r="0.7" fill="currentColor" />
        </Svg>
      );
    case 'pe':
      return (
        <Svg>
          <circle {...stroke} cx="8" cy="6.5" r="1.8" />
          <path {...stroke} d="M8 8.5 10 12l-3 2.5M10 12l4-1 3 7M14 11l3-3" />
          <circle {...stroke} cx="18.2" cy="17.8" r="2.1" />
        </Svg>
      );
    case 'catalogue':
      return (
        <Svg>
          <path {...stroke} d="M5 6.5h10a2 2 0 0 1 2 2V19H7a2 2 0 0 1-2-2V6.5Z" />
          <path {...stroke} d="M7 19V8h10M9 11h6M9 14h4" />
        </Svg>
      );
    case 'issue':
      return (
        <Svg>
          <path {...stroke} d="M6 5h8l4 4v10H6V5Z" />
          <path {...stroke} d="M14 5v4h4" />
          <path {...stroke} d="M9 13h7M13 10v6" />
        </Svg>
      );
    case 'loans':
      return (
        <Svg>
          <path {...stroke} d="M6 6.5h5.5V19L8.8 17.2 6 19V6.5Z" />
          <path {...stroke} d="M12.5 6.5H18V19l-2.7-1.8L12.5 19V6.5Z" />
        </Svg>
      );
    case 'overdue':
      return (
        <Svg>
          <circle {...stroke} cx="12" cy="12" r="8" />
          <path {...stroke} d="M12 8v4.5l3 1.7" />
        </Svg>
      );
    case 'requests':
      return (
        <Svg>
          <path {...stroke} d="M5 7h14v11H5V7Z" />
          <path {...stroke} d="m5 7 7 6 7-6" />
          <path {...stroke} d="M8 16h5" />
        </Svg>
      );
    case 'backup':
      return (
        <Svg>
          <ellipse {...stroke} cx="12" cy="6" rx="7" ry="2.5" />
          <path {...stroke} d="M5 6v8c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6" />
          <path {...stroke} d="M5 10c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" />
        </Svg>
      );
    case 'lifecycle':
      return (
        <Svg>
          <path {...stroke} d="M7 7a5 5 0 0 1 9.5-1.5" />
          <path {...stroke} d="M17 4v3h-3" />
          <path {...stroke} d="M17 17a5 5 0 0 1-9.5 1.5" />
          <path {...stroke} d="M7 20v-3h3" />
        </Svg>
      );
    case 'privacy':
      return (
        <Svg>
          <path {...stroke} d="M12 4.5 18.5 7v4.2c0 3.8-2.6 6.4-6.5 7.3-3.9-.9-6.5-3.5-6.5-7.3V7L12 4.5Z" />
          <circle {...stroke} cx="12" cy="11" r="1.6" />
          <path {...stroke} d="M12 12.6V15" />
        </Svg>
      );
    case 'layers':
      return (
        <Svg>
          <path {...stroke} d="M12 4 4.5 8 12 12l7.5-4L12 4Z" />
          <path {...stroke} d="M4.5 12 12 16l7.5-4" />
          <path {...stroke} d="M4.5 16 12 20l7.5-4" />
        </Svg>
      );
    case 'ops':
      return (
        <Svg>
          <rect {...stroke} x="4" y="4" width="7" height="7" rx="1.5" />
          <rect {...stroke} x="13" y="4" width="7" height="7" rx="1.5" />
          <rect {...stroke} x="4" y="13" width="7" height="7" rx="1.5" />
          <path {...stroke} d="M14 16.5h5M16.5 14v5" />
        </Svg>
      );
    case 'releases':
      return (
        <Svg>
          <path {...stroke} d="M12 3.5v10" />
          <path {...stroke} d="m8.5 10 3.5 3.5L15.5 10" />
          <path {...stroke} d="M6 17.5h12" />
          <path {...stroke} d="M8 20.5h8" />
        </Svg>
      );
    case 'account':
      return (
        <Svg>
          <circle {...stroke} cx="12" cy="8" r="3" />
          <path {...stroke} d="M5.5 19c.8-3.5 3-5 6.5-5s5.7 1.5 6.5 5" />
          <path {...stroke} d="M17.5 8.5h2.5M18.75 7.25v2.5" />
        </Svg>
      );
    case 'boys':
      return (
        <Svg>
          <circle {...stroke} cx="12" cy="7" r="2.4" />
          <path {...stroke} d="M8 20v-5.2A4 4 0 0 1 12 11a4 4 0 0 1 4 3.8V20" />
          <path {...stroke} d="M16.5 5.2 19 2.8M19 2.8h-2.6M19 2.8V5.4" />
        </Svg>
      );
    case 'girls':
      return (
        <Svg>
          <circle {...stroke} cx="12" cy="7" r="2.4" />
          <path {...stroke} d="M8 20v-5.2A4 4 0 0 1 12 11a4 4 0 0 1 4 3.8V20" />
          <circle {...stroke} cx="18.2" cy="4.2" r="2" />
        </Svg>
      );
    case 'leaveout':
      return (
        <Svg>
          <path {...stroke} d="M14 5h5v14h-5" />
          <path {...stroke} d="M15 12H5" />
          <path {...stroke} d="m8 9-3 3 3 3" />
        </Svg>
      );
    case 'vehicle':
      return (
        <Svg>
          <path {...stroke} d="M3 16V10.5L6.5 7h8.2L19 10.5V16" />
          <path {...stroke} d="M3 16h16" />
          <circle {...stroke} cx="7" cy="16.5" r="1.6" />
          <circle {...stroke} cx="16" cy="16.5" r="1.6" />
          <path {...stroke} d="M14.6 7v3.5H19" />
        </Svg>
      );
    case 'route':
      return (
        <Svg>
          <circle {...stroke} cx="6" cy="6" r="2.2" />
          <circle {...stroke} cx="18" cy="18" r="2.2" />
          <path {...stroke} d="M8 7.2c8 .2 2 9.4 8 9.6" />
        </Svg>
      );
    case 'scan':
      return (
        <Svg>
          <path {...stroke} d="M7 5H5v2" />
          <path {...stroke} d="M17 5h2v2" />
          <path {...stroke} d="M7 19H5v-2" />
          <path {...stroke} d="M17 19h2v-2" />
          <path {...stroke} d="M8 12h8" />
          <path {...stroke} d="M9 8.5v7" />
          <path {...stroke} d="M12 8.5v7" />
          <path {...stroke} d="M15 8.5v7" />
        </Svg>
      );
    case 'sos':
      return (
        <Svg>
          <path {...stroke} d="M12 4 4.8 20h14.4L12 4Z" />
          <path {...stroke} d="M12 10v5" />
          <circle {...stroke} cx="12" cy="17.2" r="0.6" />
        </Svg>
      );
    case 'reorder':
      return (
        <Svg>
          <path {...stroke} d="M5 7h11" />
          <path {...stroke} d="m13 4 3 3-3 3" />
          <path {...stroke} d="M19 17H8" />
          <path {...stroke} d="m11 14-3 3 3 3" />
        </Svg>
      );
    case 'receive':
      return (
        <Svg>
          <path {...stroke} d="M4 18V8l8-4 8 4v10" />
          <path {...stroke} d="M4 10h16" />
          <path {...stroke} d="M12 12v6" />
          <path {...stroke} d="m9.5 15.5 2.5 2.5 2.5-2.5" />
        </Svg>
      );
    default:
      return (
        <Svg>
          <circle {...stroke} cx="12" cy="12" r="7" />
        </Svg>
      );
  }
}
