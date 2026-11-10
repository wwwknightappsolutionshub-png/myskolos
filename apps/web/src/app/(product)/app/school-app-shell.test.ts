import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { activeNavHref } from './school-app-shell';

describe('activeNavHref', () => {
  const hrefs = [
    '/app',
    '/app/setup',
    '/app/students',
    '/app/guardians',
    '/app/admissions',
  ];

  it('marks Home only for exact /app', () => {
    assert.equal(activeNavHref('/app', hrefs), '/app');
    assert.equal(activeNavHref('/app/', hrefs), '/app');
  });

  it('prefers the longest matching prefix for nested routes', () => {
    assert.equal(activeNavHref('/app/students', hrefs), '/app/students');
    assert.equal(activeNavHref('/app/students/abc', hrefs), '/app/students');
    assert.equal(activeNavHref('/app/guardians', hrefs), '/app/guardians');
  });

  it('does not treat /app as active for other school pages', () => {
    assert.notEqual(activeNavHref('/app/students', hrefs), '/app');
    assert.equal(activeNavHref('/app/admissions', hrefs), '/app/admissions');
  });
});

it('parent nav uses Dashboard plus Family tool pages instead of Home', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'layout.tsx'), 'utf8');
  assert.match(src, /link\('\/app\/portal', 'Dashboard', 'home'\)/);
  assert.match(src, /section\('Family'\)/);
  assert.match(src, /FAMILY_TOOL_PAGES\.map/);
  assert.doesNotMatch(src, /'Guardian portal'/);
});

it('librarian and school admin get a live Library workspace link', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'layout.tsx'), 'utf8');
  assert.match(src, /LIBRARY_DESK_CARDS\.map\(\(card\) => link\(card\.href, card\.label, card\.icon\)\)/);
  assert.match(src, /link\('\/app\/library', 'Library', 'documents'\)/);
});

it('teacher nav groups About Me and Payslip under My Portal', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'layout.tsx'), 'utf8');
  assert.match(src, /section\('My Portal'\)/);
  assert.match(src, /'About Me'/);
  assert.match(src, /'Payslip'/);
  assert.doesNotMatch(src, /link\('\/app\/portal\/staff', 'Staff portal'/);
});

it('collapsed school rail hides the OS scrollbar gutter', () => {
  const src = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../../../../../packages/ui/src/styles.css'),
    'utf8',
  );
  assert.match(src, /\.ms-shell--autohide \.ms-nav \{\s*[\s\S]*?scrollbar-width: none;/);
});

it('admin brief school name stays white on the dark hero', () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const brief = readFileSync(join(dir, 'admin-brief.tsx'), 'utf8');
  const css = readFileSync(join(dir, '../dash.css'), 'utf8');
  assert.match(brief, /ms-brief-school/);
  assert.match(css, /\.ms-brief-school \{[\s\S]*?color: #fff/);
  assert.match(css, /\.ms-brief-sub \{[\s\S]*?color: #f4f8fb/);
});

it('school shell uses the default MySkolOS mark instead of a letter M', () => {
  const shell = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../../../../../packages/ui/src/AppShell.tsx'),
    'utf8',
  );
  assert.match(shell, /BrandMark/);
  assert.match(shell, /from '\.\/BrandMark'/);
  assert.doesNotMatch(shell, />\s*M\s*</);
});

it('phone school shell uses a Menu drawer instead of a wrapping icon strip', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '../../../../../../packages/ui/src');
  const css = readFileSync(join(dir, 'styles.css'), 'utf8');
  const shell = readFileSync(join(dir, 'AppShell.tsx'), 'utf8');
  assert.match(shell, /ms-mobile-menu/);
  assert.match(shell, /aria-controls=\{navId\}/);
  assert.match(shell, /Close navigation/);
  assert.match(shell, /role=\{drawerOpen \? 'dialog' : undefined\}/);
  assert.match(shell, /inert=\{drawerOpen \|\| undefined\}/);
  assert.match(shell, /Escape/);
  assert.match(css, /@media \(max-width: 900px\)/);
  assert.match(css, /\.ms-nav\[data-open='true'\]/);
  assert.match(css, /translateX\(-105%\)/);
  assert.doesNotMatch(
    css,
    /@media \(max-width: 900px\) \{[\s\S]*?\.ms-nav-ungrouped,[\s\S]*?flex-direction: row;[\s\S]*?flex-wrap: wrap;/,
  );
});

it('school shell and attendance have explicit landscape and portrait rules', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '../../../../../../packages/ui/src');
  const css = readFileSync(join(dir, 'styles.css'), 'utf8');
  const dash = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../dash.css'),
    'utf8',
  );
  const auth = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../auth.css'),
    'utf8',
  );
  assert.match(css, /@media \(max-width: 900px\) and \(orientation: landscape\)/);
  assert.match(dash, /@media \(max-width: 720px\) and \(orientation: portrait\)/);
  assert.match(dash, /\.ms-att-table tbody tr:not\(\.ms-att-empty-row\) td::before/);
  assert.match(auth, /@media \(max-width: 900px\) and \(orientation: landscape\)/);
});

