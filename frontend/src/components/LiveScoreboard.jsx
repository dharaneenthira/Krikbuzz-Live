import { useEffect, useRef, useState } from 'react';
import { Activity, AlertCircle, Clock, Trophy, Wifi, WifiOff } from 'lucide-react';
import { fetchLatestBalls, fetchMatchBalls, fetchMatches } from '../services/matches';
import { getWsUrl } from '../config/api';
import PredictionPanel from './PredictionPanel';
import MatchCommunityPanel from './MatchCommunityPanel';

function getBallBadgeStyle(ball) {
  if (ball.isWicket) return 'bg-red-500/20 text-red-400 border-red-500/40';
  if (ball.batsmanRuns === 6) return 'bg-pitch-500/25 text-pitch-400 border-pitch-500/50';
  if (ball.batsmanRuns === 4) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
  if (ball.extraType) return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  return 'bg-navy-800 text-slate-300 border-navy-700';
}

function getBallLabel(ball) {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return 'WD';
  if (ball.extraType === 'noball') return 'NB';
  if (ball.extraType === 'bye') return `${ball.runs}B`;
  if (ball.extraType === 'legbye') return `${ball.runs}LB`;
  return String(ball.runs);
}

export default function LiveScoreboard() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [wsStatus, setWsStatus] = useState('reconnecting'); // 'live' | 'reconnecting' | 'offline'
  const [predictionRefresh, setPredictionRefresh] = useState(0);
  const [latestCommentary, setLatestCommentary] = useState(null);
  const [latestChat, setLatestChat] = useState(null);
  const lastSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    let ws = null;
    let reconnectTimer = null;
    let attempt = 0;

    async function loadInitialMatch() {
      try {
        const [matches, latestBalls] = await Promise.all([
          fetchMatches(),
          fetchLatestBalls('demo', 12),
        ]);
        const demo = matches.find((m) => m.id === 'demo') || matches[0] || null;
        if (active && demo) {
          setMatch(demo);
        }
        if (active && latestBalls.length > 0) {
          lastSeqRef.current = latestBalls[latestBalls.length - 1].seq;
          setBalls(latestBalls);
        }
        if (active) {
          setError('');
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(err.message);
          setLoading(false);
        }
      }
    }

    function connectWebSocket() {
      if (!active) return;
      setWsStatus(attempt === 0 ? 'reconnecting' : 'reconnecting');

      const wsUrl = getWsUrl('demo', lastSeqRef.current);
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!active) return;
        attempt = 0;
        setWsStatus('live');
        setPredictionRefresh((n) => n + 1);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const payload = JSON.parse(event.data);
          if (
            payload.type === 'prediction_locked' ||
            payload.type === 'prediction_scored' ||
            payload.type === 'leaderboard_updated'
          ) {
            setPredictionRefresh((n) => n + 1);
            return;
          }
          if (payload.type === 'commentary') {
            setLatestCommentary(payload);
            return;
          }
          if (payload.type === 'chat_message') {
            setLatestChat(payload.message);
            return;
          }
          if (payload.type !== 'ball') return;
          if (payload.seq <= lastSeqRef.current) return;

          lastSeqRef.current = payload.seq;
          setBalls((prev) => [...prev, payload].slice(-120));

          setMatch((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              innings: payload.innings,
              totalRuns: payload.totalRunsAfter ?? prev.totalRuns,
              wickets: payload.wicketsAfter ?? prev.wickets,
              overs: payload.oversAfter ?? prev.overs,
              runRate: payload.runRateAfter ?? prev.runRate,
              currentSeq: payload.seq,
            };
          });
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (active) setWsStatus('offline');
      };

      ws.onclose = () => {
        if (!active) return;
        setWsStatus('reconnecting');
        const delay = Math.min(5000, 1000 * 2 ** attempt);
        attempt += 1;
        reconnectTimer = setTimeout(connectWebSocket, delay);
      };
    }

    loadInitialMatch().then(connectWebSocket);

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, []);

  if (loading) {
    return (
      <div className="bg-navy-900 border border-navy-700 rounded-2xl p-8 text-center">
        <div className="w-8 h-8 border-2 border-pitch-400 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-slate-400 text-sm">Loading live match centre...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-navy-900 border border-red-500/30 rounded-2xl p-6 flex items-center gap-3 text-red-400">
        <AlertCircle className="w-5 h-5 shrink-0" />
        <p className="text-sm">{error}</p>
      </div>
    );
  }

  if (!match) {
    return (
      <div className="bg-navy-900 border border-navy-700 rounded-2xl p-8 text-center text-slate-400 text-sm">
        No live match found.
      </div>
    );
  }

  const recentBalls = balls.slice(-12);
  const historyBalls = [...balls].reverse().slice(0, 30);

  return (
    <div className="space-y-6">
      {/* Main Scoreboard Card */}
      <section className="bg-gradient-to-br from-navy-900 via-navy-900 to-navy-800 border border-navy-700 rounded-2xl p-5 sm:p-6 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-pitch-500/15 text-pitch-400 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-pitch-400 animate-pulse" />
              {match.status.toUpperCase()}
            </span>
            <span className="text-xs text-slate-400">Innings {match.innings}</span>

            {wsStatus === 'live' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-medium">
                <Wifi className="w-3 h-3" /> Live WS
              </span>
            )}
            {wsStatus === 'reconnecting' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[11px] font-medium">
                <Wifi className="w-3 h-3 animate-pulse" /> Reconnecting
              </span>
            )}
            {wsStatus === 'offline' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 text-[11px] font-medium">
                <WifiOff className="w-3 h-3" /> Offline
              </span>
            )}
          </div>
          <span className="text-xs text-slate-400">{match.venue}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
          {/* Teams */}
          <div className="flex items-center justify-between md:justify-start gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-pitch-500/20 border border-pitch-500/40 flex items-center justify-center font-bold text-pitch-400 text-sm">
                {match.teamAShort}
              </div>
              <div>
                <p className="font-semibold text-sm">{match.teamA}</p>
                <p className="text-xs text-slate-400">
                  {match.battingTeam === match.teamA ? 'Batting' : 'Bowling'}
                </p>
              </div>
            </div>

            <span className="text-xs font-bold text-slate-500">VS</span>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-navy-800 border border-navy-700 flex items-center justify-center font-bold text-slate-300 text-sm">
                {match.teamBShort}
              </div>
              <div>
                <p className="font-semibold text-sm">{match.teamB}</p>
                <p className="text-xs text-slate-400">
                  {match.battingTeam === match.teamB ? 'Batting' : 'Bowling'}
                </p>
              </div>
            </div>
          </div>

          {/* Score */}
          <div className="text-center md:border-x md:border-navy-700/80 md:px-6">
            <p className="text-xs uppercase tracking-wider text-slate-400 mb-1">
              {match.battingTeam}
            </p>
            <div className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
              {match.totalRuns}
              <span className="text-pitch-400">/{match.wickets}</span>
            </div>
            <p className="text-sm text-slate-300 mt-1 font-mono">
              {match.overs} <span className="text-slate-400 text-xs">overs</span>
            </p>
          </div>

          {/* Run Rate & Target */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-navy-800/80 border border-navy-700 rounded-xl p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-1">
                <Activity className="w-3.5 h-3.5 text-pitch-400" />
                Run Rate
              </div>
              <p className="text-xl font-bold font-mono text-pitch-400">
                {Number(match.runRate).toFixed(2)}
              </p>
            </div>

            <div className="bg-navy-800/80 border border-navy-700 rounded-xl p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-1">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                {match.targetRuns ? 'Target' : '1st Inn'}
              </div>
              <p className="text-xl font-bold font-mono text-slate-100">
                {match.targetRuns ? match.targetRuns : 'Live'}
              </p>
            </div>
          </div>
        </div>

        {/* Recent Deliveries */}
        <div className="mt-6 pt-4 border-t border-navy-800">
          <p className="text-xs font-medium text-slate-400 mb-2.5">Recent Deliveries</p>
          {recentBalls.length === 0 ? (
            <p className="text-xs text-slate-500">Waiting for next delivery...</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {recentBalls.map((ball) => (
                <span
                  key={ball.seq}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-mono font-semibold ${getBallBadgeStyle(
                    ball
                  )}`}
                  title={ball.commentary}
                >
                  {getBallLabel(ball)}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Ball-by-Ball History */}
      <section className="bg-navy-900 border border-navy-700 rounded-2xl p-5 sm:p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-base flex items-center gap-2">
            <Clock className="w-4 h-4 text-pitch-400" />
            Ball-by-Ball Commentary
          </h3>
          <span className="text-xs text-slate-400 font-mono">
            {balls.length} deliveries loaded
          </span>
        </div>

        {historyBalls.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">
            No deliveries recorded yet. New balls arrive every 3 seconds.
          </p>
        ) : (
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {historyBalls.map((ball) => (
              <div
                key={ball.seq}
                className="flex items-start gap-3 p-3 rounded-xl bg-navy-800/60 border border-navy-700/70"
              >
                <span
                  className={`shrink-0 w-10 h-8 rounded-lg border flex items-center justify-center text-xs font-mono font-bold ${getBallBadgeStyle(
                    ball
                  )}`}
                >
                  {getBallLabel(ball)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-0.5">
                    <span className="font-mono font-semibold text-slate-300">
                      Inn {ball.innings} • {ball.over}.{ball.ball}
                    </span>
                    <span className="font-mono">Seq #{ball.seq}</span>
                  </div>
                  <p className="text-sm text-slate-200">{ball.commentary}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <PredictionPanel match={match} refreshTrigger={predictionRefresh} />

      <MatchCommunityPanel
        matchId={match.id}
        latestCommentary={latestCommentary}
        latestChat={latestChat}
        reconnectTrigger={predictionRefresh}
      />
    </div>
  );
}
