import React from 'react';
import {
  LayoutList,
  Users,
  Terminal,
  Settings,
  Star,
  Ticket,
  LogIn,
  LogOut,
  UserCheck,
  X
} from 'lucide-react';
import { PunterAvatar } from './PunterAvatar.jsx';

export function Sidebar({
  user,
  onOpenAuthModal,
  onLogout,
  activeTab,
  setActiveTab,
  punters,
  favoritesOnly,
  selectedPunterId,
  onSelectFavoritePunter,
  onSelectAllFavorites,
  onToggleFavorite,
  mobileOpen,
  setMobileOpen
}) {
  const favorites = punters.filter((p) => p.is_favorite === 1);
  const totalFavToday = favorites.reduce((sum, p) => sum + (Number(p.today_codes) || 0), 0);

  return (
    <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
      <div className="brand" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="brand-mark">
            <Ticket size={18} strokeWidth={2.4} />
          </div>
          <div>
            <div className="brand-title">Punter Codes</div>
            <div className="brand-sub">Daily X Slip Feed</div>
          </div>
        </div>
        {mobileOpen && (
          <button className="btn-ghost" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        )}
      </div>

      <div>
        <div className="nav-section-label">Menu</div>
        <div className="nav-list">
          <button
            className={`nav-item ${activeTab === 'codes' && !favoritesOnly && !selectedPunterId ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('codes');
              onSelectFavoritePunter(null, false);
              setMobileOpen(false);
            }}
          >
            <span className="nav-item-left">
              <LayoutList size={16} />
              <span className="nav-item-text">Punters & Codes</span>
            </span>
            <span className="pill">{punters.length}</span>
          </button>

          <button
            className={`nav-item ${activeTab === 'accounts' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('accounts');
              setMobileOpen(false);
            }}
          >
            <span className="nav-item-left">
              <Users size={16} />
              <span className="nav-item-text">Twitter Accounts</span>
            </span>
            <span className="pill blue">{punters.filter((p) => p.is_selected).length} sel</span>
          </button>

          <button
            className={`nav-item ${activeTab === 'logs' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('logs');
              setMobileOpen(false);
            }}
          >
            <span className="nav-item-left">
              <Terminal size={16} />
              <span className="nav-item-text">Tweet Scan Log</span>
            </span>
          </button>

          <button
            className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('settings');
              setMobileOpen(false);
            }}
          >
            <span className="nav-item-left">
              <Settings size={16} />
              <span className="nav-item-text">Scraper Settings</span>
            </span>
          </button>
        </div>
      </div>

      {/* Dedicated Favourite Punter Menu */}
      <div className="fav-menu" aria-label="Favourite Punters Menu">
        <div className="fav-menu-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Star size={13} fill="currentColor" />
            Favourite Punters
          </span>
          {user && <span className="pill gold">{favorites.length}</span>}
        </div>

        {!user ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '4px 4px' }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Log in to select and save your favourite punters.
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                onOpenAuthModal();
                setMobileOpen(false);
              }}
            >
              <LogIn size={13} />
              Log In / Sign Up
            </button>
          </div>
        ) : (
          <>
            <button
              className={`fav-item ${activeTab === 'codes' && favoritesOnly && !selectedPunterId ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('codes');
                onSelectAllFavorites();
                setMobileOpen(false);
              }}
            >
              <span className="fav-item-meta">
                <span className="fav-item-name">All Favourites Feed</span>
                <span className="fav-item-handle">Filter to starred punters</span>
              </span>
              <span className={`pill ${totalFavToday > 0 ? 'emerald' : ''}`}>{totalFavToday} today</span>
            </button>

            {favorites.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 8px', lineHeight: 1.45 }}>
                No favourite punters yet. Click the ★ icon on any punter to pin them here.
              </div>
            ) : (
              favorites.map((p) => {
                const isActive = activeTab === 'codes' && selectedPunterId === p.id;
                const todayCount = Number(p.today_codes) || 0;
                return (
                  <div
                    key={p.id}
                    className={`fav-item ${isActive ? 'active' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setActiveTab('codes');
                      onSelectFavoritePunter(p.id, false);
                      setMobileOpen(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveTab('codes');
                        onSelectFavoritePunter(p.id, false);
                        setMobileOpen(false);
                      }
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <PunterAvatar
                        name={p.display_name}
                        handle={p.handle}
                        avatarUrl={p.avatar_url}
                        size={24}
                      />
                      <span className="fav-item-meta">
                        <span className="fav-item-name">{p.display_name}</span>
                        <span className="fav-item-handle">@{p.handle}</span>
                      </span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <span className={`pill ${todayCount > 0 ? 'emerald' : ''}`}>{todayCount}</span>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: 4, color: 'var(--accent-gold)' }}
                        title="Remove from Favourite Punters"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(p);
                        }}
                      >
                        <Star size={13} fill="currentColor" />
                      </button>
                    </span>
                  </div>
                );
              })
            )}
          </>
        )}
      </div>

      {/* Account Session Footer */}
      <div
        style={{
          marginTop: 'auto',
          paddingTop: 12,
          borderTop: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8
        }}
      >
        {user ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <UserCheck size={16} color="#15803d" />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {user.display_name}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {user.email ? user.email : `@${user.username}`}
                </div>
              </div>
            </div>
            <button className="btn btn-sm" onClick={onLogout} title="Log Out">
              <LogOut size={13} />
            </button>
          </>
        ) : (
          <button className="btn btn-sm" style={{ width: '100%' }} onClick={onOpenAuthModal}>
            <LogIn size={14} />
            Log In / Sign Up
          </button>
        )}
      </div>
    </aside>
  );
}
