> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# UI reference analysis

**Purpose:** Phase 2 screenshot analysis for the UI modernisation.  
**Status hub:** `MYSKOLOS-PROJECT-HANDBOOK.md`. This file is not a roadmap and it does not approve implementation.  
**Recorded:** 2026-11-30, after the command "Upload completed".  
**Source:** Four batches, 58 images. Several images repeat the same screen. No application file was changed.

## Design constraint

The mockups use a different palette: bright blue actions, pastel green, purple, orange, and pink cards. MySkolOS must keep the existing colours: navy `#00203F`, blue `#004E89`, cyan `#007EA7`, paper `#F4F8FB`, white surfaces, line `#D4E2EA`, danger `#9B1C1C`, success `#0F6B4C`. Layout, spacing, cards, and hierarchy may be borrowed. The mockup colours, the slogan "Learn. Grow. Excel.", and the sample school "Riverside High School" are not the product brand.

Names, telephone numbers, email addresses, and admission numbers in the images are sample content. They are not requirements and they are not reproduced here as data to store.

## How to read each note

- **Visible:** drawn on the screen.
- **Inferred:** a reasonable reading of a control, not established behaviour.
- **Not established:** the image does not show what happens next.

## Shared chrome

Most screens share this frame.

**Visible**

- Left rail: Dashboard, Timetable, Attendance, Assessments, Homework, Behaviour, Library, Reports, Settings, Help & Support. One item is highlighted. A small brand panel sits at the bottom of the rail.
- Top bar, first style: school name with a dropdown, notification bell with a count, user initials and name with a dropdown.
- Top bar, second style: menu button, breadcrumb, bell, user chip. No school dropdown.
- Page title and one-line subtitle.
- KPI row of four tinted cards, often with a percent change.
- White cards, rounded corners, light borders.
- Tables with search, dropdown filters, status pills, view and edit icons, a page size, and numbered pages.
- Footer links: Privacy Policy, Terms of Service, Help.

**Inferred**

- The school dropdown switches the active school. That conflicts with one-school-per-host sessions unless it only lists campuses inside the same school.
- The bell opens the existing notification list.
- Help & Support is a page. No screenshot of it was supplied.
- Timetable and Library are in the rail, but this upload has no timetable page and no library page.

**Not established:** what the user menu contains, whether the rail collapses, and whether badges are live counts.

---

## 1. Dashboard

Two different home screens were supplied.

### 1a. Welcome dashboard

**Visible:** "Welcome back" heading. Date control. "View All Reports". Four KPIs: total pupils, attendance percent, homework due, behaviour score, each with an up or down change. Line chart "Attendance Overview" for five weeks, this term against last term, with a term dropdown. "Upcoming Events" list with type pills and "View Calendar". "Quick Actions": Add Timetable, Register Pupil, Create Report, Send Message, and on the wider shot Process Fees. "Latest Notifications" with "View All".

**Inferred:** each quick action navigates to an existing module. The chart dropdown changes the series.

**Not established:** how behaviour score is calculated, whether the percent changes are versus last week or last term, and whether events come from the calendar module.

### 1b. Compact analytics dashboard

**Visible:** date range in the header. KPIs for students, overall attendance, "On Track", and "Achieving Target". Attendance line chart with "Last 6 Weeks", "All Classes", and "All Year Groups". Donut "Performance by Subject". Table "Performance by Class". "Upcoming Events" with "View All".

**Not established:** what "On Track" and "Achieving Target" measure. This screen uses Year 7 classes. Other screens use SS1. Both cannot be the default structure without a decision.

---

## 2. Enrolment and students

### Enrolment overview

**Visible:** tabs Enrolment Overview, New Enrolment, Class Assignment, Transfers, Bulk Actions, Enrolment Reports. KPIs: enrolled students, new this term, class capacity percent, active classes. Line chart with This Term, This Year, Last Year. Donut by level: KG, Primary, JSS, SSS. Quick actions: enrol, bulk enrol, import Excel, export, print. Summary counts for new, transfers in, transfers out. Student table with search and filters. A line says enrolment is up versus last term.

