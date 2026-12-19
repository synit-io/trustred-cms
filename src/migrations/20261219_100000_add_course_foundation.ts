import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: Pick<MigrateUpArgs, 'db'>): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS "courses" (
    "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    "title" text NOT NULL,
    "slug" text NOT NULL,
    "description" text NOT NULL,
    "location" text NOT NULL,
    "starts_at" text NOT NULL,
    "ends_at" text NOT NULL,
    "registration_opens_at" text,
    "registration_closes_at" text,
    "capacity" numeric NOT NULL,
    "waiting_list_enabled" integer DEFAULT false,
    "pricing_type" text DEFAULT 'free' NOT NULL,
    "fee_amount_cents" numeric,
    "fee_currency" text,
    "reminder_days_before" numeric,
    "status" text DEFAULT 'draft' NOT NULL,
    "featured_image_id" integer,
    "revision" numeric DEFAULT 1 NOT NULL,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("featured_image_id") REFERENCES "media"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_reservations" (
    "id" integer PRIMARY KEY NOT NULL,
    "course_id" integer NOT NULL,
    "fingerprint" text NOT NULL,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_registrations" (
    "id" integer PRIMARY KEY NOT NULL,
    "course_id" integer NOT NULL,
    "reservation_id" integer NOT NULL,
    "first_name" text NOT NULL,
    "last_name" text NOT NULL,
    "street" text NOT NULL,
    "house_number" text NOT NULL,
    "postal_code" text NOT NULL,
    "city" text NOT NULL,
    "email" text NOT NULL,
    "phone" text,
    "consent_accepted" integer DEFAULT false NOT NULL,
    "submitted_at" text NOT NULL,
    "double_opt_in_requested_at" text NOT NULL,
    "double_opt_in_confirmed_at" text,
    "reviewed_at" text,
    "reviewed_by_id" integer,
    "legacy_reviewer_id" text,
    "status" text DEFAULT 'submitted' NOT NULL,
    "waiting_list_position" numeric,
    "admin_message" text,
    "internal_notes" text,
    "payment_status" text DEFAULT 'not_required' NOT NULL,
    "payment_provider" text,
    "payment_capture_id" text,
    "payment_amount_cents" numeric,
    "payment_currency" text,
    "payment_paid_at" text,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON UPDATE no action ON DELETE set null,
    FOREIGN KEY ("reservation_id") REFERENCES "course_reservations"("id") ON UPDATE no action ON DELETE set null,
    FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_payments" (
    "id" integer PRIMARY KEY NOT NULL,
    "course_id" integer NOT NULL,
    "reservation_id" integer NOT NULL,
    "registration_id" integer,
    "reserved_registration_id" text NOT NULL,
    "registration_input" text NOT NULL,
    "provider" text NOT NULL,
    "order_id" text,
    "request_id" text NOT NULL,
    "expected_amount_cents" numeric NOT NULL,
    "expected_currency" text NOT NULL,
    "captured_amount_cents" numeric,
    "captured_currency" text,
    "capture_id" text,
    "capture_status" text,
    "capture_state_version" numeric,
    "revision" numeric DEFAULT 1 NOT NULL,
    "status" text DEFAULT 'creating' NOT NULL,
    "expires_at" text,
    "reconcile_owner" text,
    "reconcile_after" text,
    "paid_at" text,
    "review_reason" text,
    "last_error" text,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON UPDATE no action ON DELETE set null,
    FOREIGN KEY ("reservation_id") REFERENCES "course_reservations"("id") ON UPDATE no action ON DELETE set null,
    FOREIGN KEY ("registration_id") REFERENCES "course_registrations"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_confirmations" (
    "id" integer PRIMARY KEY NOT NULL,
    "registration_id" integer NOT NULL,
    "email_normalized" text NOT NULL,
    "token_digest" text NOT NULL,
    "issued_at" text NOT NULL,
    "expires_at" text NOT NULL,
    "used_at" text,
    "invalidated_at" text,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("registration_id") REFERENCES "course_registrations"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_activity" (
    "id" integer PRIMARY KEY NOT NULL,
    "entity_type" text NOT NULL,
    "entity_id" text NOT NULL,
    "actor_id" integer,
    "legacy_actor_id" text,
    "action" text NOT NULL,
    "old_value" text,
    "new_value" text,
    "occurred_at" text NOT NULL,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_email_logs" (
    "id" integer PRIMARY KEY NOT NULL,
    "registration_id" integer NOT NULL,
    "recipient_email" text NOT NULL,
    "template_key" text NOT NULL,
    "subject" text NOT NULL,
    "delivery_status" text NOT NULL,
    "attempt" numeric NOT NULL,
    "sent_at" text NOT NULL,
    "error_message" text,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("registration_id") REFERENCES "course_registrations"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_email_outbox" (
    "id" integer PRIMARY KEY NOT NULL,
    "registration_id" integer NOT NULL,
    "event_key" text NOT NULL,
    "template_key" text NOT NULL,
    "recipient_email" text,
    "subject" text,
    "text" text,
    "html" text,
    "status" text DEFAULT 'queued' NOT NULL,
    "attempt" numeric DEFAULT 0 NOT NULL,
    "next_attempt_at" text,
    "lease_owner" text,
    "lease_expires_at" text,
    "confirmation_token_hash" text,
    "reminder_starts_at" text,
    "reminder_days_before" numeric,
    "failed_at" text,
    "last_error" text,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("registration_id") REFERENCES "course_registrations"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_notifications" (
    "id" integer PRIMARY KEY NOT NULL,
    "course_id" integer NOT NULL,
    "course_snapshot" text NOT NULL,
    "changes" text,
    "event" text NOT NULL,
    "actor_id" integer,
    "legacy_actor_id" text,
    "cutoff_at" text NOT NULL,
    "cursor" text,
    "recipient_count" numeric DEFAULT 0 NOT NULL,
    "completed_at" text,
    "source_id" text,
    "legacy_id" text,
    "source_created_at" text,
    "updated_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    "created_at" text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON UPDATE no action ON DELETE set null,
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON UPDATE no action ON DELETE set null
  )`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS "course_settings" (
    "id" integer PRIMARY KEY NOT NULL,
    "mode" text DEFAULT 'disabled' NOT NULL,
    "notification_email" text,
    "payments_enabled" integer DEFAULT false,
    "payment_environment" text DEFAULT 'sandbox' NOT NULL,
    "default_currency" text DEFAULT 'EUR' NOT NULL,
    "worker_heartbeat_at" text,
    "updated_at" text,
    "created_at" text
  )`)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS "courses_slug_idx" ON "courses" ("slug")`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "courses_featured_image_idx" ON "courses" ("featured_image_id")`,
  )
  await db.run(sql`CREATE INDEX IF NOT EXISTS "courses_updated_at_idx" ON "courses" ("updated_at")`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS "courses_created_at_idx" ON "courses" ("created_at")`)
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_idx" ON "courses" ("source_id","legacy_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "status_startsAt_idx" ON "courses" ("status","starts_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_reservations_course_idx" ON "course_reservations" ("course_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_reservations_updated_at_idx" ON "course_reservations" ("updated_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_reservations_created_at_idx" ON "course_reservations" ("created_at")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_1_idx" ON "course_reservations" ("source_id","legacy_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_fingerprint_idx" ON "course_reservations" ("course_id","fingerprint")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_registrations_course_idx" ON "course_registrations" ("course_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_registrations_reservation_idx" ON "course_registrations" ("reservation_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_registrations_submitted_at_idx" ON "course_registrations" ("submitted_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_registrations_reviewed_by_idx" ON "course_registrations" ("reviewed_by_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_registrations_updated_at_idx" ON "course_registrations" ("updated_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_registrations_created_at_idx" ON "course_registrations" ("created_at")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_2_idx" ON "course_registrations" ("source_id","legacy_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_status_submittedAt_idx" ON "course_registrations" ("course_id","status","submitted_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_email_idx" ON "course_registrations" ("course_id","email")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_payments_course_idx" ON "course_payments" ("course_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_payments_reservation_idx" ON "course_payments" ("reservation_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_payments_registration_idx" ON "course_payments" ("registration_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_payments_reserved_registration_id_idx" ON "course_payments" ("reserved_registration_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_payments_request_id_idx" ON "course_payments" ("request_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_payments_updated_at_idx" ON "course_payments" ("updated_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_payments_created_at_idx" ON "course_payments" ("created_at")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_3_idx" ON "course_payments" ("source_id","legacy_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "provider_orderId_idx" ON "course_payments" ("provider","order_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "provider_captureId_idx" ON "course_payments" ("provider","capture_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "status_reconcileAfter_idx" ON "course_payments" ("status","reconcile_after")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_confirmations_registration_idx" ON "course_confirmations" ("registration_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_confirmations_token_digest_idx" ON "course_confirmations" ("token_digest")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_confirmations_expires_at_idx" ON "course_confirmations" ("expires_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_confirmations_updated_at_idx" ON "course_confirmations" ("updated_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_confirmations_created_at_idx" ON "course_confirmations" ("created_at")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_4_idx" ON "course_confirmations" ("source_id","legacy_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_activity_actor_idx" ON "course_activity" ("actor_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_activity_updated_at_idx" ON "course_activity" ("updated_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_activity_created_at_idx" ON "course_activity" ("created_at")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_5_idx" ON "course_activity" ("source_id","legacy_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "entityType_entityId_occurredAt_idx" ON "course_activity" ("entity_type","entity_id","occurred_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_email_logs_registration_idx" ON "course_email_logs" ("registration_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_email_logs_updated_at_idx" ON "course_email_logs" ("updated_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_email_logs_created_at_idx" ON "course_email_logs" ("created_at")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_6_idx" ON "course_email_logs" ("source_id","legacy_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "registration_sentAt_idx" ON "course_email_logs" ("registration_id","sent_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_email_outbox_registration_idx" ON "course_email_outbox" ("registration_id")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "course_email_outbox_event_key_idx" ON "course_email_outbox" ("event_key")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_email_outbox_updated_at_idx" ON "course_email_outbox" ("updated_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_email_outbox_created_at_idx" ON "course_email_outbox" ("created_at")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_7_idx" ON "course_email_outbox" ("source_id","legacy_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "status_nextAttemptAt_idx" ON "course_email_outbox" ("status","next_attempt_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_notifications_course_idx" ON "course_notifications" ("course_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_notifications_actor_idx" ON "course_notifications" ("actor_id")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_notifications_completed_at_idx" ON "course_notifications" ("completed_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_notifications_updated_at_idx" ON "course_notifications" ("updated_at")`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS "course_notifications_created_at_idx" ON "course_notifications" ("created_at")`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS "sourceId_legacyId_8_idx" ON "course_notifications" ("source_id","legacy_id")`,
  )
}

export function down(): Promise<void> {
  // Previous releases ignore these tables. Preserve participant and payment records.
  return Promise.resolve()
}
