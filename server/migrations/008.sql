ALTER TABLE users ADD COLUMN attendance_from TEXT;
ALTER TABLE users ADD COLUMN attendance_next TEXT;
ALTER TABLE entries ADD COLUMN automatic INTEGER NOT NULL DEFAULT 0;

ALTER TABLE entries ADD COLUMN previous_automatic INTEGER NOT NULL DEFAULT 0;

-- The creator owns the registration event. Look up the latest lifecycle
-- event because SQLite can reuse a deleted account's numeric id.
UPDATE users SET attendance_from = COALESCE(
    (SELECT CASE WHEN action='account.created' THEN date(at,'+3 hours') END
     FROM audit WHERE action IN ('account.created','account.removed')
       AND json_extract(detail,'$.account_id')=users.id ORDER BY id DESC LIMIT 1),
    (SELECT MIN(date(at,'+3 hours')) FROM audit WHERE user_id=users.id),
    date('now','+3 hours')
);
UPDATE users SET attendance_next=attendance_from;