**Inferred:** Transfers and Bulk Actions are separate pages. The capacity percent is filled seats over class capacity.

**Not established:** whether "transfer" means class move or school leaving. The level mix (KG through SSS) disagrees with the Year 7 screens.

### New enrolment, step 1 of 5

**Visible:** steps Student Details, Parent/Guardian, Class Assignment, Additional Info, Review & Submit. Only step 1 is shown. Required marks on admission number, full name, date of birth, gender, class, enrolment type, nationality. Optional phone, email, house, religion, medical condition, special needs, remarks, photo, stream, previous school. Academic session dropdown. Photo note: JPG or PNG, max 2MB. Actions: Reset, Save Draft, Import Student Data, Preview, Save Enrolment, Back to Enrolment.

**Inferred:** later steps collect guardian and class data. Save Draft stores an incomplete record. Import opens the bulk flow.

**Not established:** steps 2 to 5 were not supplied. Whether admission number is typed or generated. Who may see medical condition and special needs.

### Student accounts directory

**Visible:** tabs Student Directory, Enrolment, Account Settings, Student Groups, Transfers, Export Data. KPIs: total, active, inactive, new this term. Search and filters for class, form, status, campus. Table of admission number, name, class, form, gender, date of birth, status, view, edit. Bar chart by class. Recent activity. Account settings: default status, auto-create accounts, notify parents, save. Quick actions: add, bulk enrol, import, PDF, Excel, manage accounts. Pagination "1–10 of 1,248".

**Inferred:** "account" here means the pupil record, not a login, because the table is demographic. Auto-create and notify parents may mean login accounts. That is not proven.

**Not established:** Student Groups and Transfers tabs. What a campus is in a single-school database.

---

## 3. Bulk enrolment and import

Two wizards overlap.

### Bulk enrolment, four steps

**Visible**

1. Upload. Drag and drop. Formats xlsx, xls, csv. Maximum 5MB. Download template. View sample. Checklist of mandatory columns. A preview table with a Valid pill. Options already on this step: academic year, class, stream, auto-assign class, send welcome SMS, generate admission numbers. Reset, Preview Data, Proceed.
2. Preview. Counts for total, valid, and issues. Row checkboxes, view action, page size, download preview.
3. Configure. Year, class, stream. Toggles: auto-assign, welcome SMS, generate admission numbers. Notify parents and guardians. Mode: single batch or by stream. Optional start date. Summary says the file is ready.
4. Confirm. Summary table. Warning that the action cannot be undone. Confirm Enrolment.

A stacked image shows the same flow with extra toggles: confirmation email, include school information, create class register, update student records, notify parents.

**Inferred:** invalid rows would block confirm. The 5MB cap is copy on the screen, not an approved product limit.

**Not established:** the edit-before-submit behaviour promised by the helper text. What "cannot be undone" means. Whether SMS is actually sent. The stacked image and the single steps disagree on which toggles exist.

### Import students (Excel)

**Visible:** a second wizard: Upload, Preview Data, Map Fields, Confirm Import. Drop zone, 5MB, xlsx and xls only. Template download. Preview columns include class names such as 7A. Options: assign class, assign teacher, welcome SMS, notify parents. Continue to Map Fields.

**Not established:** the map-fields screen itself was not supplied. This flow and bulk enrolment are duplicates until one is chosen.

### Class assignment, reassignment, class list

**Visible**

