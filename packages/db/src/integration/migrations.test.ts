import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations } from '../migrate.js';

test('school migrations include profile/setup and are idempotent', async () => {
  const adminUrl =
    process.env.LOCAL_PG_ADMIN_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
  const dbName = `myskolos_mig_school_${Date.now()}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${dbName}`);
  } finally {
    await admin.end();
  }
  const url = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    const first = await applyMigrations(pool, 'school');
    assert.ok(first.includes('002_school_profile_setup') || first.length >= 1);
    const second = await applyMigrations(pool, 'school');
    assert.deepEqual(second, []);
    const tables = await pool.query(
      `SELECT count(*)::int AS c FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN
         ('school_profile','academic_years','academic_terms','subjects','class_subject_offerings',
          'admission_applications','student_profiles','guardians','student_enrolments',
          'student_lifecycle_events','student_life_goals','student_previous_teachers',
          'student_health_records','student_vaccinations','student_sickbay_visits',
          'student_behaviour_records','student_discipline_actions',
          'attendance_sessions','attendance_records','staff_profiles',
          'form_teacher_assignments','teaching_assignments','school_audit_events',
          'assessment_definitions','assessment_scores','result_snapshots',
          'fee_schedules','fee_items','student_invoices','invoice_lines',
          'fee_payments','payment_allocations','payment_receipts',
          'pay_periods','staff_pay_items','payroll_runs','payroll_lines','payroll_entries',
          'announcements','school_documents','import_jobs','import_job_rows',
          'account_mfa_totp','account_mfa_recovery_codes','mfa_challenges','mfa_verify_attempts',
          'campuses','class_arms','invoice_discounts','payment_refunds',
          'chat_threads','chat_thread_participants','chat_messages','in_app_notifications',
          'staff_invitations','fee_categories','fee_catalog_items','student_charges',
          'student_fee_discount_rules','expense_categories','expenses','debtor_risk_snapshots',
          'fee_reminder_dispatches','finance_hold_policies','finance_holds','paye_policies',
          'paye_policy_bands','ledger_journals','ledger_journal_lines',
          'staff_id_cards','staff_clock_records','school_payment_setup',
          'performance_settings','performance_export_events',
          'subject_attendance_sessions','subject_attendance_records',
          'security_operatives','calendar_events','transport_vehicles','transport_vehicle_docs',
          'transport_drivers','transport_routes','transport_stops','transport_route_students',
          'transport_scans','transport_fatality_options','transport_incidents',
          'transport_fee_settings','transport_reminder_receipts','transport_sos_events',
          'transport_driver_clocks','transport_gate_sessions','transport_gate_clocks',
          'transport_gate_student_events','hostels','hostel_house_masters','hostel_rooms',
          'hostel_boarders','hostel_incidents','hostel_visitors','hostel_leave_outs',
          'store_settings','store_categories','store_items','store_item_sizes','store_movements',
          'store_stock_counts','store_stock_count_lines','store_assets',
          'student_health_profiles','behaviour_incidents','behaviour_incident_students',
          'behaviour_incident_witnesses','sickbay_visit_medicines','calendar_hidden_holidays',
          'school_control_settings','behaviour_point_categories',
          'weekly_parent_notes','weekly_parent_note_recipients',
          'report_card_hidden_subjects',
          'student_pickup_people','homework_tasks','homework_submissions',
          'library_titles','library_copies','library_loans',
          'family_leave_requests','library_loan_requests','payroll_advance_requests',
          'clinic_stock_items','clinic_stock_movements','student_activity_excuses',
          'teaching_rooms','document_templates','student_transcripts',
          'library_holds','library_rules','library_fines',
          'store_locations','store_requisitions','store_requisition_lines',
          'store_packs','store_pack_lines','result_pin_sales','paystack_checkout_intents',
          'chart_of_accounts','cbt_exams','cbt_attempts','cbt_answers','cbt_events',
          'leave_types','leave_requests','leave_request_events',
          'asset_events','asset_disposals',
          'behaviour_decisions','behaviour_followups',
          'school_website_pages','website_assets','website_publish_events','school_seo_settings',
          'notification_quiet_hours','notification_channel_outbox',
          'accounting_periods','cashbook_reconciliations','account_deletion_requests',
          'staff_departments','employment_types','staff_groups','staff_group_members',
          'staff_satisfaction_surveys','staff_satisfaction_responses')`,
    );
    assert.equal(tables.rows[0]?.c, 172);
  } finally {
    await pool.end();
    const drop = new pg.Client({ connectionString: adminUrl });
    await drop.connect();
    try {
      await drop.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    } finally {
      await drop.end();
    }
  }
});

test('control-plane migrations are idempotent', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    const first = await applyMigrations(pool, 'control');
    const second = await applyMigrations(pool, 'control');
    assert.ok(Array.isArray(first));
    assert.deepEqual(second, []);
    const tables = await pool.query(
      `SELECT count(*)::int AS c FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('tenants', 'platform_marketing_leads')`,
    );
    assert.equal(tables.rows[0]?.c, 2);
  } finally {
    await pool.end();
  }
});
