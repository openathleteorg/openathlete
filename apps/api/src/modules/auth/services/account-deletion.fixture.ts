/**
 * A fully populated account for the account deletion integration test:
 * user 1001 is an athlete (athlete 2001) coached by user 1002, who must
 * survive the deletion. Plain SQL with fixed ids, so the fixture follows the
 * database schema rather than the Prisma client API.
 */
export const DELETED_USER_ID = 1001;
export const DELETED_ATHLETE_ID = 2001;
export const COACH_USER_ID = 1002;
export const COACH_ATHLETE_ID = 2002;

const now = 'now()';

export const accountFixtureSql = [
  // Users and athletes
  `INSERT INTO "user" (user_id, email, password, first_name, last_name, updated_at) VALUES
    (1001, 'athlete@example.com', 'x', 'Ath', 'Lete', ${now}),
    (1002, 'coach@example.com', 'x', 'Co', 'Ach', ${now})`,
  // The coach signed up through the deleted user's partner invitation link
  `UPDATE "user" SET referred_by_id = 1001 WHERE user_id = 1002`,
  `UPDATE "user" SET referral_code = 'athlete-code' WHERE user_id = 1001`,
  `INSERT INTO athlete (athlete_id, user_id, updated_at) VALUES (2001, 1001, ${now}), (2002, 1002, ${now})`,
  `INSERT INTO athlete_settings (athlete_id, updated_at) VALUES (2001, ${now})`,
  `INSERT INTO athlete_metric (type, date, value, athlete_id, updated_at) VALUES ('WEIGHT', '2026-01-01', 70, 2001, ${now})`,
  `INSERT INTO sleep_night (athlete_id, date, source, start_at, end_at, utc_offset_minutes, heart_rate, hr_min, updated_at) VALUES (2001, '2026-01-01', 'GARMIN', '2025-12-31 22:30:00', '2026-01-01 06:10:00', 60, '[[0,58],[60,54]]', 54, ${now})`,
  `INSERT INTO athlete_availability (day_of_week, start_time, end_time, athlete_id, updated_at) VALUES (1, '07:00', '08:00', 2001, ${now})`,
  `INSERT INTO training_zone (training_zone_id, name, description, index, type, color, athlete_id, updated_at) VALUES (2201, 'Z1', 'Easy', 1, 'HEARTRATE', '#000', 2001, ${now})`,
  `INSERT INTO training_zone_value (min, max, training_zone_id, updated_at) VALUES (100, 130, 2201, ${now})`,
  `INSERT INTO equipment (equipment_id, name, type, athlete_id, updated_at) VALUES (2101, 'Shoes', 'SHOE', 2001, ${now})`,
  `INSERT INTO provider_account (provider, access_token, athlete_id, updated_at) VALUES ('GARMIN', 'token', 2001, ${now})`,
  `INSERT INTO provider_skipped_import (provider_account_id, external_id, sport) SELECT provider_account_id, 'skipped-walk', 'WALK' FROM provider_account WHERE athlete_id = 2001`,
  `INSERT INTO athlete_injury (location, pain_score, context, status, athlete_id, updated_at) VALUES ('knee', 0.3, 'ctx', 'STABLE', 2001, ${now})`,
  // Menstrual tracking of both, each sharing with the other as their coach
  `INSERT INTO menstrual_settings (athlete_id, enabled_at, hormonal_contraception, updated_at) VALUES (2001, ${now}, false, ${now}), (2002, ${now}, NULL, ${now})`,
  `INSERT INTO menstrual_period (athlete_id, start_date, end_date, updated_at) VALUES (2001, '2026-01-02', '2026-01-06', ${now}), (2002, '2026-01-12', NULL, ${now})`,
  `INSERT INTO menstrual_day_log (athlete_id, date, flow, updated_at) VALUES (2001, '2026-01-02', 'HEAVY', ${now}), (2002, '2026-01-12', 'LIGHT', ${now})`,
  `INSERT INTO menstrual_day_symptom (menstrual_day_log_id, symptom, severity) SELECT menstrual_day_log_id, CASE athlete_id WHEN 2001 THEN 'CRAMPS' ELSE 'HEADACHE' END, 2 FROM menstrual_day_log`,
  `INSERT INTO menstrual_share (athlete_id, coach_user_id) VALUES (2001, 1002), (2002, 1001)`,
  // Both let the other's AI assistants use their data
  `INSERT INTO mcp_coach_access (athlete_id, coach_user_id) VALUES (2001, 1002), (2002, 1001)`,

  // Coaching relationships and invitations, in both directions
  `INSERT INTO coach_athlete (user_id, athlete_id, updated_at) VALUES (1002, 2001, ${now}), (1001, 2002, ${now})`,
  `INSERT INTO coach_invitation (email, coach_user_id, athlete_user_id, updated_at) VALUES ('athlete@example.com', 1002, 1001, ${now}), ('coach@example.com', 1001, 1002, ${now})`,
  `INSERT INTO athlete_invitation (email, user_id, updated_at) VALUES ('friend@example.com', 1001, ${now})`,
  // Automatic alerts, the deleted user as athlete and as coach
  `INSERT INTO coach_monitoring_episode (metric_key, level, started_on, coach_user_id, athlete_id, updated_at) VALUES ('HRV_LAST_NIGHT_AVG', 'ALERT', '2026-01-01', 1002, 2001, ${now}), ('HR_REST', 'ALERT', '2026-01-01', 1001, 2002, ${now})`,
  `INSERT INTO coach_monitoring_check (coach_user_id, athlete_id) VALUES (1002, 2001), (1001, 2002)`,
  // Measures each defined as a coach, with values of the other's athlete;
  // the athlete typed the coach's one in themselves
  `INSERT INTO custom_metric (custom_metric_id, name, coach_user_id, updated_at) VALUES (2601, 'Grip', 1002, ${now}), (2602, 'Jump', 1001, ${now})`,
  `INSERT INTO custom_metric_value (date, value, custom_metric_id, athlete_id, entered_by_user_id, updated_at) VALUES ('2026-01-01', 40, 2601, 2001, 1001, ${now}), ('2026-01-01', 30, 2602, 2002, 1001, ${now})`,
  `INSERT INTO metric_batch (metric_batch_id, coach_user_id, date) VALUES (2701, 1002, '2026-01-01'), (2702, 1001, '2026-01-01')`,
  `INSERT INTO metric_batch_entry (metric_batch_id, athlete_id, key, value) VALUES (2701, 2001, 'WEIGHT', 60), (2702, 2002, 'WEIGHT', 70)`,

  // A demo athlete the deleted user added from their coach dashboard
  `INSERT INTO "user" (user_id, email, password, first_name, last_name, demo_owner_id, updated_at) VALUES (1009, 'demo-fixture@demo.invalid', '', 'Alex', '(demo)', 1001, ${now})`,
  `INSERT INTO athlete (athlete_id, user_id, updated_at) VALUES (2009, 1009, ${now})`,
  `INSERT INTO coach_athlete (user_id, athlete_id, updated_at) VALUES (1001, 2009, ${now})`,
  `INSERT INTO event (event_id, start_date, end_date, name, type, athlete_id, updated_at) VALUES (3997, '2026-01-07', '2026-01-07', 'Demo run', 'TRAINING', 2009, ${now})`,
  `INSERT INTO event_training (event_training_id, event_id, sport) VALUES (3197, 3997, 'RUNNING')`,
  `INSERT INTO token (token, user_id, type, updated_at) VALUES ('reset', 1001, 'PASSWORD_RESET', ${now})`,
  `INSERT INTO subscription (plan, user_id, updated_at) VALUES ('SUPPORTER', 1001, ${now})`,
  `INSERT INTO supporter_payment (stripe_checkout_session_id, stripe_payment_intent_id, amount_cents, currency, months, user_id) VALUES ('cs_deleted', 'pi_deleted', 5000, 'eur', 12, 1001)`,

  // A library plan, applied to the athlete: plan, cycle and week
  `INSERT INTO training_plan_template (training_plan_template_id, name, weeks, content, user_id, updated_at) VALUES (3900, 'Library plan', 1, '{"cycles":[]}', 1001, ${now})`,
  `INSERT INTO training_plan (training_plan_id, name, goal, start_date, end_date, athlete_id, template_id, anchor, updated_at) VALUES (3901, 'Plan', 'Marathon', '2026-01-01', '2026-06-01', 2001, 3900, 'START', ${now})`,
  `INSERT INTO cycle (cycle_id, name, start_date, end_date, athlete_id, training_plan_id, updated_at) VALUES (3902, 'Base', '2026-01-01', '2026-02-01', 2001, 3901, ${now})`,
  `INSERT INTO training_week (training_week_id, week_number, start_date, end_date, cycle_id, updated_at) VALUES (3903, 1, '2026-01-05', '2026-01-12', 3902, ${now})`,

  // Planned training with a structured workout exported to a watch
  `INSERT INTO event (event_id, start_date, end_date, name, type, athlete_id, training_week_id, training_plan_id, updated_at) VALUES (3001, '2026-01-06', '2026-01-06', 'Intervals', 'TRAINING', 2001, 3903, 3901, ${now})`,
  `INSERT INTO event_training (event_training_id, event_id, sport) VALUES (3101, 3001, 'RUNNING')`,
  `INSERT INTO training_route (name, distance, elevation_gain, points, recorded_at, event_training_id, updated_at) VALUES ('River loop', 10000, 100, '[[51.05, 13.73, 110], [51.06, 13.74, null]]', '2025-12-01', 3101, ${now})`,
  `INSERT INTO workout (workout_id, event_training_id, updated_at) VALUES (3201, 3101, ${now})`,
  `INSERT INTO workout_step (workout_step_id, workout_id, order_index, step_type, duration_type, updated_at) VALUES (3301, 3201, 0, 'WARMUP', 'TIME', ${now}), (3302, 3201, 1, 'REPEAT', 'OPEN', ${now})`,
  `INSERT INTO workout_repeat (workout_repeat_id, repetitions, step_id, updated_at) VALUES (3401, 5, 3302, ${now})`,
  `INSERT INTO workout_step (workout_step_id, repeat_parent_id, order_index, step_type, duration_type, updated_at) VALUES (3303, 3401, 0, 'INTERVAL_ACTIVE', 'TIME', ${now})`,
  `INSERT INTO workout_step_target (target_type, step_id, updated_at) VALUES ('HEARTRATE', 3303, ${now})`,
  `INSERT INTO provider_workout_export (athlete_id, provider, workout_id, planned_date, content_hash, updated_at) VALUES (2001, 'GARMIN', 3201, '2026-01-06', 'hash', ${now})`,

  // Completed activity and everything computed from it
  `INSERT INTO event (event_id, start_date, end_date, name, type, athlete_id, updated_at) VALUES (3002, '2026-01-06', '2026-01-06', 'Run', 'ACTIVITY', 2001, ${now})`,
  `INSERT INTO event_activity (event_activity_id, event_id, equipment_id, distance, elevation_gain, external_id, average_speed, max_speed, moving_time, sport) VALUES (3501, 3002, 2101, 10000, 100, 'garmin-1', 3, 5, 3300, 'RUNNING')`,
  `INSERT INTO activity_file (key, format, size, sha256, event_activity_id) VALUES ('activity-files/run', 'FIT', 100, 'fixture-sha256', 3501)`,
  `INSERT INTO activity_tiles (event_activity_id, tiles, track) VALUES (3501, ARRAY[1], '_p~iF~ps|U')`,
  `INSERT INTO event_activity_equipment (event_activity_id, equipment_id) VALUES (3501, 2101)`,
  `UPDATE event_training SET related_activity_id = 3501 WHERE event_training_id = 3101`,
  `INSERT INTO event_activity_normalization (event_activity_normalization_id, event_activity_id, updated_at) VALUES (3601, 3501, ${now})`,
  `INSERT INTO event_activity_normalization_factor (factor, time_seconds, percent, event_activity_normalization_id, updated_at) VALUES ('SLOPE', 10, 0.1, 3601, ${now})`,
  `INSERT INTO event_activity_weather (samples, event_activity_id, updated_at) VALUES ('[]', 3501, ${now})`,
  `INSERT INTO record (distance, date, athlete_id, event_activity_id, type, value, updated_at) VALUES (1000, '2026-01-06', 2001, 3501, 'SPEED', 4, ${now}), (5000, '2026-01-06', 2001, NULL, 'SPEED', 3.5, ${now})`,
  `INSERT INTO record_exclusion (event_activity_id, type, distance) VALUES (3501, 'SPEED', 42195)`,
  `INSERT INTO activity_feedback_question (question_text, event_activity_id, updated_at) VALUES ('How was it?', 3501, ${now})`,
  `INSERT INTO activity_feedback_embedding (text_content, embedding, event_activity_id, updated_at) VALUES ('felt good', array_fill(0, ARRAY[1536])::vector, 3501, ${now})`,
  `INSERT INTO activity_segment (segment_type, order_index, start_time_seconds, end_time_seconds, event_activity_id, updated_at) VALUES ('LAP', 0, 0, 300, 3501, ${now})`,
  `UPDATE athlete_injury SET source_activity_id = 3501 WHERE athlete_id = 2001`,
  `INSERT INTO training_load_calculation (training_load_calculation_id, type, athlete_id, updated_at) VALUES (3701, 'TRIMP', 2001, ${now})`,
  `INSERT INTO training_load_entry (date, value, calculation_id, activity_id, updated_at) VALUES ('2026-01-06', 80, 3701, 3501, ${now})`,

  // Personal API credentials/receipts are owned by each athlete and cascade.
  `INSERT INTO garmin_personal_connection (id, athlete_id, encrypted_credentials, updated_at) VALUES (8001, 2001, 'fixture-encrypted-personal-key', ${now}), (8002, 2002, 'coach-encrypted-personal-key', ${now})`,
  `INSERT INTO garmin_personal_item (connection_id, external_id, event_activity_id) VALUES (8001, 'personal-activity', 3501), (8002, 'coach-personal-activity', NULL)`,
  `INSERT INTO garmin_personal_import_incident (connection_id, external_id, name, window_start, window_end, stage, reason) VALUES (8001, 'personal-activity', 'Run', '2026-01-01', '2026-01-02', 'import', 'invalid_response')`,
  `INSERT INTO garmin_personal_metric_day (connection_id, date, batch_id, version, queued_at, updated_at) VALUES (8001, '2026-01-01', 'fixture-health-batch', 1, ${now}, ${now}), (8002, '2026-01-01', 'coach-health-batch', 1, ${now}, ${now})`,

  // Competition and note
  `INSERT INTO event (event_id, start_date, end_date, name, type, athlete_id, updated_at) VALUES (3003, '2026-05-01', '2026-05-01', 'Race', 'COMPETITION', 2001, ${now}), (3004, '2026-01-07', '2026-01-07', 'Note', 'NOTE', 2001, ${now})`,
  `INSERT INTO event_competition (event_id, sport, related_activity_id) VALUES (3003, 'RUNNING', 3501)`,
  `INSERT INTO event_note (event_id) VALUES (3004)`,

  // Questionnaires. The coach's, answered by the athlete: the answers go
  // with the athlete. The athlete's own, as a coach of the other account:
  // the answered occurrence stays theirs, the unanswered one and the
  // questionnaire never placed go.
  `INSERT INTO questionnaire (questionnaire_id, title, coach_user_id, updated_at) VALUES (9101, 'Hooper', 1002, ${now}), (9102, 'Check-in', 1001, ${now}), (9103, 'Draft', 1001, ${now})`,
  `INSERT INTO questionnaire_question (question_id, position, type, label, config, questionnaire_id, updated_at) VALUES
    (9201, 0, 'SCALE', 'Fatigue', '{"min":1,"max":7}', 9101, ${now}),
    (9202, 0, 'LONG_TEXT', 'How was the week?', '{}', 9102, ${now}),
    (9203, 0, 'YES_NO', 'Pain?', '{}', 9103, ${now})`,
  `INSERT INTO event (event_id, start_date, end_date, name, type, athlete_id, updated_at) VALUES
    (3006, '2026-01-08', '2026-01-08', 'Hooper', 'QUESTIONNAIRE', 2001, ${now}),
    (3007, '2026-01-08', '2026-01-08', 'Check-in', 'QUESTIONNAIRE', 2002, ${now}),
    (3008, '2026-01-15', '2026-01-15', 'Check-in', 'QUESTIONNAIRE', 2002, ${now})`,
  `INSERT INTO event_questionnaire (event_questionnaire_id, event_id, questionnaire_id, answered_at, updated_at) VALUES
    (9301, 3006, 9101, ${now}, ${now}),
    (9302, 3007, 9102, ${now}, ${now}),
    (9303, 3008, 9102, NULL, ${now})`,
  `INSERT INTO questionnaire_answer (event_questionnaire_id, question_id, value_number, value_text, updated_at) VALUES
    (9301, 9201, 4, NULL, ${now}),
    (9302, 9202, NULL, 'Good week', ${now})`,

  // Templates: a template is a copy of an event with no athlete
  `INSERT INTO event_template_folder (event_template_folder_id, name, user_id, updated_at) VALUES (4001, 'Folder', 1001, ${now})`,
  `INSERT INTO event (event_id, start_date, end_date, name, type, updated_at) VALUES (3005, '2026-01-06', '2026-01-06', 'Template', 'TRAINING', ${now})`,
  `INSERT INTO event_training (event_training_id, event_id, sport) VALUES (3102, 3005, 'RUNNING')`,
  `INSERT INTO workout (workout_id, event_training_id, updated_at) VALUES (3202, 3102, ${now})`,
  `INSERT INTO event_template (event_id, user_id, folder_id, updated_at) VALUES (3005, 1001, 4001, ${now})`,

  // Messages with the coach, about the activity and in a direct thread
  `INSERT INTO message_thread (message_thread_id, event_activity_id, updated_at) VALUES (3801, 3501, ${now}), (3802, NULL, ${now})`,
  `INSERT INTO message_thread_participant (message_thread_id, user_id, updated_at) VALUES (3801, 1001, ${now}), (3801, 1002, ${now}), (3802, 1001, ${now}), (3802, 1002, ${now})`,
  `INSERT INTO message (message_id, content, message_thread_id, sender_id, updated_at) VALUES (5001, 'Nice run', 3802, 1002, ${now}), (5002, 'Thanks', 3802, 1001, ${now})`,
  `INSERT INTO message_read_receipt (message_id, user_id) VALUES (5001, 1001), (5002, 1002)`,

  // The coach's notice about the activity and their alert preferences: both
  // hold the athlete's data, so they go with the account
  `INSERT INTO activity_chat_notice (coach_user_id, delivery_key, kind, event_name, rpe, event_id) VALUES (1002, 'RPE:fixture', 'RPE', 'Run', 6, 3002)`,
  `INSERT INTO coach_activity_alert_settings (coach_user_id, athlete_id) VALUES (1002, 2001)`,

  // Private coach notes: the coach's about the athlete go with the athlete,
  // the coach's general one stays, and the athlete's own notes go with them
  `INSERT INTO coach_note (coach_note_id, title, content, coach_user_id, athlete_id, updated_at) VALUES
    (9001, 'Knee', 'Watch the left knee', 1002, 2001, ${now}),
    (9002, 'Drills', 'https://video.example/drills', 1002, NULL, ${now}),
    (9003, 'Coach', 'About my coach', 1001, 2002, ${now}),
    (9004, 'Mine', 'General', 1001, NULL, ${now})`,
  `INSERT INTO coach_notebook (coach_user_id, content, updated_at) VALUES (1001, 'Mine', ${now}), (1002, 'Coach', ${now})`,
  // Images: the athlete's in a note and in the conversation, the coach's in
  // the conversation
  `INSERT INTO stored_file (stored_file_id, key, content_type, size, purpose, owner_user_id, message_thread_id) VALUES
    ('00000000-0000-4000-8000-000000000001', 'images/00000000-0000-4000-8000-000000000001', 'image/jpeg', 100, 'COACH_NOTE', 1001, NULL),
    ('00000000-0000-4000-8000-000000000002', 'images/00000000-0000-4000-8000-000000000002', 'image/jpeg', 100, 'MESSAGE', 1001, 3802),
    ('00000000-0000-4000-8000-000000000003', 'images/00000000-0000-4000-8000-000000000003', 'image/jpeg', 100, 'MESSAGE', 1002, 3802)`,

  // AI provider keys and model choices (the coach keeps theirs)
  `INSERT INTO ai_credential (ai_credential_id, provider, label, encrypted_api_key, api_key_hint, user_id, updated_at) VALUES (7001, 'openai', 'OpenAI', 'v1:a:b:c', '••••1234', 1001, ${now}), (7002, 'anthropic', 'Anthropic', 'v1:a:b:c', '••••5678', 1002, ${now})`,
  `INSERT INTO ai_model_preference (task, model_id, user_id, ai_credential_id, updated_at) VALUES ('DEFAULT', 'gpt-5.1', 1001, 7001, ${now}), ('DEFAULT', 'claude-sonnet-4-5', 1002, 7002, ${now})`,
  `INSERT INTO ai_custom_instruction (task, instructions, user_id, updated_at) VALUES ('EVENT_GENERATION', 'Warm up in zone 1', 1001, ${now}), ('ACTIVITY_SUMMARY', 'Comment on the cadence', 1002, ${now})`,
  `INSERT INTO ai_insight (kind, status, subject_key, result, user_id, athlete_id, updated_at) VALUES ('WEEKLY_REVIEW', 'READY', 'week:2026-12-07', '{"headline":"A steady week"}', 1001, 2001, ${now}), ('WEEKLY_REVIEW', 'READY', 'week:2026-12-07', '{"headline":"A big week"}', 1002, 2002, ${now})`,

  // AI agents connected through MCP: an OAuth client both users approved,
  // and a personal token. The client and the coach's access must survive.
  // And a phone of each, which sends Apple Health data.
  `INSERT INTO oauth_client (client_id, name, redirect_uris, updated_at) VALUES ('client-1', 'Agent', '{https://agent.example/callback}', ${now})`,
  `INSERT INTO mcp_grant (mcp_grant_id, kind, name, scopes, token_hash, user_id, client_id, updated_at) VALUES (7101, 'OAUTH', 'Agent', '{read,write}', NULL, 1001, 'client-1', ${now}), (7102, 'PERSONAL_TOKEN', 'Script', '{read}', 'hash-1', 1001, NULL, ${now}), (7103, 'OAUTH', 'Agent', '{read}', NULL, 1002, 'client-1', ${now})`,
  `INSERT INTO mcp_grant (mcp_grant_id, kind, name, scopes, device_id, expires_at, user_id, updated_at) VALUES (7104, 'DEVICE', 'iPhone', '{health:write}', '00000000-0000-4000-8000-000000007104', now(), 1001, ${now}), (7105, 'DEVICE', 'iPhone', '{health:write}', '00000000-0000-4000-8000-000000007105', now(), 1002, ${now})`,
  `INSERT INTO mcp_token (token_hash, type, expires_at, grant_id) VALUES ('access-1', 'ACCESS', now(), 7101), ('access-2', 'ACCESS', now(), 7103)`,
  `INSERT INTO mcp_token (token_hash, type, resource, expires_at, grant_id) VALUES ('device-1', 'ACCESS', 'HEALTH_IMPORT', now(), 7104), ('device-2', 'ACCESS', 'HEALTH_IMPORT', now(), 7105)`,
  `INSERT INTO lifecycle_email (kind, ref, user_id) VALUES ('CONNECT_REMINDER', '', 1001), ('MONTHLY_RECAP', '2026-10', 1001), ('MONTHLY_RECAP', '2026-10', 1002)`,
  `INSERT INTO coach_search_request (sport, goal, language, format, budget, user_id, updated_at) VALUES ('RUNNING', 'First marathon', 'fr', 'REMOTE', 'UNKNOWN', 1001, ${now})`,
  `INSERT INTO custom_exercise (name, user_id, updated_at) VALUES ('Pistol squat', 1001, ${now}), ('Pistol squat', 1002, ${now})`,
  `INSERT INTO workout_block (name, sport, steps, user_id, updated_at) VALUES ('My warm-up', 'RUNNING', '[]', 1001, ${now}), ('My warm-up', 'RUNNING', '[]', 1002, ${now})`,
  `INSERT INTO coach_route (name, sport, distance, elevation_gain, points, user_id, updated_at) VALUES ('Heath loop', 'GRAVEL_RIDE', 8000, 60, '[[51.05, 13.73, 110], [51.06, 13.74, null]]', 1001, ${now}), ('Heath loop', NULL, 8000, NULL, '[[51.05, 13.73, null], [51.06, 13.74, null]]', 1002, ${now})`,
  `INSERT INTO oauth_authorization_code (code_hash, redirect_uri, code_challenge, scopes, resource, expires_at, client_id, user_id) VALUES ('code-1', 'https://agent.example/callback', 'x', '{read}', 'https://api.example/mcp', now(), 'client-1', 1001)`,

  // Imports from other platforms: the athlete's own, the coach's into the
  // athlete's calendar (both go with the athlete), and the coach's library
  // import, which stays
  `INSERT INTO migration_import (migration_import_id, source, status, user_id, athlete_id, updated_at) VALUES
    (9501, 'TRAININGPEAKS', 'DONE', 1001, 2001, ${now}),
    (9502, 'TRAININGPEAKS', 'DONE', 1002, 2001, ${now}),
    (9503, 'FILES', 'DONE', 1002, NULL, ${now})`,
  `INSERT INTO migration_item (kind, scope, source, external_id, migration_import_id, event_id) VALUES
    ('EVENT', 'athlete:2001', 'TRAININGPEAKS', 'tp-1', 9502, 3002),
    ('TEMPLATE', 'user:1002', 'FILES', 'hash-1', 9503, NULL)`,

  // AI assistant conversation
  `INSERT INTO agent_thread (thread_id, user_id, updated_at) VALUES (6001, 1001, ${now})`,
  `INSERT INTO agent_message (message_id, role, thread_id, updated_at) VALUES (6101, 'USER', 6001, ${now})`,
  `INSERT INTO agent_message_block (type, "order", content, message_id, updated_at) VALUES ('TEXT', 0, 'hi', 6101, ${now})`,

  // The coach's club session, and the notice that the athlete lacked its
  // zone: the notice goes, the club and session stay the coach's
  `INSERT INTO club (club_id, name, updated_at) VALUES (9601, 'Club', ${now})`,
  `INSERT INTO club_member (club_id, user_id, role, updated_at) VALUES (9601, 1002, 'OWNER', ${now})`,
  `INSERT INTO club_session (club_session_id, title, first_date, start_time, duration_minutes, time_zone, club_id, created_by_id, updated_at) VALUES (9602, 'Track', '2026-01-06', '19:00', 60, 'UTC', 9601, 1002, ${now})`,
  `INSERT INTO club_session_target_notice (club_session_id, athlete_id, state_key) VALUES (9602, 2001, 'HEARTRATE:tempo')`,

  // World: Sparks, items, badges, segment times, days ridden, goals; the
  // coach keeps a badge
  `INSERT INTO world_wallet (user_id, sparks, lifetime, updated_at) VALUES (1001, 120, 400, ${now})`,
  `INSERT INTO world_purchase (user_id, item_id, price) VALUES (1001, 'frame:climber', 4000)`,
  `INSERT INTO world_badge (user_id, route_id) VALUES (1001, 'harbour'), (1002, 'harbour')`,
  `INSERT INTO world_effort (user_id, segment_id, time_ms, avg_power_w) VALUES (1001, 'sprint:seafront-east:f:0', 31200, 640)`,
  `INSERT INTO world_ride_day (user_id, day, riding_s, distance_m, ascent_m, updated_at) VALUES (1001, '2026-11-18', 3600, 30000, 400, ${now})`,
  `INSERT INTO world_goal (user_id, goal_id, sparks) VALUES (1001, '151:days:3', 250)`,
];
