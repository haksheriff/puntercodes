import React from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  RefreshCw,
  Search,
  Star,
  Table,
  LayoutGrid,
  ClipboardList
} from 'lucide-react';
import { PunterAvatar } from './PunterAvatar.jsx';

function formatTimeAgo(iso) {
  if (!iso) return 'Never';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function getInitials(name, handle) {
  const src = (name || handle || '?').replace(/^Sample:\s*/i, '').trim();
  const parts = src.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export function PuntersAndCodesView({
  punters,
  codes,
  bookmakers,
  period,
  setPeriod,
  favoritesOnly,
  setFavoritesOnly,
  selectedPunterId,
  setSelectedPunterId,
  bookmakerFilter,
  setBookmakerFilter,
  search,
  setSearch,
  viewMode,
  setViewMode,
  copiedId,
  scanningId,
  onCopyCode,
  onOpenBetLink,
  onCopyAllVisible,
  onToggleFavorite,
  onScanOne,
  onOpenPasteModal,
  onOpenAddModal
}) {
  // Group codes by punter for the "By Punter" view
  const groupedPunters = React.useMemo(() => {
    const codeMap = new Map();
    for (const c of codes) {
      if (!codeMap.has(c.punter_id)) codeMap.set(c.punter_id, []);
      codeMap.get(c.punter_id).push(c);
    }

    return punters
      .filter((p) => {
        if (selectedPunterId && p.id !== selectedPunterId) return false;
        if (favoritesOnly && !p.is_favorite) return false;
        const pCodes = codeMap.get(p.id) || [];
        // When filtering by search or bookmaker, only show punters with matching codes; otherwise show all punters on the home page
        if (search || bookmakerFilter !== 'all') {
          return pCodes.length > 0;
        }
        return true;
      })
      .map((p) => ({
        punter: p,
        codes: codeMap.get(p.id) || []
      }))
      .sort((a, b) => b.codes.length - a.codes.length);
  }, [punters, codes, selectedPunterId, favoritesOnly, search, bookmakerFilter]);

  const [expandedIds, setExpandedIds] = React.useState(() => new Set());

  React.useEffect(() => {
    if (selectedPunterId) {
      setExpandedIds((prev) => {
        if (prev.has(selectedPunterId)) return prev;
        const next = new Set(prev);
        next.add(selectedPunterId);
        return next;
      });
    }
  }, [selectedPunterId]);

  function toggleCollapse(punterId) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(punterId)) {
        next.delete(punterId);
      } else {
        next.add(punterId);
      }
      return next;
    });
  }

  const allCollapsed =
    groupedPunters.length === 0 || groupedPunters.every(({ punter }) => !expandedIds.has(punter.id));

  function toggleCollapseAll() {
    if (allCollapsed) {
      setExpandedIds(new Set(groupedPunters.map(({ punter }) => punter.id)));
    } else {
      setExpandedIds(new Set());
    }
  }

  const activePunterObj = selectedPunterId ? punters.find((p) => p.id === selectedPunterId) : null;

  return (
    <>
      {/* Toolbar */}
      <div className="toolbar">
        <div className="toolbar-group">
          <div className="segmented" role="tablist" aria-label="Time Range">
            {[
              { id: 'today', label: 'Today' },
              { id: '24h', label: '24h' },
              { id: '2d', label: '2 Days' },
              { id: '3d', label: '3 Days' }
            ].map((item) => (
              <button
                key={item.id}
                className={period === item.id ? 'active' : ''}
                onClick={() => setPeriod(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            className={`btn btn-sm ${favoritesOnly ? 'btn-primary' : ''}`}
            onClick={() => {
              setSelectedPunterId(null);
              setFavoritesOnly(!favoritesOnly);
            }}
          >
            <Star size={14} fill={favoritesOnly ? 'currentColor' : 'none'} />
            Favourites Only
          </button>

          {activePunterObj && (
            <button
              className="btn btn-sm"
              onClick={() => setSelectedPunterId(null)}
              title="Clear punter filter"
            >
              Punter: @{activePunterObj.handle} ✕
            </button>
          )}
        </div>

        <div className="toolbar-group">
          <div className="search-wrap">
            <Search size={14} />
            <input
              className="input"
              placeholder="Search code, @handle, tweet..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            value={bookmakerFilter}
            onChange={(e) => setBookmakerFilter(e.target.value)}
            aria-label="Filter by bookmaker"
          >
            <option value="all">All Bookmakers</option>
            {bookmakers.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <div className="segmented" aria-label="View Mode">
            <button
              className={viewMode === 'by-punter' ? 'active' : ''}
              onClick={() => setViewMode('by-punter')}
              title="Grouped by Punter"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <LayoutGrid size={13} />
                Punters
              </span>
            </button>
            <button
              className={viewMode === 'table' ? 'active' : ''}
              onClick={() => setViewMode('table')}
              title="Compact List Table"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Table size={13} />
                List
              </span>
            </button>
          </div>

          {viewMode === 'by-punter' && groupedPunters.length > 0 && (
            <button className="btn btn-sm" onClick={toggleCollapseAll}>
              {allCollapsed ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              {allCollapsed ? 'Expand All' : 'Collapse All'}
            </button>
          )}

          {codes.length > 0 && (
            <button className="btn btn-sm" onClick={onCopyAllVisible}>
              <ClipboardList size={14} />
              Copy All ({codes.length})
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      {codes.length === 0 && groupedPunters.length === 0 ? (
        <div className="empty-box">
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
            No booking codes found for this filter
          </div>
          <div style={{ maxWidth: 440, fontSize: 13.5, lineHeight: 1.5 }}>
            {period === 'today'
              ? 'No codes matched today yet. Try switching the period to "Last 24h" or "All", or click "Scan Selected Accounts" to fetch fresh tweets.'
              : 'Add punter Twitter/X handles and scan their accounts to extract booking codes.'}
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
            {period !== '3d' && (
              <button className="btn btn-sm" onClick={() => setPeriod('3d')}>
                Show Last 3 Days
              </button>
            )}
            <button className="btn btn-sm btn-primary" onClick={onOpenAddModal}>
              + Add Twitter Accounts
            </button>
          </div>
        </div>
      ) : viewMode === 'table' ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Punter</th>
                <th>Booking Code</th>
                <th>Bookmaker</th>
                <th>Odds</th>
                <th>Tweet Excerpt</th>
                <th>Posted</th>
                <th style={{ textAlign: 'right' }}>Copy</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((c) => {
                const isCopied = copiedId === c.id;
                return (
                  <tr key={c.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <button
                          className={`star-btn ${c.punter_is_favorite ? 'starred' : ''}`}
                          style={{ width: 28, height: 28 }}
                          title="Toggle Favourite Punter"
                          onClick={() => {
                            const p = punters.find((x) => x.id === c.punter_id);
                            if (p) onToggleFavorite(p);
                          }}
                        >
                          <Star size={13} fill={c.punter_is_favorite ? 'currentColor' : 'none'} />
                        </button>
                        <PunterAvatar
                          name={c.punter_name}
                          handle={c.punter_handle}
                          avatarUrl={c.punter_avatar_url}
                          size={28}
                        />
                        <div>
                          <div style={{ fontWeight: 600 }}>{c.punter_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>@{c.punter_handle}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {c.source_type === 'link' && c.booking_url ? (
                        <a
                          href={c.booking_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => onOpenBetLink && onOpenBetLink(c)}
                          className="pill emerald"
                          style={{ padding: '6px 11px', fontSize: 12.5, textDecoration: 'none' }}
                        >
                          <ExternalLink size={13} />
                          Direct Bet Link
                        </a>
                      ) : (
                        <button
                          className="code-chip"
                          style={{ padding: '5px 10px', fontSize: 14 }}
                          onClick={() => onCopyCode(c)}
                          title="Click to copy code"
                        >
                          {c.code}
                        </button>
                      )}
                    </td>
                    <td>
                      <span className="pill blue">{c.bookmaker}</span>
                    </td>
                    <td>{c.odds ? <span className="pill gold">{c.odds}</span> : '—'}</td>
                    <td style={{ maxWidth: 360 }}>
                      <div
                        style={{
                          fontSize: 12.5,
                          color: 'var(--text-secondary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical'
                        }}
                      >
                        {c.tweet_text}
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: 12.5 }}>
                      {formatTimeAgo(c.tweet_created_at)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {c.source_type === 'link' && c.booking_url ? (
                        <a
                          href={c.booking_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => onOpenBetLink && onOpenBetLink(c)}
                          className="btn btn-sm btn-primary copy-btn"
                        >
                          <ExternalLink size={14} />
                          Open Link
                        </a>
                      ) : (
                        <button
                          className={`btn btn-sm ${isCopied ? 'copy-btn copied' : 'btn-primary copy-btn'}`}
                          onClick={() => onCopyCode(c)}
                        >
                          {isCopied ? <Check size={14} /> : <Copy size={14} />}
                          {isCopied ? 'Copied!' : 'Copy Code'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="punter-list">
          {groupedPunters.map(({ punter, codes: pCodes }) => {
            const isCollapsed = !expandedIds.has(punter.id);
            return (
            <section className="punter-card" key={punter.id}>
              <div
                className="punter-card-header"
                style={{
                  cursor: 'pointer',
                  borderBottom: isCollapsed ? 'none' : undefined
                }}
                onClick={() => toggleCollapse(punter.id)}
              >
                <div className="punter-identity">
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ padding: 4, color: 'var(--text-secondary)' }}
                    aria-label={isCollapsed ? `Expand ${punter.display_name}` : `Collapse ${punter.display_name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCollapse(punter.id);
                    }}
                  >
                    {isCollapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
                  </button>
                  <PunterAvatar
                    name={punter.display_name}
                    handle={punter.handle}
                    avatarUrl={punter.avatar_url}
                    size={38}
                  />
                  <div>
                    <div className="punter-name-row">
                      <span className="punter-name">{punter.display_name}</span>
                      <a
                        className="punter-handle"
                        href={`https://x.com/${punter.handle}`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        @{punter.handle}
                      </a>
                      <span className="pill blue">{punter.specialty_bookmaker}</span>
                      {pCodes.length > 0 && (
                        <span className="pill emerald">
                          {pCodes.length} {pCodes.length === 1 ? 'code' : 'codes'}
                        </span>
                      )}
                      {punter.is_demo === 1 && <span className="pill">Sample</span>}
                      {punter.last_scan_status === 'error' && (
                        <span className="pill rose" title={punter.last_scan_message}>
                          Scrape issue
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                      {pCodes.length} {pCodes.length === 1 ? 'code' : 'codes'} shown · Last scanned{' '}
                      {formatTimeAgo(punter.last_scanned_at)}
                      {punter.last_scan_source ? ` via ${punter.last_scan_source}` : ''}
                    </div>
                  </div>
                </div>

                <div className="punter-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    className={`star-btn ${punter.is_favorite ? 'starred' : ''}`}
                    title={punter.is_favorite ? 'Remove from Favourite Punters' : 'Add to Favourite Punters'}
                    onClick={() => onToggleFavorite(punter)}
                  >
                    <Star size={15} fill={punter.is_favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => onOpenPasteModal(punter)}
                    title="Paste raw tweets from this punter to extract codes"
                  >
                    <FileText size={13} />
                    Paste Tweet
                  </button>
                  <button
                    className="btn btn-sm"
                    disabled={scanningId === punter.id}
                    onClick={() => onScanOne(punter)}
                  >
                    <RefreshCw size={13} className={scanningId === punter.id ? 'spin' : ''} />
                    {scanningId === punter.id ? 'Scanning...' : 'Scan'}
                  </button>
                </div>
              </div>

              {!isCollapsed && (pCodes.length === 0 ? (
                <div style={{ padding: '16px 18px', fontSize: 13, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>No booking codes recognized for this punter in the selected time range.</span>
                  {punter.last_scan_status === 'error' && punter.last_scan_message && (
                    <span style={{ fontSize: 12, color: 'var(--accent-rose)' }}>
                      Last scan failed: {punter.last_scan_message}
                    </span>
                  )}
                </div>
              ) : (
                <div className="codes-stack">
                  {pCodes.map((c) => {
                    const isCopied = copiedId === c.id;
                    const isBetLink = c.source_type === 'link' && Boolean(c.booking_url);
                    return (
                      <div className="code-row" key={c.id}>
                        <div className="code-chip-wrap">
                          {isBetLink ? (
                            <a
                              href={c.booking_url}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => onOpenBetLink && onOpenBetLink(c)}
                              className="code-chip"
                              style={{ fontSize: 13, gap: 6, textDecoration: 'none' }}
                              title="Open bet slip link directly"
                            >
                              <ExternalLink size={14} />
                              <span>{c.bookmaker} Bet Slip</span>
                            </a>
                          ) : (
                            <button
                              className="code-chip"
                              onClick={() => onCopyCode(c)}
                              title="Click to copy booking code"
                            >
                              {c.code}
                            </button>
                          )}
                          <div className="code-badges">
                            <span className="pill blue">{c.bookmaker}</span>
                            {c.odds && <span className="pill gold">{c.odds} odds</span>}
                            {c.source_type === 'screenshot' && <span className="pill">Screenshot OCR</span>}
                            {isBetLink && <span className="pill emerald">Bet Slip Link</span>}
                            {!isBetLink && (
                              <span className={`pill ${c.confidence === 'high' ? 'emerald' : ''}`}>
                                {c.confidence}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="code-tweet-body">
                          <p className="tweet-text">{c.tweet_text}</p>
                          <div className="tweet-meta">
                            <span>Posted {formatTimeAgo(c.tweet_created_at)}</span>
                            <span>·</span>
                            <span>{c.match_reason}</span>
                            {c.tweet_url && !punter.is_demo && (
                              <>
                                <span>·</span>
                                <a
                                  href={c.tweet_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent-blue)' }}
                                >
                                  View Tweet <ExternalLink size={11} />
                                </a>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="copy-col">
                          {isBetLink ? (
                            <>
                              <a
                                href={c.booking_url}
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => onOpenBetLink && onOpenBetLink(c)}
                                className="btn btn-primary copy-btn"
                              >
                                <ExternalLink size={15} />
                                Open Bet Link
                              </a>
                              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                {c.copy_count > 0 ? `Opened ${c.copy_count}×` : 'Direct slip URL'}
                              </span>
                            </>
                          ) : (
                            <>
                              <button
                                className={`btn ${isCopied ? 'copy-btn copied' : 'btn-primary copy-btn'}`}
                                onClick={() => onCopyCode(c)}
                              >
                                {isCopied ? <Check size={15} /> : <Copy size={15} />}
                                {isCopied ? 'Copied!' : 'Copy Code'}
                              </button>
                              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                {c.copy_count > 0 ? `Copied ${c.copy_count}×` : 'Not copied yet'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </section>
            );
          })}
        </div>
      )}
    </>
  );
}