- Class assignment table: student, admission number, year group, class, teacher, assigned status. Filters for year and class. Actions: assign, reassign, manage classes, view class list, print assignment report. Insight text for unassigned count.
- Assign to class: multi-select students, class, teacher, start date, notes, summary, preview, confirm.
- Reassign: current class and teacher, new class and teacher, effective date, reason, before-and-after preview.
- Manage classes: table of class, year group, stream, teacher, student count, status. Side panel with edit, view students, change teacher, archive. Export.
- Class list: tabs Students, Class Details, Performance Overview, Attendance Summary. Only Students is filled. Export, add, import, print, send message.
- Class details: overview tab plus Students, Performance, Attendance, Behaviour, Settings. Profile fields, narrative, today's attendance, attendance rate, average performance, recent activity, shortcuts.

**Inferred:** archive hides a class rather than deleting it. Send message opens announcements or messages.

**Not established:** the class Settings tab. Whether a student can sit in two classes. Year 7 labels again conflict with SS1.

---

## 4. Attendance

### Take attendance

**Visible:** class header, date picker, counts at zero before marking. Tabs: Class Register, Quick Mark, Import, Attendance History. Each row has Present, Absent, Late, Not Marked. Save. Side summary. Instruction to mark everyone before saving.

**Not established:** Quick Mark, Import, and History. Whether save is blocked while rows are "Not Marked".

### Daily register

**Visible:** tabs Register, Summary, Trends, Notes. Search, status filter, mark all present, mark all absent, clear, export, print. Columns include time and notes. Status Present or Absent.

**Not established:** Summary, Trends, and Notes tabs. Whether "mark all" is audited.

### Class attendance overview, trends, absence reasons

**Visible**

- Overview: 6-week line chart, donut of present, absent, late, student table with attendance percent and status pills On Track, Excellent, Needs Attention. Export.
- Trends: class versus school average, bars by weekday, small weekly chart, top students, an alerts list.
- Absence reasons: donut and multi-line chart for illness, medical appointment, family matter, transport, other. Table with count, percent, trend, notes. Date range. Export.

**Inferred:** reasons are chosen when a pupil is marked absent.

**Not established:** who may read absence reasons. The alerts name individual pupils on a class page.

### Attendance reports

**Visible:** one report shell with tabs Overview, By Class, By Student, By Group, By Subject, Detailed Report. Shared KPIs: overall attendance, present rate or absence rate, average absence days, on-time percent. Each tab has a chart, a ranked list, a table, search, and export.

The tabs disagree with each other. One "by class" view uses Year 7 to Year 12 as the categories. Another lists 7A, 7B, 8A. One overview uses 142 students. Another uses thousands of sessions. Detailed report adds subject and a Generate button.

**Not established:** which numbers are the real definition. Whether export is CSV, PDF, or both. The on-time KPI has no matching column on every tab.

---

## 5. Assessments, homework, behaviour, performance

### Add assessment

**Visible:** name, date, subject, max score, type, weighting percent, description. Settings: grading scale A*–U, passing mark, allow retakes, show results to students. Student multi-select. Save and cancel. Class header.

**Not established:** whether weighting must sum to 100 with other assessments. When results become visible. Retake rules.

### Set homework

**Visible:** title, subject, class, description, due date, priority. Type dropdown. Late submission toggle. File picker, max 10MB, PDF, DOC, DOCX, PPT, PPTX. Student select all. Assign and cancel. Header counts include "absent".

**Not established:** where files are stored and scanned. Whether absent pupils are excluded.

### Performance overview

**Visible:** term dropdown. KPIs with sparklines: average, highest, lowest, pass rate. Line chart class versus school. Subject bars. Grade donut. Recent results table with teacher and a comment. "View Full Report".

**Inferred:** the link opens the academic report.

**Not established:** which scores are included (draft versus released).

### Behaviour, class page

**Visible:** tabs Overview, Incidents, Rewards, Behaviour Trends, Reports. Donut of good conduct versus incidents. Trend lines. Category bars: respect, self-discipline, kindness, attendance, effort. Incident table with type, description, action, status. Date range. "View All Incidents".

**Not established:** Rewards and the other tabs. Whether parents can see this page. The descriptions are plainly readable on a class screen.

### Behaviour report

