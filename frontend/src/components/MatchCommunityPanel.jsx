import { useCallback, useEffect, useState } from 'react';
import { Bot, Loader2, MessageSquare, Send, Sparkles } from 'lucide-react';
import {
  askMatchQuestion,
  fetchChatMessages,
  fetchCommentary,
  sendChatMessage,
} from '../services/community';

const EXAMPLE_QUESTIONS = [
  'How many runs has this match scored?',
  'Who scored the most runs in this match?',
  'Who will win this match?',
];

export default function MatchCommunityPanel({
  matchId = 'demo',
  latestCommentary,
  latestChat,
  reconnectTrigger,
}) {
  const [tab, setTab] = useState('commentary'); // 'commentary' | 'chat' | 'ask'

  // AI Commentary state
  const [aiAvailable, setAiAvailable] = useState(true);
  const [aiProvider, setAiProvider] = useState('none');
  const [commentaryList, setCommentaryList] = useState([]);
  const [commentaryLoading, setCommentaryLoading] = useState(true);

  // Chat state
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');

  // Ask the Match state
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState('');
  const [askError, setAskError] = useState('');

  const loadInitial = useCallback(async () => {
    try {
      const [commData, chatData] = await Promise.all([
        fetchCommentary(matchId),
        fetchChatMessages(matchId),
      ]);
      setAiAvailable(Boolean(commData.aiAvailable));
      setAiProvider(commData.provider || 'none');
      setCommentaryList(commData.commentary || []);
      setMessages(chatData);
    } catch {
      // Ignore transient load errors
    } finally {
      setCommentaryLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial, reconnectTrigger]);

  useEffect(() => {
    if (!latestCommentary) return;
    setCommentaryList((prev) => {
      if (prev.some((c) => c.seq === latestCommentary.seq)) return prev;
      return [...prev, latestCommentary].slice(-50);
    });
  }, [latestCommentary]);

  useEffect(() => {
    if (!latestChat) return;
    setMessages((prev) => {
      if (prev.some((m) => m.id === latestChat.id)) return prev;
      return [...prev, latestChat].slice(-50);
    });
  }, [latestChat]);

  async function handleSendChat(e) {
    e.preventDefault();
    if (!chatInput.trim() || chatSending) return;
    setChatSending(true);
    setChatError('');
    try {
      await sendChatMessage(matchId, chatInput.trim());
      setChatInput('');
    } catch (err) {
      setChatError(err.message);
    } finally {
      setChatSending(false);
    }
  }

  async function handleAsk(e, customQuestion) {
    if (e) e.preventDefault();
    const q = (customQuestion ?? question).trim();
    if (!q || asking) return;
    if (customQuestion) setQuestion(customQuestion);

    setAsking(true);
    setAskError('');
    setAnswer('');
    try {
      const res = await askMatchQuestion(matchId, q);
      setAnswer(res.answer || '');
    } catch (err) {
      setAskError(err.message);
    } finally {
      setAsking(false);
    }
  }

  return (
    <section className="bg-navy-900 border border-navy-700 rounded-2xl p-5 sm:p-6 shadow-xl">
      <div className="flex flex-wrap gap-2 border-b border-navy-800 pb-4 mb-4">
        <button
          type="button"
          onClick={() => setTab('commentary')}
          className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition ${
            tab === 'commentary'
              ? 'bg-pitch-500 text-navy-950'
              : 'bg-navy-800 text-slate-300 hover:bg-navy-700'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          Live Commentary
        </button>

        <button
          type="button"
          onClick={() => setTab('chat')}
          className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition ${
            tab === 'chat'
              ? 'bg-pitch-500 text-navy-950'
              : 'bg-navy-800 text-slate-300 hover:bg-navy-700'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          Fan Chat
        </button>

        <button
          type="button"
          onClick={() => setTab('ask')}
          className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition ${
            tab === 'ask'
              ? 'bg-pitch-500 text-navy-950'
              : 'bg-navy-800 text-slate-300 hover:bg-navy-700'
          }`}
        >
          <Bot className="w-4 h-4" />
          Ask the Match
        </button>
      </div>

      {/* TAB A: LIVE AI COMMENTARY */}
      {tab === 'commentary' && (
        <div className="space-y-3">
          {aiAvailable && aiProvider !== 'none' && (
            <div className="text-[11px] text-slate-400 flex items-center justify-end">
              Powered by <span className="ml-1 font-mono text-pitch-400 uppercase">{aiProvider}</span>
            </div>
          )}
          {!aiAvailable && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
              AI commentary is currently unavailable (no AI provider key configured). Live ball-by-ball updates continue normally.
            </div>
          )}

          {commentaryLoading ? (
            <div className="py-8 text-center text-slate-400 text-sm">Loading AI commentary...</div>
          ) : commentaryList.length === 0 ? (
            <div className="py-8 text-center text-slate-500 text-sm">
              No AI commentary generated yet.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {[...commentaryList].reverse().map((c) => (
                <div
                  key={c.seq}
                  className="p-3 rounded-xl bg-navy-800/60 border border-navy-700/70 text-sm"
                >
                  <span className="text-xs font-mono text-pitch-400 mr-2">Seq #{c.seq}</span>
                  <span className="text-slate-200">{c.commentary}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB B: FAN CHAT */}
      {tab === 'chat' && (
        <div className="space-y-4">
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {messages.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No fan messages yet. Start the conversation!
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-xl bg-navy-800/60 border border-navy-700/70 text-sm"
                >
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                    <span className="font-semibold text-pitch-400">{m.username}</span>
                    <span>
                      {m.created_at || m.createdAt
                        ? new Date(m.created_at || m.createdAt).toLocaleTimeString()
                        : ''}
                    </span>
                  </div>
                  <p className="text-slate-200">{m.text}</p>
                </div>
              ))
            )}
          </div>

          {chatError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
              {chatError}
            </div>
          )}

          <form onSubmit={handleSendChat} className="flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Cheer for your team..."
              maxLength={300}
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-navy-800 border border-navy-700 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-pitch-500 text-sm"
            />
            <button
              type="submit"
              disabled={chatSending || !chatInput.trim()}
              className="px-4 py-2.5 rounded-xl bg-pitch-500 hover:bg-pitch-600 disabled:opacity-50 text-navy-950 font-semibold text-sm flex items-center gap-1.5 transition"
            >
              {chatSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Send
            </button>
          </form>
        </div>
      )}

      {/* TAB C: ASK THE MATCH */}
      {tab === 'ask' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {EXAMPLE_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleAsk(null, q)}
                className="text-xs px-3 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-700 border border-navy-700 text-slate-300 transition"
              >
                {q}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => handleAsk(e)} className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask anything about the live match..."
              maxLength={300}
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-navy-800 border border-navy-700 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-pitch-500 text-sm"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="px-4 py-2.5 rounded-xl bg-pitch-500 hover:bg-pitch-600 disabled:opacity-50 text-navy-950 font-semibold text-sm flex items-center gap-1.5 transition"
            >
              {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
              Ask
            </button>
          </form>

          {askError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
              {askError}
            </div>
          )}

          {answer && (
            <div className="p-4 rounded-xl bg-navy-800/80 border border-pitch-500/30 text-sm text-slate-200 leading-relaxed">
              {answer}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
