import React, { useState } from 'react';
import { Save } from 'lucide-react';

export function SettingsView({ settings, onSaveSettings }) {
  const [xBearerToken, setXBearerToken] = useState('');
  const [twitterApiIoKey, setTwitterApiIoKey] = useState('');
  const [socialDataApiKey, setSocialDataApiKey] = useState('');
  const [nitterInstances, setNitterInstances] = useState(
    settings?.nitterInstances ||
      'https://nitter.netbub.com,https://nitter.mizuki.st,https://nitter.kareem.one,https://nitter.mie.foundation'
  );
  const [autoScanMinutes, setAutoScanMinutes] = useState(String(settings?.autoScanMinutes ?? 0));
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        nitterInstances,
        autoScanMinutes: Number(autoScanMinutes) || 0
      };
      if (xBearerToken.trim()) {
        payload.xBearerToken = xBearerToken.trim();
      }
      if (twitterApiIoKey.trim()) {
        payload.twitterApiIoKey = twitterApiIoKey.trim();
      }
      if (socialDataApiKey.trim()) {
        payload.socialDataApiKey = socialDataApiKey.trim();
      }
      await onSaveSettings(payload);
      setXBearerToken('');
      setTwitterApiIoKey('');
      setSocialDataApiKey('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="punter-card"
      style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 720 }}
    >
      <div>
        <div style={{ fontWeight: 700, fontSize: 16 }}>Twitter/X Scraping Configuration</div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.5 }}>
          Twitter/X blocks or rate-limits unauthenticated scraping (HTTP 429). For reliable live scanning of all
          15 accounts, configure an <strong>X API v2 Bearer Token</strong>, <strong>TwitterAPI.io Key</strong>, or{' '}
          <strong>SocialData API Key</strong> below. Without a key, SlipRadar tries X Syndication and Nitter RSS mirrors.
        </div>
      </div>

      <div className="field">
        <label>
          X API v2 Bearer Token (Optional{' '}
          {settings?.hasBearerToken ? '— Currently Configured ✓' : '— Not Set'})
        </label>
        <input
          className="input"
          type="password"
          placeholder={settings?.hasBearerToken ? 'Enter new token to replace existing...' : 'Paste X Bearer Token (optional)'}
          value={xBearerToken}
          onChange={(e) => setXBearerToken(e.target.value)}
        />
      </div>

      <div className="field">
        <label>
          TwitterAPI.io API Key (Optional{' '}
          {settings?.hasTwitterApiIoKey ? '— Currently Configured ✓' : '— Not Set'})
        </label>
        <input
          className="input"
          type="password"
          placeholder={settings?.hasTwitterApiIoKey ? 'Enter new key to replace existing...' : 'Paste TwitterAPI.io X-API-Key (optional)'}
          value={twitterApiIoKey}
          onChange={(e) => setTwitterApiIoKey(e.target.value)}
        />
      </div>

      <div className="field">
        <label>
          SocialData.tools API Key (Optional{' '}
          {settings?.hasSocialDataKey ? '— Currently Configured ✓' : '— Not Set'})
        </label>
        <input
          className="input"
          type="password"
          placeholder={settings?.hasSocialDataKey ? 'Enter new key to replace existing...' : 'Paste SocialData Bearer Key (optional)'}
          value={socialDataApiKey}
          onChange={(e) => setSocialDataApiKey(e.target.value)}
        />
      </div>

      <div className="field">
        <label>Nitter / RSS Fallback Mirrors (comma-separated URLs)</label>
        <input
          className="input"
          value={nitterInstances}
          onChange={(e) => setNitterInstances(e.target.value)}
        />
      </div>

      <div className="field">
        <label>Auto-Scan Selected Accounts Interval (minutes, 0 = manual only)</label>
        <input
          className="input"
          type="number"
          min="0"
          max="1440"
          value={autoScanMinutes}
          onChange={(e) => setAutoScanMinutes(e.target.value)}
        />
      </div>

      <div>
        <button className="btn btn-primary" type="submit" disabled={saving}>
          <Save size={15} />
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </div>
    </form>
  );
}
