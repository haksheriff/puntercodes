import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Menu,
  Plus,
  RefreshCw
} from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './api.js';
import { getSupabaseClient } from './supabaseClient.js';
import { Sidebar } from './components/Sidebar.jsx';
import { PuntersAndCodesView } from './components/PuntersAndCodesView.jsx';
import { AccountsView } from './components/AccountsView.jsx';
import { ScanLogView } from './components/ScanLogView.jsx';
import { SettingsView } from './components/SettingsView.jsx';
import { AddPuntersModal, AuthModal, PasteTweetModal } from './components/Modals.jsx';

export function App() {
  const [activeTab, setActiveTab] = useState('codes'); // codes | accounts | logs | settings
  const [period, setPeriod] = useState('today');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedPunterId, setSelectedPunterId] = useState(null);
  const [bookmakerFilter, setBookmakerFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState('by-punter'); // by-punter | table

  const [dashboard, setDashboard] = useState({
    user: null,
    authConfig: { authProvider: 'local', supabaseUrl: '', supabaseAnonKey: '' },
    punters: [],
    codes: [],
    bookmakers: [],
    stats: { totalPunters: 0, selectedPunters: 0, favoritePunters: 0, todayCodes: 0, hasDemoData: false },
    settings: { hasBearerToken: false, nitterInstances: '', autoScanMinutes: 0 }
  });

  const [loading, setLoading] = useState(true);
  const [scanningAll, setScanningAll] = useState(false);
  const [scanProgress, setScanProgress] = useState('');
  const [scanningId, setScanningId] = useState(null);
  const autoScanStartedRef = useRef(false);
  const batchScanningRef = useRef(false);
  const [copiedId, setCopiedId] = useState(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pastePunter, setPastePunter] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'ok') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((curr) => (curr && curr.message === message ? null : curr));
    }, 3200);
  }, []);

  const refreshDashboard = useCallback(async () => {
    try {
      const data = await api.getDashboard({
        period,
        favoritesOnly,
        punterId: selectedPunterId,
        bookmaker: bookmakerFilter,
        search
      });
      setDashboard(data);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [period, favoritesOnly, selectedPunterId, bookmakerFilter, search, showToast]);

  useEffect(() => {
    refreshDashboard();
  }, [refreshDashboard]);

  // Keep Supabase session token synced when Supabase Auth is active
  useEffect(() => {
    if (dashboard.authConfig?.authProvider !== 'supabase') return;
    const supabase = getSupabaseClient(
      dashboard.authConfig.supabaseUrl,
      dashboard.authConfig.supabaseAnonKey
    );
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      const token = data?.session?.access_token || '';
      if (token && token !== getStoredToken()) {
        setStoredToken(token);
        refreshDashboard();
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setStoredToken(session?.access_token || '');
      if (
        session?.access_token &&
        (window.location.search.includes('code=') || window.location.hash.includes('access_token='))
      ) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      refreshDashboard();
    });

    return () => {
      sub?.subscription?.unsubscribe();
    };
  }, [
    dashboard.authConfig?.authProvider,
    dashboard.authConfig?.supabaseUrl,
    dashboard.authConfig?.supabaseAnonKey,
    refreshDashboard
  ]);

  async function handleCopyCode(codeObj) {
    try {
      await navigator.clipboard.writeText(codeObj.code);
    } catch {
      // Fallback for non-HTTPS clipboard permissions
      const el = document.createElement('textarea');
      el.value = codeObj.code;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }

    setCopiedId(codeObj.id);
    setTimeout(() => {
      setCopiedId((curr) => (curr === codeObj.id ? null : curr));
    }, 1800);

    showToast(`Copied ${codeObj.code} (${codeObj.bookmaker})`);
    try {
      await api.recordCopy(codeObj.id);
      refreshDashboard();
    } catch {
      // Non-blocking
    }
  }

  async function handleOpenBetLink(codeObj) {
    try {
      await api.recordCopy(codeObj.id);
      refreshDashboard();
    } catch {
      // Non-blocking
    }
  }

  async function handleCopyAllVisible() {
    if (!dashboard.codes.length) return;
    const lines = dashboard.codes.map(
      (c) =>
        `${c.punter_name} (@${c.punter_handle}) — ${c.bookmaker}${c.odds ? ` [${c.odds} odds]` : ''}: ${
          c.source_type === 'link' && c.booking_url ? c.booking_url : c.code
        }`
    );
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    showToast(`Copied ${dashboard.codes.length} booking codes to clipboard`);
  }

  const runBatchScan = useCallback(
    async (targets, { silent = false } = {}) => {
      if (!targets.length || batchScanningRef.current) return;
      batchScanningRef.current = true;
      setScanningAll(true);
      setScanProgress(`0/${targets.length}`);

      let completed = 0;
      let totalNew = 0;
      let errCount = 0;
      let cursor = 0;
      const concurrency = 2;

      async function runWorker() {
        while (cursor < targets.length) {
          const target = targets[cursor++];
          try {
            const res = await api.scan({ punterId: target.id });
            const r = res.results?.[0];
            if (r?.status === 'error') {
              errCount += 1;
            } else {
              totalNew += r?.newCodesCount || 0;
            }
          } catch {
            errCount += 1;
          } finally {
            completed += 1;
            setScanProgress(`${completed}/${targets.length}`);
          }
        }
      }

      try {
        await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => runWorker()));
        if (!silent) {
          if (errCount > 0) {
            showToast(
              `Scanned ${targets.length} accounts (${totalNew} new codes, ${errCount} had scrape issues)`,
              totalNew > 0 ? 'ok' : 'error'
            );
          } else {
            showToast(`Scanned ${targets.length} selected accounts — ${totalNew} new booking codes found`);
          }
        } else if (totalNew > 0) {
          showToast(`Auto-scan complete — ${totalNew} new booking code${totalNew === 1 ? '' : 's'} found`);
        }
        await refreshDashboard();
      } catch (err) {
        if (!silent) {
          showToast(err.message, 'error');
        }
      } finally {
        batchScanningRef.current = false;
        setScanningAll(false);
        setScanProgress('');
      }
    },
    [refreshDashboard, showToast]
  );

  // Always auto-scan selected accounts once per page load/refresh without re-triggering on filter changes
  useEffect(() => {
    if (loading || autoScanStartedRef.current || dashboard.punters.length === 0) return;
    autoScanStartedRef.current = true;
    const selectedTargets = dashboard.punters.filter((p) => p.is_selected);
    if (selectedTargets.length > 0) {
      runBatchScan(selectedTargets, { silent: true });
    }
  }, [loading, dashboard.punters, runBatchScan]);

  function handleScanSelected() {
    const targets = dashboard.punters.filter((p) => p.is_selected);
    runBatchScan(targets, { silent: false });
  }

  async function handleScanOne(punter) {
    setScanningId(punter.id);
    try {
      const res = await api.scan({ punterId: punter.id });
      const first = res.results?.[0];
      if (first?.status === 'error') {
        showToast(`@${punter.handle}: ${first.message}`, 'error');
      } else {
        showToast(first?.message || `Scanned @${punter.handle}`);
      }
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setScanningId(null);
    }
  }

  async function handleToggleFavorite(punter) {
    if (!dashboard.user) {
      setAuthModalOpen(true);
      showToast('Please log in to select favourite punters', 'error');
      return;
    }
    try {
      await api.updatePunter(punter.id, { is_favorite: !punter.is_favorite });
      showToast(
        !punter.is_favorite
          ? `Pinned @${punter.handle} to Favourite Punters`
          : `Removed @${punter.handle} from Favourite Punters`
      );
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleAuthSuccess(mode, payload) {
    if (dashboard.authConfig?.authProvider === 'supabase') {
      const supabase = getSupabaseClient(
        dashboard.authConfig.supabaseUrl,
        dashboard.authConfig.supabaseAnonKey
      );
      if (!supabase) throw new Error('Supabase client is not configured.');

      if (mode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: payload.email,
          password: payload.password
        });
        if (error) throw error;
        setStoredToken(data.session?.access_token || '');
        showToast('Logged in!');
        await refreshDashboard();
        return {};
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: payload.email,
          password: payload.password,
          options: {
            data: {
              display_name: payload.displayName?.trim() || payload.email.split('@')[0]
            }
          }
        });
        if (error) throw error;
        if (!data.session) {
          return { needsEmailConfirmation: true };
        }
        setStoredToken(data.session.access_token);
        showToast('Account created!');
        await refreshDashboard();
        return {};
      }
    }

    const res = mode === 'login' ? await api.login(payload) : await api.register(payload);
    setStoredToken(res.token);
    showToast(`Welcome, ${res.user.display_name}!`);
    await refreshDashboard();
    return {};
  }

  async function handleForgotPassword(email) {
    const supabase = getSupabaseClient(
      dashboard.authConfig?.supabaseUrl,
      dashboard.authConfig?.supabaseAnonKey
    );
    if (!supabase) throw new Error('Supabase client is not configured.');
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin
    });
    if (error) throw error;
  }

  async function handleGoogleSignIn() {
    const supabase = getSupabaseClient(
      dashboard.authConfig?.supabaseUrl,
      dashboard.authConfig?.supabaseAnonKey
    );
    if (!supabase) throw new Error('Supabase client is not configured.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin
      }
    });
    if (error) throw error;
  }

  async function handleLogout() {
    if (dashboard.authConfig?.authProvider === 'supabase') {
      const supabase = getSupabaseClient(
        dashboard.authConfig.supabaseUrl,
        dashboard.authConfig.supabaseAnonKey
      );
      if (supabase) await supabase.auth.signOut();
    } else {
      try {
        await api.logout();
      } catch {
        // Ignore network errors on logout
      }
    }
    setStoredToken('');
    setFavoritesOnly(false);
    setSelectedPunterId(null);
    showToast('Logged out');
    await refreshDashboard();
  }

  async function handleToggleSelect(punter) {
    try {
      await api.updatePunter(punter.id, { is_selected: !punter.is_selected });
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleBulkSelect(isSelected) {
    try {
      await api.bulkSelect(isSelected);
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleAddPunters(payload) {
    try {
      const res = await api.addPunters(payload);
      showToast(
        `Added ${res.added.length} account(s)${res.skipped.length ? ` (${res.skipped.length} already existed)` : ''}`
      );
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
      throw err;
    }
  }

  async function handleDeletePunter(punter) {
    try {
      await api.deletePunter(punter.id);
      if (selectedPunterId === punter.id) setSelectedPunterId(null);
      showToast(`Removed @${punter.handle}`);
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleClearDemo() {
    try {
      await api.clearDemo();
      showToast('Cleared sample punter accounts');
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleIngestTweets(punterId, tweetsText) {
    try {
      const res = await api.ingestTweets(punterId, tweetsText);
      showToast(
        `Scanned ${res.stats.scannedCount} tweet(s): ${res.stats.newCodesCount} new booking code(s) added`
      );
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
      throw err;
    }
  }

  async function handleIngestScreenshot(punterId, payload) {
    try {
      const res = await api.ingestScreenshot(punterId, payload);
      if (res.recognized?.length > 0) {
        showToast(
          `OCR found ${res.recognized.map((r) => r.code).join(', ')} (${res.newCodesCount} new)`
        );
      } else {
        showToast('OCR ran on screenshot, but no booking code was detected', 'error');
      }
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
      throw err;
    }
  }

  async function handleSaveSettings(payload) {
    try {
      await api.saveSettings(payload);
      showToast('Scraper settings saved');
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });

  const pageMeta = {
    codes: {
      title: favoritesOnly ? 'Favourite Punters' : 'Punters & Booking Codes',
      subtitle: `${todayLabel} · Daily slips and booking links scanned from X.`
    },
    accounts: {
      title: 'Twitter Accounts',
      subtitle: 'Manage punter handles and choose which accounts are included in scans.'
    },
    logs: {
      title: 'Scan Log',
      subtitle: 'Review scanned tweets and test code recognition rules.'
    },
    settings: {
      title: 'Settings',
      subtitle: 'API keys, Nitter RSS mirrors, and auto-scan schedule.'
    }
  }[activeTab];

  return (
    <div className="app-shell">
      <Sidebar
        user={dashboard.user}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        punters={dashboard.punters}
        favoritesOnly={favoritesOnly}
        selectedPunterId={selectedPunterId}
        onSelectFavoritePunter={(id, favOnly) => {
          setSelectedPunterId(id);
          setFavoritesOnly(Boolean(favOnly));
        }}
        onSelectAllFavorites={() => {
          setSelectedPunterId(null);
          setFavoritesOnly(true);
        }}
        onToggleFavorite={handleToggleFavorite}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
      />

      <div style={{ minWidth: 0 }}>
        <div className="mobile-bar">
          <button className="btn btn-sm" onClick={() => setMobileOpen(true)}>
            <Menu size={16} />
            Menu
          </button>
          <span style={{ fontWeight: 800, fontSize: 15 }}>Punter Codes</span>
        </div>

        <main className="main-content">
          {/* Top Header */}
          <header className="topbar">
            <div>
              <h1 className="page-title">{pageMeta.title}</h1>
              <p className="page-subtitle">{pageMeta.subtitle}</p>
              <div className="summary-strip">
                <span>
                  <strong>{dashboard.stats.todayCodes}</strong> posted today
                </span>
                <span className="summary-dot">·</span>
                <span>
                  <strong>{dashboard.stats.selectedPunters}</strong> / {dashboard.stats.totalPunters} accounts selected
                </span>
                {dashboard.user && (
                  <>
                    <span className="summary-dot">·</span>
                    <span>
                      <strong>{dashboard.stats.favoritePunters}</strong> favourites
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="topbar-actions">
              <button className="btn" onClick={() => setAddModalOpen(true)}>
                <Plus size={15} />
                Add Punters
              </button>
              <button
                className="btn btn-primary"
                onClick={handleScanSelected}
                disabled={scanningAll || dashboard.stats.selectedPunters === 0}
              >
                <RefreshCw size={15} className={scanningAll ? 'spin' : ''} />
                {scanningAll ? `Scanning ${scanProgress}...` : 'Scan Accounts'}
              </button>
            </div>
          </header>

          {/* Sample Data Banner */}
          {dashboard.stats.hasDemoData && (
            <div className="banner">
              <span>
                Sample punter accounts are loaded. Add your own Twitter/X handles or clear samples.
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-sm" onClick={() => setAddModalOpen(true)}>
                  Add Accounts
                </button>
                <button className="btn btn-sm btn-danger" onClick={handleClearDemo}>
                  Clear Samples
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="empty-box">Loading...</div>
          ) : activeTab === 'codes' ? (
            <PuntersAndCodesView
              punters={dashboard.punters}
              codes={dashboard.codes}
              bookmakers={dashboard.bookmakers}
              period={period}
              setPeriod={setPeriod}
              favoritesOnly={favoritesOnly}
              setFavoritesOnly={setFavoritesOnly}
              selectedPunterId={selectedPunterId}
              setSelectedPunterId={setSelectedPunterId}
              bookmakerFilter={bookmakerFilter}
              setBookmakerFilter={setBookmakerFilter}
              search={search}
              setSearch={setSearch}
              viewMode={viewMode}
              setViewMode={setViewMode}
              copiedId={copiedId}
              scanningId={scanningId}
              onCopyCode={handleCopyCode}
              onOpenBetLink={handleOpenBetLink}
              onCopyAllVisible={handleCopyAllVisible}
              onToggleFavorite={handleToggleFavorite}
              onScanOne={handleScanOne}
              onOpenPasteModal={(p) => setPastePunter(p)}
              onOpenAddModal={() => setAddModalOpen(true)}
            />
          ) : activeTab === 'accounts' ? (
            <AccountsView
              punters={dashboard.punters}
              scanningId={scanningId}
              onToggleSelect={handleToggleSelect}
              onToggleFavorite={handleToggleFavorite}
              onBulkSelect={handleBulkSelect}
              onScanOne={handleScanOne}
              onDeletePunter={handleDeletePunter}
              onOpenAddModal={() => setAddModalOpen(true)}
              onOpenPasteModal={(p) => setPastePunter(p)}
              onClearDemo={handleClearDemo}
            />
          ) : activeTab === 'logs' ? (
            <ScanLogView punters={dashboard.punters} />
          ) : (
            <SettingsView settings={dashboard.settings} onSaveSettings={handleSaveSettings} />
          )}

          <footer className="site-footer">
            <span>
              Designed by <strong>haksheriff</strong> · © {new Date().getFullYear()} Punter Codes
            </span>
            <span>Codes scanned from public X/Twitter posts · Bet responsibly (18+)</span>
          </footer>
        </main>
      </div>

      <AddPuntersModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onAdd={handleAddPunters}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
        onForgotPassword={handleForgotPassword}
        onGoogleSignIn={handleGoogleSignIn}
        authConfig={dashboard.authConfig}
      />

      <PasteTweetModal
        punter={pastePunter}
        onClose={() => setPastePunter(null)}
        onIngest={handleIngestTweets}
        onIngestScreenshot={handleIngestScreenshot}
      />

      {toast && (
        <div className={`toast ${toast.type === 'error' ? 'error' : ''}`} role="status">
          <CheckCircle2 size={16} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
