# Database migrations

Applied to the production Supabase project (`list_migrations`). Never reapply an applied migration.

| Version | Name | Notes |
|---|---|---|
| 20260311082153 | create_calls_and_transcripts | |
| 20260311082210 | create_integrations_tables | |
| 20260427224235 | v2_user_profiles_and_teams | |
| 20260427224257 | v2_knowledge_base_and_demo | |
| 20260505182148 | v3_calling_stack_upgrade | |
| 20260622032619 | cascade_lead_call_child_fks | |
| 20260622032701 | standardize_timestamptz | |
| 20260622032717 | create_communications_table | |
| 20260920142640 | enable_rls_all_public_tables | |
| 20260920172144 | lead_context_conversion | `backend/migrations/20260920_lead_context_conversion.sql` |
| 20261110173650 | phase0_security_consent_usage | `backend/migrations/20261110_phase0_security_consent_usage.sql` |
| 2026-11-15 | appointments_calendar_performance | `backend/migrations/20261115_appointments_calendar_performance.sql`. Additive only: `google_calendar_tokens.account_email`, `last_error`; `appointments.duration_minutes`, `location`, `created_by`, `source`, `calendar_sync_error`; tenant + time indexes on calls, leads, appointments, integration_logs, activity_logs. |

| 2026-11-15 | acme_failed_call_backup_20261115 | Creates private `archive` schema with the Acme cleanup backups. |
| 2026-11-15 | index_fk_call_id_columns | Indexes on `call_queue.call_id`, `call_events.call_id`, `appointments.call_id`. |
| 2026-11-15 | billing | `backend/migrations/20261115_billing.sql`: `tenants.subscription_status`, `current_period_end`; `billing_payments`; `billing_webhook_events`. |
| 2026-11-15 | whatsapp_cloud_calendar_sync | `backend/migrations/20261115_whatsapp_cloud_calendar_sync.sql`: `whatsapp_accounts`, `whatsapp_webhook_events`, provider-id index on `communications`, Google sync token and push-channel columns. |

Rollback for the 2026-11-15 migration: drop the added columns and indexes. No data was changed.
