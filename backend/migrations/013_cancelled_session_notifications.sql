-- Migration: 013_cancelled_session_notifications.sql
-- Purpose: Add cancelled session notifications automation and update trial notification description
-- Created: 2026-02-02

-- Insert cancelled session notifications automation setting
INSERT INTO automation_settings (id, name, description, is_enabled, config)
VALUES (
  'cancelled_session_notifications',
  'התראות ביטול שיעורים',
  'התראה כאשר שיעור מבוטל - נשלחת לכל הנרשמים לשיעור',
  true,
  '{"check_interval_minutes": 10, "notify_registered_users": true}'
)
ON CONFLICT (id) DO NOTHING;

-- Add cancelled_session_notifications to admin recipients event types
UPDATE notification_admin_recipients
SET event_types = array_append(event_types, 'cancelled_session_notifications')
WHERE NOT ('cancelled_session_notifications' = ANY(event_types));

-- Update trial notifications description to match new behavior
UPDATE automation_settings
SET description = 'תזכורת אישית לפני אימון ניסיון - בערב לפני אימון בוקר, או בבוקר לפני אימון ערב'
WHERE id = 'trial_notifications';
