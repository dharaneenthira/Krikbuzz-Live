-- Additive migration for Phase 7: Match Cycle scoping
ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS cycle INTEGER NOT NULL DEFAULT 1;

ALTER TABLE deliveries
  ADD COLUMN IF NOT EXISTS cycle INTEGER NOT NULL DEFAULT 1;

ALTER TABLE predictions
  ADD COLUMN IF NOT EXISTS cycle INTEGER NOT NULL DEFAULT 1;

ALTER TABLE predictions
  DROP CONSTRAINT IF EXISTS predictions_user_match_innings_over_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'predictions_user_match_cycle_innings_over_key'
  ) THEN
    ALTER TABLE predictions
      ADD CONSTRAINT predictions_user_match_cycle_innings_over_key
      UNIQUE (user_id, match_id, cycle, innings, over_number);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_deliveries_match_cycle_innings_over
  ON deliveries (match_id, cycle, innings, over_number);