**Visible:** tabs Overview, By Class, By Student, By Incident Type, By Period, Detailed Report. KPIs, trend, donut of disruption, aggression, inappropriate language, other. Table with severity and action. Export.

**Not established:** every tab except overview. Severity scale.

### Academic report and student report

**Visible**

- Academic report: average, change versus last term, pass rate, grade bands, subject bars for this term and last term, top five list.
- Student report shell: Overview, Performance, Attendance, Behaviour, Progress, Summary, Custom. Overview shows a performance line and a subject donut. Progress shows attendance against a 95% target by class and year. Summary shows present, authorised absence, and unauthorised absence, plus "key insights" sentences.

**Not established:** Custom tab. Whether insights are calculated sentences or written text. Authorised versus unauthorised is not on the mark-attendance screen.

### Print assignment report

**Visible:** filters for class, teacher, dates, subject, report type, status. Checkboxes for active classes, notes, student details, group by subject. A preview page with student, subject, title, due date, status, grade. Print. Summary counts.

**Inferred:** preview is HTML or PDF before print.

**Not established:** report types other than "Assignment List".

---

## 6. Reports hub

Two hubs were supplied.

### Generate-report hub

**Visible:** tabs Academic, Attendance, Behaviour, Financial, HR, Library. Filters: report type, class, term, format PDF. Generate. Four KPIs. Line chart. Donut of report categories. Table of available reports with view and download.

**Not established:** Financial, HR, and Library tabs. Whether Generate stores a file.

### Card hub

**Visible:** tabs All, Attendance, Academic, Behaviour, Students, Staff, Custom. Cards for attendance, academic performance, behaviour, timetable, homework, student summary. Recent reports with download. A small attendance donut and one insight sentence.

**Not established:** timetable and homework report layouts. They were not in the upload.

### Custom report

**Visible:** category list (attendance, academic, behaviour, homework, students, staff). Date range. Field checkboxes. Filters for year, form, house, status. Generate and reset. Preview KPIs, a line chart, a donut, export CSV, print. A detail table.

**Inferred:** ticking fields changes the table columns.

**Not established:** whether any field can be chosen, including behaviour narrative. That would widen access to sensitive rows.

### Staff report

**Visible:** tabs All, Attendance, Academic, Behaviour, Staff, Custom. KPIs: headcount, present today, on leave, staff satisfaction out of 5. Attendance line with a 95% target. Donut by department. Directory table. Three insight sentences.

**Not established:** where staff satisfaction is collected. It does not appear on any other screen.

---

## 7. Staff organisation

### Staff directory

**Visible:** tabs Staff Directory, Roles & Permissions, Departments, Staff Groups, Employment Types, Activity Log. KPIs: total, active, on leave, inactive. Search and filters. Table: name, department, role, email, phone, status, view, edit. Side summary by teaching, non-teaching, sex. Actions: add, import CSV, export, bulk actions, view staff reports.

**Not established:** the bulk-actions menu. Import CSV was not shown for staff, only for students.

### Departments

**Visible:** add department. KPIs. Search, status, "all schools". Table: name, description, head, staff count, status, view, edit. Donut of academic, arts, other. Actions: view all staff, export, print. Tip pointing at staff management.

**Not established:** "all schools" in a one-school database.

### Staff groups

**Visible:** create group. KPIs for groups and members. Search, status, department. Table with view, edit, and a more menu. Side panel: manage members, edit, activity, delete. Bar chart. Recent activity. Short help text.

**Not established:** whether delete is blocked when members remain. How a group differs from a department or a role.

### Employment types

**Visible:** add type. Table: name, contract basis, description, status, associated staff, view, edit. Donut. Horizontal bars by department. Recent activity. Actions: view all, PDF, Excel, print.

**Inferred:** contract basis is a fixed list (permanent, fixed-term, part-time, casual, intern).

**Not established:** whether the type drives payroll.

---

## 8. Users, access, and activity

### Users and permissions

