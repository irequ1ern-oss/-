CREATE TABLE schedule_history (
    id INTEGER PRIMARY KEY,
    day TEXT NOT NULL,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at TEXT NOT NULL,
    move_id TEXT,
    detail TEXT NOT NULL
);
CREATE INDEX schedule_history_day ON schedule_history(day,id DESC);
CREATE INDEX schedule_history_move ON schedule_history(move_id) WHERE move_id IS NOT NULL;
INSERT INTO schedule_history(day,author_id,at,detail)
SELECT json_extract(detail,'$.day'),user_id,at,detail FROM audit WHERE action='calendar' ORDER BY id;
