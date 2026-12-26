import { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Loader2, Lock, Target, Trophy } from 'lucide-react';
import {
  fetchMatchLeaderboard,
  fetchMyPredictions,
  submitPrediction,
} from '../services/predictions';

const BUCKETS = ['0-5', '6-10', '11+'];

export default function PredictionPanel({ match, refreshTrigger }) {
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [predictions, setPredictions] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  const currentOver = match ? Math.floor((match.legalBalls || 0) / 6) : 0;
  const targetOver = Math.min(19, currentOver + 1);
  const targetInnings = match?.innings || 1;

  const alreadyPredicted = predictions.some(
    (p) => p.innings === targetInnings && p.over_number === targetOver
  );

  const loadData = useCallback(async () => {
    if (!match?.id) return;
    try {
      const [myPreds, board] = await Promise.all([
        fetchMyPredictions(match.id),
        fetchMatchLeaderboard(match.id),
      ]);
      setPredictions(myPreds);
      setLeaderboard(board);
    } catch {
      // Ignore transient fetch errors
    }
  }, [match?.id]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTrigger]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!match?.id || alreadyPredicted) return;

    setSubmitting(true);
    setFeedback({ type: '', message: '' });
    try {
      await submitPrediction(match.id, {
        innings: targetInnings,
        over: targetOver,
        bucket: selectedBucket,
      });
      setFeedback({
        type: 'success',
        message: `Prediction (${selectedBucket} runs) locked in for Over ${targetOver + 1}!`,
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Prediction Card */}
      <section className="bg-navy-900 border border-navy-700 rounded-2xl p-5 sm:p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-base flex items-center gap-2">
            <Target className="w-4 h-4 text-pitch-400" />
            Over Prediction
          </h3>
          <span className="text-xs px-2.5 py-1 rounded-full bg-navy-800 border border-navy-700 text-slate-300 font-mono">
            Inn {targetInnings} • Predict Over {targetOver + 1}
          </span>
        </div>

        <p className="text-xs text-slate-400 mb-3">
          Predict total runs in Over {targetOver + 1} (Exact: 10 pts • Adjacent: 3 pts)
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2.5">
            {BUCKETS.map((bucket) => {
              const isSelected = selectedBucket === bucket;
              return (
                <button
                  key={bucket}
                  type="button"
                  disabled={alreadyPredicted || submitting}
                  onClick={() => setSelectedBucket(bucket)}
                  className={`py-2.5 px-3 rounded-xl border text-sm font-mono font-bold transition ${
                    isSelected
                      ? 'bg-pitch-500/20 border-pitch-400 text-pitch-300'
                      : 'bg-navy-800 border-navy-700 text-slate-300 hover:border-slate-500'
                  } disabled:opacity-50`}
                >
                  {bucket}
                </button>
              );
            })}
          </div>

          {feedback.message && (
            <div
              className={`p-3 rounded-xl text-xs border ${
                feedback.type === 'success'
                  ? 'bg-pitch-500/10 border-pitch-500/30 text-pitch-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-400'
              }`}
            >
              {feedback.message}
            </div>
          )}

          <button
            type="submit"
            disabled={alreadyPredicted || submitting || match?.status === 'completed'}
            className="w-full py-2.5 px-4 rounded-xl bg-pitch-500 hover:bg-pitch-600 disabled:opacity-50 text-navy-950 font-semibold text-sm flex items-center justify-center gap-2 transition"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {alreadyPredicted
              ? `Submitted for Over ${targetOver + 1}`
              : submitting
                ? 'Submitting...'
                : `Submit Prediction (${selectedBucket})`}
          </button>
        </form>

        {/* User's Recent Predictions */}
        <div className="mt-5 pt-4 border-t border-navy-800">
          <p className="text-xs font-medium text-slate-400 mb-2.5">Your Predictions</p>
          {predictions.length === 0 ? (
            <p className="text-xs text-slate-500">No predictions yet for this match.</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {predictions.slice(0, 6).map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-navy-800/60 border border-navy-700/70 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-300">
                      Inn {p.innings} • Ov {p.over_number + 1}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-navy-700 text-slate-200 font-mono font-semibold">
                      {p.bucket}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.status === 'pending' && (
                      <span className="text-amber-300">Pending</span>
                    )}
                    {p.status === 'locked' && (
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Lock className="w-3 h-3" /> Locked
                      </span>
                    )}
                    {p.status === 'scored' && (
                      <span className="inline-flex items-center gap-1 text-pitch-400 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        +{p.points} pts ({p.actual_runs} runs)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Match Leaderboard Card */}
      <section className="bg-navy-900 border border-navy-700 rounded-2xl p-5 sm:p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-base flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-400" />
            Match Leaderboard
          </h3>
          <span className="text-xs text-slate-400">{leaderboard.length} fans</span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="py-10 text-center text-slate-500 text-sm">
            <Award className="w-8 h-8 mx-auto mb-2 opacity-40" />
            No predictions scored yet. Be the first on the board!
          </div>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {leaderboard.map((entry) => (
              <div
                key={entry.username}
                className="flex items-center justify-between p-3 rounded-xl bg-navy-800/60 border border-navy-700/70 text-sm"
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono text-xs font-bold ${
                      entry.rank === 1
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-navy-700 text-slate-300'
                    }`}
                  >
                    #{entry.rank}
                  </span>
                  <div>
                    <p className="font-medium text-slate-100">{entry.username}</p>
                    <p className="text-[11px] text-slate-400">
                      {entry.predictions_count} prediction{entry.predictions_count === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <span className="font-mono font-bold text-pitch-400">
                  {entry.total_points} pts
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
