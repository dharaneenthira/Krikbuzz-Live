export const ALLOWED_BUCKETS = ['0-5', '6-10', '11+'];

const BUCKET_INDEX = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function calculatePredictionPoints(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  if (predictedBucket === actualBucket) return 10;

  const predIdx = BUCKET_INDEX[predictedBucket];
  const actualIdx = BUCKET_INDEX[actualBucket];
  if (predIdx === undefined || actualIdx === undefined) return 0;

  return Math.abs(predIdx - actualIdx) === 1 ? 3 : 0;
}

export async function lockPredictionsForOver(client, matchId, innings, overNumber, cycle = 1) {
  const { rows } = await client.query(
    `UPDATE predictions
     SET status = 'locked',
         locked_at = COALESCE(locked_at, NOW())
     WHERE match_id = $1
       AND cycle = $4
       AND innings = $2
       AND over_number = $3
       AND status = 'pending'
     RETURNING id, user_id, innings, over_number, bucket, status, locked_at`,
    [matchId, innings, overNumber, cycle]
  );
  return rows;
}

export async function scorePredictionsForOver(client, matchId, innings, overNumber, cycle = 1) {
  const { rows: predRows } = await client.query(
    `SELECT id, user_id, bucket
     FROM predictions
     WHERE match_id = $1
       AND cycle = $4
       AND innings = $2
       AND over_number = $3
       AND status IN ('pending', 'locked')
     FOR UPDATE`,
    [matchId, innings, overNumber, cycle]
  );

  if (predRows.length === 0) {
    return [];
  }

  const { rows: runRows } = await client.query(
    `SELECT COALESCE(SUM(total_runs), 0)::INTEGER AS actual_runs
     FROM deliveries
     WHERE match_id = $1
       AND cycle = $4
       AND innings = $2
       AND over_number = $3`,
    [matchId, innings, overNumber, cycle]
  );

  const actualRuns = runRows[0]?.actual_runs ?? 0;
  const scored = [];

  for (const pred of predRows) {
    const points = calculatePredictionPoints(pred.bucket, actualRuns);
    const { rows: updated } = await client.query(
      `UPDATE predictions
       SET actual_runs = $1,
           points = $2,
           status = 'scored',
           locked_at = COALESCE(locked_at, NOW()),
           scored_at = NOW()
       WHERE id = $3
       RETURNING id, user_id, match_id, innings, over_number, bucket, actual_runs, points, status, scored_at`,
      [actualRuns, points, pred.id]
    );
    if (updated[0]) {
      scored.push(updated[0]);
    }
  }

  return scored;
}
