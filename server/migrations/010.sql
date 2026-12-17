CREATE TABLE room_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nonce TEXT NOT NULL,
    posted TEXT NOT NULL,
    body TEXT NOT NULL,
    reply INTEGER REFERENCES room_messages(id) ON DELETE SET NULL,
    bot_for INTEGER UNIQUE REFERENCES room_messages(id) ON DELETE CASCADE,
    ai_state INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, nonce)
);
CREATE INDEX room_replies ON room_messages(reply);
CREATE TABLE room_reads (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    last_id INTEGER NOT NULL
);
CREATE INDEX room_pending ON room_messages(ai_state) WHERE ai_state>0;
CREATE TABLE room_memory (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),
    through_id INTEGER NOT NULL,
    summary TEXT NOT NULL
);
