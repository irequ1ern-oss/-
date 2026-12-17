CREATE TABLE leaderboard_sharing (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK(category IN ('journal','absences','grades','tasks')),
    PRIMARY KEY (user_id, category)
);
