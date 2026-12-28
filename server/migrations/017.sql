CREATE TABLE room_details (
    message_id INTEGER PRIMARY KEY REFERENCES room_messages(id) ON DELETE CASCADE,
    edited TEXT,
    announcement INTEGER NOT NULL DEFAULT 0,
    options TEXT,
    lesson_day TEXT,
    lesson_start TEXT,
    lesson_title TEXT,
    subject TEXT
);
CREATE INDEX room_lesson ON room_details(lesson_day,lesson_start,message_id);
CREATE INDEX room_announcements ON room_details(message_id) WHERE announcement=1;
WITH RECURSIVE tree(mid,day,start,title) AS (
    SELECT message_id, day, start, title FROM room_cards WHERE topic='lesson'
    UNION ALL
    SELECT m.id,t.day,t.start,t.title FROM room_messages m
    JOIN tree t ON t.mid=m.reply
    WHERE NOT EXISTS (SELECT 1 FROM room_cards c WHERE c.message_id=m.id AND c.topic='lesson')
)
INSERT INTO room_details(message_id,lesson_day,lesson_start,lesson_title)
SELECT mid,day,start,title FROM tree;
CREATE TABLE room_votes (
    message_id INTEGER NOT NULL REFERENCES room_details(message_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    choice INTEGER NOT NULL,
    PRIMARY KEY (message_id,user_id)
);
CREATE TABLE room_files (
    message_id INTEGER PRIMARY KEY REFERENCES room_messages(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    content BLOB NOT NULL
);
CREATE TABLE room_edit_clock (version INTEGER NOT NULL);
INSERT INTO room_edit_clock VALUES(0);
