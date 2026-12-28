CREATE TABLE notice_settings(
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    body TEXT NOT NULL,
    schedule_cursor INTEGER NOT NULL
);
ALTER TABLE notices ADD COLUMN target_day TEXT;
ALTER TABLE notices ADD COLUMN valid_until INTEGER;
ALTER TABLE push_devices ADD COLUMN session_token TEXT REFERENCES sessions(token) ON DELETE CASCADE;
CREATE INDEX push_sessions ON push_devices(session_token);
CREATE INDEX push_ready ON push_queue(available);
CREATE INDEX notices_inbox ON notices(user_id, id DESC);
