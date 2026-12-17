CREATE TABLE achievements (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    badge TEXT NOT NULL,
    earned TEXT NOT NULL,
    subject TEXT,
    PRIMARY KEY (user_id, badge)
);