**Visible:** tabs Users, Roles & Permissions, Access Control, Staff Management, Student Accounts, Bulk Actions. KPIs: total users, teachers, students, admins. User table: name, email, role pill, status, last login, view, edit. Role donut. Permission group list with ticks. Recent activity: user added, permissions updated, role changed. Add New User.

**Inferred:** students and parents are rows in the same user table.

**Not established:** the add-user form. Whether a student login is in scope.

### Access control

**Visible:** role table (super admin, admin, teacher, student, parent, librarian, finance, support) with counts, status, view, edit. Add Role. Permission group toggles, one of them off. Access log table: time, user, role, action, IP address, success. Security settings: session timeout, password policy, two-factor toggle, concurrent sessions "2 per user". Save. "View All Logs". Reset to Default.

**Not established:** what Reset to Default restores. Whether IP addresses may be shown. Concurrent sessions conflict with one session per school host unless the rule is per device inside that school.

### Activity log

**Visible:** tabs Overview, User Activity, System Changes, Data Changes, Security Events, Export Logs. Range "Last 30 Days" and Export Log. KPIs: total, successful, failed, active users. Table: time, user, action, module, detail, IP, status. Line chart. Donut by module. Bars by user. Success donut. Actions: PDF, Excel, view security events, view audit trail.

**Not established:** the other tabs. How this log differs from the access log on the access-control page.

---

## 9. Settings

Two settings screens disagree.

### Settings A, card grid

**Visible:** tabs General, Users & Permissions, Academic, Fees & Payments, Notifications, Integrations, Security, Audit Logs. School name, subdomain, address, phone, email, crest, save. User counts and Manage Users. Notification toggles for email, SMS, WhatsApp, push, and a quiet-hours clock "21:00–06:00". Academic year, term, session dates. Currency NGN, fee discount percent, payment gateway "Paystack", "Allow Online Payments". Integrations shown as Connected for email, SMS, and WhatsApp. Security: two-factor, password policy, session timeout. Language, date format, time zone, theme Light. Last backup time and Run Backup. View Audit Logs. Reset to Default.

### Settings B, form layout

**Visible:** tabs General, Academic, Notifications, Users & Roles, Security, Integrations, Appearance. School fields. Toggles: parent portal, homework module, behaviour tracking. Default view, records per page, date format, time zone. Notification toggles and a weekly summary. Buttons: Export Data, Import Data, Backup Database, Restore Database. User guide, contact support, system status "All Systems Online".

**Not established:** which screen is the source. Restore Database is a dangerous control with no confirm step drawn. "Connected" and "Allow Online Payments" are labels only. Theme Light has no second theme. Appearance tab was not opened.

---

## Shared components to keep consistent

If implementation is later approved, these should be one component each, not redrawn per module:

- App rail and the active item.
- Page heading with optional date or term control.
- KPI card.
- Filter bar: search, dropdowns, reset.
- Data table: status pill, view, edit, pagination.
- Chart card: line, bar, donut, with an empty state that these images do not show.
- Wizard steps.
- Side summary panel.
- Export and print actions.
- Empty, loading, and denied states. None of the supplied images show them.

## Features the screenshots do not settle

1. Which of the two dashboards, two settings pages, and two import wizards is the one to follow.
2. Academic structure: KG–SSS on the enrolment chart, SS1 on the student table, Year 7–12 on class and attendance screens.
3. Whether SMS, WhatsApp, email, and Paystack are really connected, or only drawn as connected.
4. Calculation rules for behaviour score, on track, achieving target, pass rate, staff satisfaction, and attendance "versus last month".
5. Who may see behaviour narratives, medical fields, special needs, absence reasons, and IP addresses.
6. Whether bulk enrolment can be reversed.
7. Unsupplied pages that the navigation still lists: Timetable, Library, Help & Support, and most secondary tabs.

## Colour

Any later visual pass keeps the MySkolOS tokens in `CODEBASE_AUDIT.md`. The pastel KPI colours in these images are not added to the palette.
