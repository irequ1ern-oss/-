CREATE TABLE room_cards (
    message_id INTEGER PRIMARY KEY REFERENCES room_messages(id) ON DELETE CASCADE,
    topic TEXT NOT NULL CHECK(topic IN ('lesson','assignment','question')),
    day TEXT,
    start TEXT,
    title TEXT,
    room TEXT,
    solved INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX room_topics ON room_cards(topic,message_id);
CREATE TABLE room_saves (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id INTEGER NOT NULL REFERENCES room_messages(id) ON DELETE CASCADE,
    UNIQUE(user_id,message_id)
);
CREATE INDEX room_saved_message ON room_saves(message_id);
CREATE TABLE room_pin (
    single INTEGER PRIMARY KEY CHECK(single=1),
    message_id INTEGER NOT NULL REFERENCES room_messages(id) ON DELETE CASCADE
);
CREATE TABLE profile_covers (
    user_id INTEGER PRIMARY KEY REFERENCES profiles(user_id) ON DELETE CASCADE,
    cover TEXT NOT NULL CHECK(cover IN ('twilight','aurora','dawn'))
);
