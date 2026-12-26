import { useEffect, useState } from 'react';
import { LogOut, Shield, User } from 'lucide-react';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import LiveScoreboard from './components/LiveScoreboard';
import { clearAuth, getStoredToken, getStoredUser, storeAuth } from './services/auth';
import { apiUrl } from './config/api';

export default function App() {
  const [user, setUser] = useState(() => getStoredUser());
  const [token, setToken] = useState(() => getStoredToken());
  const [authView, setAuthView] = useState('login');
  const [health, setHealth] = useState('checking...');

  useEffect(() => {
    fetch(apiUrl('/api/health'))
      .then((res) => res.json())
      .then((data) => setHealth(data.status || 'unknown'))
      .catch(() => setHealth('offline'));
  }, []);

  function handleAuthSuccess(newToken, newUser) {
    storeAuth(newToken, newUser);
    setToken(newToken);
    setUser(newUser);
  }

  function handleLogout() {
    clearAuth();
    setToken(null);
    setUser(null);
    setAuthView('login');
  }

  if (!token || !user) {
    return authView === 'login' ? (
      <LoginPage
        onSuccess={handleAuthSuccess}
        onSwitchToSignup={() => setAuthView('signup')}
      />
    ) : (
      <SignupPage
        onSuccess={handleAuthSuccess}
        onSwitchToLogin={() => setAuthView('login')}
      />
    );
  }

  return (
    <div className="min-h-screen bg-navy-950 text-slate-100">
      <header className="border-b border-navy-800 bg-navy-900/80 backdrop-blur sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-pitch-400 animate-pulse" />
            <span className="font-bold text-lg tracking-tight">Krikbuzz Live</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-navy-800 border border-navy-700 text-xs sm:text-sm">
              {user.role === 'admin' ? (
                <Shield className="w-4 h-4 text-pitch-400" />
              ) : (
                <User className="w-4 h-4 text-pitch-400" />
              )}
              <span className="font-medium">{user.name}</span>
              <span className="px-1.5 py-0.5 rounded bg-pitch-500/15 text-pitch-400 text-[10px] uppercase font-semibold">
                {user.role}
              </span>
            </div>

            <button
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-xl bg-navy-800 hover:bg-navy-700 border border-navy-700 text-slate-300 text-xs sm:text-sm flex items-center gap-1.5 transition"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold">Cricket Match Centre</h2>
            <p className="text-slate-400 text-xs sm:text-sm">
              Signed in as <span className="text-slate-200 font-medium">{user.name}</span>
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-navy-900 border border-navy-700 text-xs">
            <span className="text-slate-400">API Health:</span>
            <span className="font-mono font-semibold text-pitch-400">{health}</span>
          </div>
        </div>

        <LiveScoreboard />
      </main>
    </div>
  );
}
