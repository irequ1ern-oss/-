CREATE TABLE shift_photos(
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'shift_log' CHECK(kind='shift_log'),
    day TEXT NOT NULL,
    jpeg BLOB NOT NULL CHECK(length(jpeg) BETWEEN 1 AND 480000),
    PRIMARY KEY (user_id,day),
    FOREIGN KEY(user_id,kind,day) REFERENCES entries(user_id,kind,id) ON DELETE CASCADE
);
