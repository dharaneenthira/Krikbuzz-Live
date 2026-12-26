-- Additive migration for Phase 5: Prediction System & Leaderboard
ALTER TABLE predictions
  ADD COLUMN IF NOT EXISTS innings INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS over_number INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bucket VARCHAR(10),
  ADD COLUMN IF NOT EXISTS actual_runs INTEGER,
  ADD COLUMN IF NOT EXISTS points INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'locked', 'scored')),
  ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS scored_at TIMESTAMPTZ;

-- Drop old unique constraint on (match_id, user_id, target_seq) if it exists
ALTER TABLE predictions
  DROP CONSTRAINT IF EXISTS predictions_match_id_user_id_target_seq_key;

-- Make legacy columns optional so new prediction inserts don't require them
ALTER TABLE predictions
  ALTER COLUMN target_seq DROP NOT NULL,
  ALTER COLUMN predicted_outcome DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'predictions_user_match_innings_over_key'
  ) THEN
    ALTER TABLE predictions
      ADD CONSTRAINT predictions_user_match_innings_over_key
      UNIQUE (user_id, match_id, innings, over_number);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_predictions_match_innings_over_status
  ON predictions (match_id, innings, over_number, status);
