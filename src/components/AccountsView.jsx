import React from 'react';
import {
  CheckSquare,
  Square,
  Star,
  Trash2,
  RefreshCw,
  FileText,
  Plus
} from 'lucide-react';
import { PunterAvatar } from './PunterAvatar.jsx';

export function AccountsView({
  punters,
  scanningId,
  onToggleSelect,
  onToggleFavorite,
  onBulkSelect,
  onScanOne,
  onDeletePunter,
  onOpenAddModal,
  onOpenPasteModal,
  onClearDemo
}) {
  const hasDemo = punters.some((p) => p.is_demo === 1);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="toolbar">
        <div className="toolbar-group">
          <button className="btn btn-sm" onClick={() => onBulkSelect(true)}>
            <CheckSquare size={14} />
            Select All
          </button>
          <button className="btn btn-sm" onClick={() => onBulkSelect(false)}>
            <Square size={14} />
            Deselect All
          </button>
          {hasDemo && (
            <button className="btn btn-sm btn-danger" onClick={onClearDemo}>
              Clear Sample Punters
            </button>
          )}
        </div>
        <button className="btn btn-sm btn-primary" onClick={onOpenAddModal}>
          <Plus size={14} />
          Add Twitter Accounts
        </button>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Scan</th>
              <th>Fav</th>
              <th>Punter / Handle</th>
              <th>Bookmaker</th>
              <th>Codes (Today / Total)</th>
              <th>Last Scrape Status</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {punters.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                  No Twitter accounts added yet. Click "Add Twitter Accounts" to paste your punter handles.
                </td>
              </tr>
            ) : (
              punters.map((p) => (
                <tr key={p.id}>
                  <td>
                    <button
                      className="btn-ghost"
                      onClick={() => onToggleSelect(p)}
                      title={p.is_selected ? 'Selected for scan (click to exclude)' : 'Excluded from scan (click to include)'}
                      style={{ color: p.is_selected ? 'var(--accent-emerald)' : 'var(--text-muted)' }}
                    >
                      {p.is_selected ? <CheckSquare size={17} /> : <Square size={17} />}
                    </button>
                  </td>
                  <td>
                    <button
                      className={`star-btn ${p.is_favorite ? 'starred' : ''}`}
                      style={{ width: 30, height: 30 }}
                      onClick={() => onToggleFavorite(p)}
                      title="Toggle Favourite Punter"
                    >
                      <Star size={14} fill={p.is_favorite ? 'currentColor' : 'none'} />
                    </button>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <PunterAvatar
                        name={p.display_name}
                        handle={p.handle}
                        avatarUrl={p.avatar_url}
                        size={32}
                      />
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          {p.display_name} {p.is_demo === 1 && <span className="pill">Sample</span>}
                        </div>
                        <a
                          href={`https://x.com/${p.handle}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: 12, color: 'var(--text-secondary)' }}
                        >
                          @{p.handle}
                        </a>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="pill blue">{p.specialty_bookmaker}</span>
                  </td>
                  <td>
                    <span className="pill emerald">{p.today_codes || 0} today</span>{' '}
                    <span className="pill">{p.total_codes || 0} total</span>
                  </td>
                  <td style={{ maxWidth: 300 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        className={`pill ${
                          p.last_scan_status === 'ok'
                            ? 'emerald'
                            : p.last_scan_status === 'error'
                            ? 'rose'
                            : ''
                        }`}
                      >
                        {p.last_scan_status}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {p.last_scan_message || 'Ready to scan'}
                      </span>
                    </div>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => onOpenPasteModal(p)}
                        title="Paste raw tweets to extract booking codes"
                      >
                        <FileText size={13} />
                        Paste
                      </button>
                      <button
                        className="btn btn-sm"
                        disabled={scanningId === p.id}
                        onClick={() => onScanOne(p)}
                      >
                        <RefreshCw size={13} />
                        {scanningId === p.id ? '...' : 'Scan'}
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => onDeletePunter(p)}
                        title="Remove account"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
