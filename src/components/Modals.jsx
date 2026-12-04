import React, { useState } from 'react';
import { X, Lock } from 'lucide-react';

export function AuthModal({ open, onClose, onAuthSuccess, authConfig, onForgotPassword, onGoogleSignIn }) {
  const isSupabase = authConfig?.authProvider === 'supabase';
  const [mode, setMode] = useState('login'); // login | register | reset
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  async function handleGoogleClick() {
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(err.message || 'Google sign-in failed');
      setSubmitting(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      if (mode === 'reset') {
        await onForgotPassword(username);
        setInfoMsg('Password reset link sent to your email.');
        return;
      }
      const res = await onAuthSuccess(mode, { username, email: username, displayName, password });
      if (res?.needsEmailConfirmation) {
        setInfoMsg('Account created! Check your email to confirm, then log in.');
        setMode('login');
        return;
      }
      setUsername('');
      setDisplayName('');
      setPassword('');
      onClose();
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="modal-header">
          <h3 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={17} color="var(--accent-gold)" />
            {mode === 'login' ? 'Log In' : mode === 'register' ? 'Create Account' : 'Reset Password'}
          </h3>
          <button className="btn-ghost" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="segmented" style={{ alignSelf: 'flex-start' }}>
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => {
              setMode('login');
              setError('');
              setInfoMsg('');
            }}
          >
            Log In
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'active' : ''}
            onClick={() => {
              setMode('register');
              setError('');
              setInfoMsg('');
            }}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          {isSupabase && mode !== 'reset' && (
            <>
              <button
                type="button"
                className="btn"
                style={{ width: '100%', padding: '9px 13px' }}
                onClick={handleGoogleClick}
                disabled={submitting}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.5 14.6 2.6 12 2.6 6.8 2.6 2.6 6.8 2.6 12s4.2 9.4 9.4 9.4c5.4 0 9-3.8 9-9.1 0-.6-.1-1.1-.2-1.6H12z"
                  />
                  <path
                    fill="#4285F4"
                    d="M21 12.3c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.4-1.1 2.5-2.3 3.2l3.5 2.7c2-1.9 2.3-4.7 2.3-8.2z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M6.4 14.3c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L2.8 6.9C2.2 8.4 1.8 10.1 1.8 12s.4 3.6 1 5.1l3.6-2.8z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 21.4c2.6 0 4.8-.9 6.4-2.4l-3.5-2.7c-.9.6-2.1 1-2.9 1-2.3 0-4.3-1.5-5-3.6l-3.6 2.8c1.6 3.1 4.8 4.9 8.6 4.9z"
                  />
                </svg>
                Continue with Google
              </button>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  fontSize: 11.5,
                  color: 'var(--text-muted)'
                }}
              >
                <span style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
                <span>or</span>
                <span style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
              </div>
            </>
          )}

          <div className="field">
            <label>{isSupabase ? 'Email' : 'Username'}</label>
            <input
              className="input"
              type={isSupabase ? 'email' : 'text'}
              placeholder={isSupabase ? 'you@example.com' : 'e.g. alex_bets'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          {mode === 'register' && (
            <div className="field">
              <label>Display Name (optional)</label>
              <input
                className="input"
                placeholder="e.g. Alex"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
          )}

          {mode !== 'reset' && (
            <div className="field">
              <label>Password</label>
              <input
                className="input"
                type="password"
                placeholder={isSupabase ? 'At least 6 characters' : 'At least 4 characters'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          )}

          {isSupabase && mode === 'login' && (
            <button
              type="button"
              className="btn-ghost"
              style={{ alignSelf: 'flex-start', padding: 0, fontSize: 12, color: 'var(--accent-blue)' }}
              onClick={() => {
                setMode('reset');
                setError('');
                setInfoMsg('');
              }}
            >
              Forgot password?
            </button>
          )}

          {error && (
            <div className="pill rose" style={{ padding: '7px 10px', borderRadius: 6, whiteSpace: 'normal' }}>
              {error}
            </div>
          )}

          {infoMsg && (
            <div className="pill emerald" style={{ padding: '7px 10px', borderRadius: 6, whiteSpace: 'normal' }}>
              {infoMsg}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                ? 'Log In'
                : mode === 'register'
                ? 'Create Account'
                : 'Send Reset Link'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddPuntersModal({ open, onClose, onAdd }) {
  const [handles, setHandles] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bookmaker, setBookmaker] = useState('Multi');
  const [isFavorite, setIsFavorite] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!handles.trim()) return;
    setSubmitting(true);
    try {
      await onAdd({
        handles,
        displayName,
        specialtyBookmaker: bookmaker,
        isFavorite,
        isSelected: true
      });
      setHandles('');
      setDisplayName('');
      setIsFavorite(false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">Add Punter Twitter/X Accounts</h3>
          <button className="btn-ghost" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label>Twitter/X Handles or Profile URLs (one per line or comma-separated)</label>
            <textarea
              className="textarea"
              rows={4}
              placeholder={'@punter_one\nhttps://x.com/punter_two\npunter_three'}
              value={handles}
              onChange={(e) => setHandles(e.target.value)}
              required
            />
          </div>

          <div className="form-row">
            <div className="field">
              <label>Display Name (single handle only)</label>
              <input
                className="input"
                placeholder="Optional friendly name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Primary Bookmaker</label>
              <select
                className="select"
                value={bookmaker}
                onChange={(e) => setBookmaker(e.target.value)}
              >
                <option value="Multi">Multi / Mixed</option>
                <option value="SportyBet">SportyBet</option>
                <option value="Bet9ja">Bet9ja</option>
                <option value="1xBet">1xBet</option>
                <option value="MSport">MSport</option>
                <option value="BetKing">BetKing</option>
                <option value="Betway">Betway</option>
                <option value="Paripesa">Paripesa</option>
                <option value="22Bet">22Bet</option>
                <option value="Betano">Betano</option>
              </select>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={isFavorite}
              onChange={(e) => setIsFavorite(e.target.checked)}
            />
            Pin to Favourite Punters menu
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Adding...' : 'Add & Select for Scan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PasteTweetModal({ punter, onClose, onIngest, onIngestScreenshot }) {
  const [mode, setMode] = useState('text'); // text | screenshot
  const [tweetsText, setTweetsText] = useState('');
  const [imageBase64, setImageBase64] = useState('');
  const [imageName, setImageName] = useState('');
  const [caption, setCaption] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!punter) return null;

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setImageBase64(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === 'text') {
        if (!tweetsText.trim()) return;
        await onIngest(punter.id, tweetsText);
        setTweetsText('');
      } else {
        if (!imageBase64) return;
        await onIngestScreenshot(punter.id, { imageBase64, caption });
        setImageBase64('');
        setImageName('');
        setCaption('');
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">Add Tweet or Screenshot for @{punter.handle}</h3>
          <button className="btn-ghost" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="segmented" style={{ alignSelf: 'flex-start' }}>
          <button
            type="button"
            className={mode === 'text' ? 'active' : ''}
            onClick={() => setMode('text')}
          >
            Paste Tweet Text
          </button>
          <button
            type="button"
            className={mode === 'screenshot' ? 'active' : ''}
            onClick={() => setMode('screenshot')}
          >
            Upload Slip Screenshot
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {mode === 'text' ? (
            <>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Paste one or more tweets (separate multiple tweets with a blank line or <code>---</code>).
                SlipRadar will scan them and extract any booking codes automatically.
              </div>
              <textarea
                className="textarea"
                rows={6}
                placeholder={'SportyBet 5.20 odds today!\nBooking code: BC77X9MP'}
                value={tweetsText}
                onChange={(e) => setTweetsText(e.target.value)}
                required
              />
            </>
          ) : (
            <>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Upload a betting slip screenshot (SportyBet, Stake, 1xBet, Bet9ja, etc.). SlipRadar will
                run OCR and extract the booking code automatically.
              </div>
              <div className="field">
                <label>Screenshot Image</label>
                <input
                  className="input"
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  required={!imageBase64}
                />
                {imageName && (
                  <span style={{ fontSize: 12, color: 'var(--accent-emerald-bright)' }}>
                    Selected: {imageName}
                  </span>
                )}
              </div>
              <div className="field">
                <label>Optional Tweet Caption</label>
                <input
                  className="input"
                  placeholder="Optional text posted with the screenshot"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                />
              </div>
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Scanning...' : mode === 'text' ? 'Scan & Save Codes' : 'Run OCR & Save Code'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
