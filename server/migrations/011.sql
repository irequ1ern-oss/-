CREATE TABLE profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    nickname TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL
);
CREATE TABLE profile_photos (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    token TEXT UNIQUE NOT NULL,
    png BLOB NOT NULL
);
CREATE TABLE room_reactions (
    message_id INTEGER NOT NULL REFERENCES room_messages(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id)
);
CREATE TABLE room_revision (version INTEGER NOT NULL);
INSERT INTO room_revision VALUES(0);