it('health officer nav hides Transport and keeps Hostels, Boarders, and Medics', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'layout.tsx'), 'utf8');
  assert.match(src, /isHealthOfficerOnly/);
  assert.match(src, /section\('Medics'\)/);
  assert.match(src, /MEDICS_DESK_CARDS\.map\(\(card\) => link\(card\.href, card\.label, card\.icon\)\)/);
  assert.doesNotMatch(
    src,
    /healthOnly\) \{\s*return \[\s*section\('Facilities'\),\s*link\('\/app\/facilities\/transport'/,
  );
  assert.match(src, /link\('\/app\/facilities\/hostels', 'Hostels'/);
  assert.match(src, /link\('\/app\/facilities\/boarders', 'Boarders'/);
  assert.match(src, /isHouseMasterOnly \|\|\s*storekeeperDesk/);
});

it('driver and bus attendant nav hides Transport, Hostels and Boarders and keeps payslip', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'layout.tsx'), 'utf8');
  assert.match(src, /roles\.includes\('driver'\) \|\| roles\.includes\('bus_coordinator'\)/);
  assert.match(src, /if \(transportCrew\) \{\s*return \[\];/);
  assert.match(src, /if \(isDriver \|\| isBusCoordinator\) \{\s*nav\.push\(\.\.\.staffPortalNav/);
  assert.doesNotMatch(
    src,
    /transportCrew\) \{\s*return \[section\('Facilities'\)/,
  );
  assert.doesNotMatch(
    src,
    /return \[link\('\/app\/facilities\/transport', 'Transport', 'ops'\)\];/,
  );
  assert.match(src, /link\('\/app\/payroll', 'Payslip', 'payroll'\)/);
  assert.match(src, /isHouseMasterOnly \|\|\s*storekeeperDesk/);
});

it('storekeeper nav is Dashboard plus Store and hides Transport, Hostels, Boarders, Library and Medics', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'layout.tsx'), 'utf8');
  assert.match(src, /storekeeperDesk/);
  assert.match(src, /section\('Store'\)/);
  assert.match(src, /link\('\/app\/facilities\/store', 'Store', 'fees'\)/);
  assert.doesNotMatch(
    src,
    /storekeeperDesk\) \{\s*nav\.push\(\s*\.\.\.facilitiesNav/,
  );
});

it('house master nav is Dashboard plus Hostels tools and hides Transport', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'layout.tsx'), 'utf8');
  assert.match(src, /isHouseMasterOnly/);
  assert.match(src, /section\('Hostels'\)/);
  assert.match(src, /HOSTEL_DESK_CARDS\.map\(\(card\) => link\(card\.href, card\.label, card\.icon\)\)/);
  assert.match(src, /hideTransport/);
  assert.doesNotMatch(
    src,
    /isHouseMasterOnly\) \{\s*nav\.push\(\s*\.\.\.facilitiesNav/,
  );
});

it('house-master facility pages use the mobile house layout class', () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const hostels = readFileSync(join(dir, 'facilities/hostels/page.tsx'), 'utf8');
  const boarders = readFileSync(join(dir, 'facilities/boarders/page.tsx'), 'utf8');
  const transport = readFileSync(join(dir, 'facilities/transport/page.tsx'), 'utf8');
  const desk = readFileSync(join(dir, 'facilities/hostels/hostels-desk-page.tsx'), 'utf8');
  assert.match(hostels, /pageClass="ms-ov--house"/);
  assert.match(boarders, /pageClass="ms-ov--house"/);
  assert.match(transport, /ms-ov--house/);
  assert.match(desk, /pageClass="ms-ov--house"/);
  assert.match(transport, /houseMasterOnly/);
});

it('role desk cards put the icon on the right with left-aligned centred copy', () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const css = readFileSync(join(dir, '../dash.css'), 'utf8');
  const cards = readFileSync(join(dir, '../../../components/dash/RoleDeskCards.tsx'), 'utf8');
  assert.match(css, /\.ms-role-dash-copy \{[\s\S]*?justify-content: center[\s\S]*?text-align: left/);
  assert.match(
    css,
    /\.ms-role-dash a,\s*\.ms-role-dash button \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) auto/,
  );
  assert.match(css, /\.ms-role-dash-mark \{[\s\S]*?justify-self: end/);
  assert.match(cards, /ms-role-dash-copy[\s\S]*ms-role-dash-mark/s);
});

it('related-module destination cards reuse the role desk arrangement', () => {
  const src = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../../components/dash/DashLayout.tsx'),
    'utf8',
  );
  assert.match(src, /RoleDeskCards/);
  assert.match(src, /iconForHref/);
});

it('goods in can create a new item on the same form as quantity', () => {
  const src = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'facilities/store/store-client.tsx'),
    'utf8',
  );
  assert.match(src, /\+ Create new/);
  assert.match(src, /Create item and receive/);
  assert.match(src, /goodsCreateNew/);
  assert.match(src, /StoreModal title="Create item and receive"/);
});
