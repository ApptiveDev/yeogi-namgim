CREATE TABLE app.user_blocks (
    id UUID PRIMARY KEY,
    blocker_id UUID NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
    blocked_id UUID NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
    -- 차단 당시 이름이 공개된 친구일 때만 저장한다. 익명 작성자는 NULL이다.
    blocked_nickname VARCHAR(20),
    anonymous_number INTEGER NOT NULL CHECK (anonymous_number BETWEEN 1000 AND 9999),
    created_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT uq_user_blocks UNIQUE (blocker_id, blocked_id),
    CONSTRAINT chk_user_block_not_self CHECK (blocker_id <> blocked_id)
);

CREATE INDEX idx_user_blocks_blocked ON app.user_blocks (blocked_id, blocker_id);

CREATE TABLE app.note_reports (
    id UUID PRIMARY KEY,
    note_id UUID NOT NULL REFERENCES app.notes(id) ON DELETE CASCADE,
    reporter_id UUID REFERENCES app.users(id) ON DELETE SET NULL,
    reason VARCHAR(20) NOT NULL CHECK (reason IN ('ABUSE', 'SEXUAL', 'PRIVACY', 'SPAM', 'OTHER')),
    description VARCHAR(500),
    status VARCHAR(20) NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED', 'RESOLVED')),
    created_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT uq_note_reports UNIQUE (note_id, reporter_id)
);

CREATE INDEX idx_note_reports_reporter ON app.note_reports (reporter_id);
CREATE INDEX idx_note_reports_received ON app.note_reports (created_at) WHERE status = 'RECEIVED';
