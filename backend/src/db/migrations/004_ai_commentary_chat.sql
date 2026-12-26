-- Additive migration for Phase 6: AI Commentary & Fan Chat
CREATE TABLE IF NOT EXISTS commentary (
  id SERIAL PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  delivery_seq INTEGER NOT NULL,
  commentary TEXT NOT NULL,
  provider VARCHAR(50) NOT NULL DEFAULT 'gemini',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(match_id, delivery_seq)
);

CREATE INDEX IF NOT EXISTS idx_commentary_match_seq ON commentary(match_id, delivery_seq DESC);

ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS text TEXT,
  ADD COLUMN IF NOT EXISTS moderation_status VARCHAR(20) NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS moderation_reason TEXT;

-- Backfill text from legacy message column if needed
UPDATE chat_messages SET text = message WHERE text IS NULL AND message IS NOT NULL;
