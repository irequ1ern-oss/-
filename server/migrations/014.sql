CREATE INDEX IF NOT EXISTS idx_attendance_user_date
ON entries(user_id, json_extract(body, '$.date')) WHERE kind='attendance';
