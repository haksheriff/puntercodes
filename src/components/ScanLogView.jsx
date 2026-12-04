import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Sparkles } from 'lucide-react';

export function ScanLogView({ punters }) {
  const [logs, setLogs] = useState([]);
  const [punterFilter, setPunterFilter] = useState('');
  const [testText, setTestText] = useState(
    'Today 8.50 Odds SportyBet slip 🔥\nBooking code: BC88K2NP\nStake wisely!'
  );
  const [previewResult, setPreviewResult] = useState(null);

  useEffect(() => {
    api.getScanLogs(punterFilter || null).then((d) => setLogs(d.logs || []));
  }, [punterFilter]);

  async function runPreview() {
    const res = await api.recognizePreview(testText, 'Multi');
    setPreviewResult(res.recognized || []);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Live Recognizer Tester */}
      <div className="punter-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Booking Code Recognizer Sandbox</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Test how SlipRadar detects booking codes, bookmakers, and odds from any tweet text.
            </div>
          </div>
          <button className="btn btn-sm btn-primary" onClick={runPreview}>
            <Sparkles size={14} />
            Test Detection
          </button>
        </div>
        <textarea
          className="textarea"
          rows={3}
          value={testText}
          onChange={(e) => setTestText(e.target.value)}
        />
        {previewResult && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {previewResult.length === 0 ? (
              <span className="pill rose">No booking code detected in this text</span>
            ) : (
              previewResult.map((r) => (
                <span key={r.code} className="pill emerald">
                  {r.code} · {r.bookmaker}
                  {r.odds ? ` · ${r.odds} odds` : ''} ({r.confidence})
                </span>
              ))
            )}
          </div>
        )}
      </div>

      {/* Scanned Tweet History */}
      <div className="toolbar">
        <div style={{ fontWeight: 700, fontSize: 14 }}>Recent Scanned Tweets ({logs.length})</div>
        <select
          className="select"
          value={punterFilter}
          onChange={(e) => setPunterFilter(e.target.value)}
        >
          <option value="">All Punters</option>
          {punters.map((p) => (
            <option key={p.id} value={p.id}>
              {p.display_name} (@{p.handle})
            </option>
          ))}
        </select>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Punter</th>
              <th>Status</th>
              <th>Tweet Text</th>
              <th>Source</th>
              <th>Scanned</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>
                  No scanned tweets logged yet.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{log.punter_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>@{log.punter_handle}</div>
                  </td>
                  <td>
                    {log.has_booking_code ? (
                      <span className="pill emerald">Code Found</span>
                    ) : (
                      <span className="pill">No Code</span>
                    )}
                  </td>
                  <td style={{ maxWidth: 480, fontSize: 12.5, whiteSpace: 'pre-wrap' }}>
                    {log.tweet_text}
                  </td>
                  <td>
                    <span className="pill blue">{log.source}</span>
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                    {new Date(log.scanned_at).toLocaleString()}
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
