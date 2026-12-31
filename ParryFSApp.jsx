import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
// The chart library is large, so it loads only when Quick Repay needs it.
const BalanceChart = lazy(() => import('./src/BalanceChart.jsx'));
import FirstHomePlaybookRouter from './src/first-home-playbook/FirstHomePlaybookRouter.jsx';
import Home from './src/Home.jsx';
import Welcome from './src/Welcome.jsx';
import { useScrollToTopOnChange } from './src/useScrollToTopOnChange.js';
import ArticlesPage from './src/articles/ArticlesPage.jsx';
import RelatedArticles from './src/articles/RelatedArticles.jsx';
import { ARTICLES } from './src/articles/index.js';
import PageHero, { heroFor } from './src/PageHero.jsx';
import { SEO_PAGES, applySeo } from './src/seo.js';

// ─── SUPABASE CLIENT ─────────────────────────────────────────────────────────
const SUPABASE_URL = 'https://cpwbixddgcyingntsxci.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNwd2JpeGRkZ2N5aW5nbnRzeGNpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYwNjgzMjksImV4cCI6MjEwMTY0NDMyOX0.-K5k0pyWV_piJCdcwQUiAzUND-PM35VOXSZSaBSbP6g';

const supabase = (() => {
  const headers = { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' };
  
  // Sessions: Supabase access tokens expire after about an hour. We record when
  // the token expires and swap the refresh token for a new one shortly before
  // that, so signed in users aren't silently logged out.
  const storeSession = (s) => {
    const expires_at = s.expires_at ? Number(s.expires_at) : Math.floor(Date.now() / 1000) + Number(s.expires_in || 3600);
    const session = { ...s, expires_at };
    localStorage.setItem('sb_session', JSON.stringify(session));
    return session;
  };

  let refreshing = null;
  const getSession = async () => {
    let s = null;
    try { s = JSON.parse(localStorage.getItem('sb_session')); } catch (e) { s = null; }
    if (!s?.access_token) return null;
    const now = Math.floor(Date.now() / 1000);
    if (s.expires_at && s.expires_at - now > 60) return s;
    if (!s.refresh_token) return s;
    if (!refreshing) {
      refreshing = (async () => {
        try {
          const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
            method: 'POST', headers, body: JSON.stringify({ refresh_token: s.refresh_token }),
          });
          if (!res.ok) { localStorage.removeItem('sb_session'); return null; }
          return storeSession(await res.json());
        } catch (e) {
          return s; // offline: keep the old session and try again next time
        } finally {
          refreshing = null;
        }
      })();
    }
    return refreshing;
  };

  // JWTs use base64url, which atob can't read directly
  const userIdFrom = (session) => {
    if (session.user?.id) return session.user.id;
    const part = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part.padEnd(part.length + (4 - part.length % 4) % 4, '='))).sub;
  };

  const signInWithGoogle = async () => {
    // Remember that this tab started a Google sign-in, so the tokens that come
    // back are accepted. Tokens in a link this tab didn't ask for are ignored.
    try { sessionStorage.setItem('pfs_oauth_started', String(Date.now())); } catch (e) {}
    const redirectUrl = `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(window.location.origin)}`;
    window.location.href = redirectUrl;
  };

  const signInWithEmail = async (email, password, captchaToken) => {
    const body = { email, password };
    if (captchaToken) body.gotrue_meta_security = { captcha_token: captchaToken };
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers,
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (data.access_token) {
      storeSession(data);
      return { data, error: null };
    }
    return { data: null, error: data };
  };

  const signUpWithEmail = async (email, password, captchaToken) => {
    const body = { email, password };
    if (captchaToken) body.gotrue_meta_security = { captcha_token: captchaToken };
    const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST', headers,
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) return { data: null, error: data };
    if (data.access_token) storeSession(data);
    return { data, error: null };
  };

  const signOut = async () => {
    const session = await getSession();
    if (session?.access_token) {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: { ...headers, 'Authorization': `Bearer ${session.access_token}` }
      });
    }
    localStorage.removeItem('sb_session');
  };

  const getUser = async () => {
    const session = await getSession();
    if (!session?.access_token) return null;
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { ...headers, 'Authorization': `Bearer ${session.access_token}` }
    });
    if (!res.ok) { localStorage.removeItem('sb_session'); return null; }
    return await res.json();
  };

  // Only these three figures are ever saved with a scenario. Income, expenses,
  // debts and anything else in the results stay in the browser, so the
  // database never holds them. Don't add to this list without updating the
  // privacy policy.
  const scenarioSummary = (results) => {
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    return { maxLoan: num(results?.maxLoan), maxPurchase: num(results?.maxPurchase), depositPct: num(results?.depositPct) };
  };

  const saveScenario = async (name, results) => {
    const session = await getSession();
    if (!session?.access_token) return { error: 'Not logged in' };
    const res = await fetch(`${SUPABASE_URL}/rest/v1/saved_scenarios`, {
      method: 'POST',
      headers: { ...headers, 'Authorization': `Bearer ${session.access_token}`, 'Prefer': 'return=representation' },
      body: JSON.stringify({ name, inputs: {}, results: scenarioSummary(results), user_id: userIdFrom(session) })
    });
    const data = await res.json();
    return res.ok ? { data, error: null } : { data: null, error: data };
  };

  const getScenarios = async () => {
    const session = await getSession();
    if (!session?.access_token) return { data: [], error: null };
    const res = await fetch(`${SUPABASE_URL}/rest/v1/saved_scenarios?order=created_at.desc`, {
      headers: { ...headers, 'Authorization': `Bearer ${session.access_token}` }
    });
    const data = await res.json();
    return res.ok ? { data, error: null } : { data: [], error: data };
  };

  const deleteScenario = async (id) => {
    const session = await getSession();
    if (!session?.access_token) return { error: 'Not logged in' };
    const res = await fetch(`${SUPABASE_URL}/rest/v1/saved_scenarios?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { ...headers, 'Authorization': `Bearer ${session.access_token}` }
    });
    return res.ok ? { error: null } : { error: 'Failed to delete' };
  };

  // First Home Playbook journey checklist progress, one row per user
  // (upserted on user_id) in a `journey_progress` table: columns user_id
  // (uuid, unique), completed (jsonb), updated_at (timestamptz).
  const saveJourneyProgress = async (completed) => {
    const session = await getSession();
    if (!session?.access_token) return { error: 'Not logged in' };
    const userId = userIdFrom(session);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/journey_progress?on_conflict=user_id`, {
      method: 'POST',
      headers: { ...headers, 'Authorization': `Bearer ${session.access_token}`, 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ user_id: userId, completed, updated_at: new Date().toISOString() })
    });
    const data = await res.json();
    return res.ok ? { data, error: null } : { data: null, error: data };
  };

  const getJourneyProgress = async () => {
    const session = await getSession();
    if (!session?.access_token) return { data: null, error: null };
    const userId = userIdFrom(session);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/journey_progress?user_id=eq.${encodeURIComponent(userId)}&select=completed`, {
      headers: { ...headers, 'Authorization': `Bearer ${session.access_token}` }
    });
    const data = await res.json();
    return res.ok ? { data: data?.[0]?.completed ?? null, error: null } : { data: null, error: data };
  };

  // Key dates from the Journey page (offer accepted to settlement), one row
  // per user in a `key_dates` table (see supabase/key_dates.sql). Only dates
  // and short labels are stored. `sent` is left out on purpose so saving
  // never wipes the record of reminders already emailed.
  const saveKeyDates = async (dates, reminders) => {
    const session = await getSession();
    if (!session?.access_token) return { error: 'Not logged in' };
    const res = await fetch(`${SUPABASE_URL}/rest/v1/key_dates?on_conflict=user_id`, {
      method: 'POST',
      headers: { ...headers, 'Authorization': `Bearer ${session.access_token}`, 'Prefer': 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: userIdFrom(session), dates, reminders: !!reminders, updated_at: new Date().toISOString() })
    });
    return res.ok ? { error: null } : { error: 'Failed to save' };
  };

  const getKeyDates = async () => {
    const session = await getSession();
    if (!session?.access_token) return { data: null, error: null };
    const res = await fetch(`${SUPABASE_URL}/rest/v1/key_dates?user_id=eq.${encodeURIComponent(userIdFrom(session))}&select=dates,reminders`, {
      headers: { ...headers, 'Authorization': `Bearer ${session.access_token}` }
    });
    if (!res.ok) return { data: null, error: 'Failed to load' };
    const data = await res.json();
    return { data: data?.[0] ?? null, error: null };
  };

  // What the last email link was for, so the app can react to it:
  // 'recovery' when a password reset link was opened, 'expired' when an
  // email link had expired or was already used. Several components check for
  // a callback on load, so the result is kept here and announced with an
  // event, and the password screen picks it up whichever one ran first.
  let linkOutcome = null;
  const announceLink = (outcome) => {
    linkOutcome = outcome;
    try { window.dispatchEvent(new CustomEvent('pfs-auth-link', { detail: outcome })); } catch (e) {}
  };
  const takeLinkOutcome = () => { const o = linkOutcome; linkOutcome = null; return o; };

  // Handle OAuth, email confirmation and password reset callbacks
  const handleOAuthCallback = async () => {
    const hash = window.location.hash;
    if (hash && hash.includes('access_token')) {
      const params = new URLSearchParams(hash.substring(1));
      const type = params.get('type');
      // Email links (confirm sign-up, reset password) open in a new tab, so
      // they can't be matched to a request; they are accepted, and the app
      // then shows which account is signed in. Any other sign-in tokens are
      // only accepted when this tab started a Google sign-in in the last 15
      // minutes, so a link carrying someone else's tokens can't sign a
      // visitor into that person's account.
      const emailLink = ['signup', 'recovery', 'magiclink', 'email_change', 'invite'].includes(type);
      let requested = false;
      try {
        const started = Number(sessionStorage.getItem('pfs_oauth_started'));
        requested = started > 0 && Date.now() - started < 15 * 60 * 1000;
        sessionStorage.removeItem('pfs_oauth_started');
      } catch (e) {}
      if (!emailLink && !requested) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        return false;
      }
      const session = {
        access_token: params.get('access_token'),
        refresh_token: params.get('refresh_token'),
        expires_in: params.get('expires_in'),
        expires_at: params.get('expires_at'),
      };
      storeSession(session);
      // Remove the tokens from the address bar and browser history
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      if (type === 'recovery') announceLink('recovery');
      else if (emailLink) announceLink('email-signin');
      return true;
    }
    if (hash && hash.includes('error_code=')) {
      const params = new URLSearchParams(hash.substring(1));
      if (params.get('error_code') === 'otp_expired' || params.get('error') === 'access_denied') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        announceLink('expired');
      }
    }
    return false;
  };

  // Set a new password for the signed-in account (used after a reset link).
  // Supabase applies its own password rules too.
  const updatePassword = async (password) => {
    const session = await getSession();
    if (!session?.access_token) return { error: 'This reset link has expired. Please request a new one from Sign in.' };
    const auth = { ...headers, 'Authorization': `Bearer ${session.access_token}` };
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { method: 'PUT', headers: auth, body: JSON.stringify({ password }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.msg || data.message || data.error_description || 'Could not update your password. Please try again.' };
    // Sign out every other device, in case someone else knew the old password
    try { await fetch(`${SUPABASE_URL}/auth/v1/logout?scope=others`, { method: 'POST', headers: auth }); } catch (e) {}
    return { error: null };
  };

  // Delete the signed-in person's account and everything saved with it (see
  // supabase/delete_my_account.sql). The database works out whose account it
  // is from the sign-in token, so nothing here can name another account.
  const deleteMyAccount = async () => {
    const session = await getSession();
    if (!session?.access_token) return { error: 'Please sign in again, then try once more.' };
    let res;
    try {
      res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/delete_my_account`, {
        method: 'POST',
        headers: { ...headers, 'Authorization': `Bearer ${session.access_token}` },
        body: '{}',
      });
    } catch (e) {
      return { error: "We couldn't reach the server. Check your connection and try again." };
    }
    if (!res.ok) return { error: 'Your account could not be deleted. Please try again, or email dan@parryfs.com and we will do it for you.' };
    // The account is gone. Clear this device too: the sign-in and the copies
    // of key dates and journey ticks kept here for signed-out use.
    for (const k of ['sb_session', 'fhp_key_dates_v1', 'fhp_journey_progress_v1']) {
      try { localStorage.removeItem(k); } catch (e) {}
    }
    return { error: null };
  };

  return { signInWithGoogle, signInWithEmail, signUpWithEmail, signOut, getUser, saveScenario, getScenarios, deleteScenario, saveJourneyProgress, getJourneyProgress, saveKeyDates, getKeyDates, handleOAuthCallback, takeLinkOutcome, updatePassword, deleteMyAccount };
})();

// ─── WINDOW WIDTH HOOK ───────────────────────────────────────────────────────
function useWindowWidth() {
  const [width, setWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1024);
  useEffect(() => {
    const handleResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  return width;
}

// ─── SHARED STYLES ───────────────────────────────────────────────────────────
const C = {
  bg: 'linear-gradient(180deg, #EAF3FD 0%, #F3F7FD 30%, #F7F9FD 60%, #FFFFFF 100%)',
  headerBg: 'linear-gradient(135deg, #DCEAFF 0%, #EAF2FF 100%)',
  cardBg: 'white',
  accent: '#2F6FED',
  accentLight: 'linear-gradient(135deg, #EAF1FE 0%, #F3F7FF 100%)',
  inputBg: '#F2F6FD',
  textPrimary: '#152238',
  textSecondary: '#5C6B85',
  textMuted: '#8494AC',
  borderLight: '#E2EAF7',
  purple: '#2F6FED',
  green: '#2E7D60',
  greenBg: 'linear-gradient(135deg, #C5EEDD 0%, #D5F2E6 100%)',
  greenBorder: '#7CC9A9',
  red: '#C62828',
  redBg: 'linear-gradient(135deg, #F5D6D6 0%, #FADEDE 100%)',
  redBorder: '#E57373',
  orange: '#FF9800',
  orangeBg: 'linear-gradient(135deg, #FFE8CC 0%, #FFF0DD 100%)',
  orangeBorder: '#FFB74D',
  blue: '#2196F3',
  blueBg: 'linear-gradient(135deg, #D4E3FC 0%, #E0EBFC 100%)',
  blueBorder: '#90B4E6',
  // Homepage palette: two quiet colours (sky blue, white) and one loud (red)
  sky: '#1572D3',
  navy: '#0F1E3A',
  red: '#D93A25',
  headingFont: "'Space Grotesk', Inter, system-ui, sans-serif",
};

const card = {
  background: C.cardBg,
  borderRadius: '24px',
  padding: '2rem',
  boxShadow: '0 4px 20px rgba(0,0,0,0.08)',
  marginBottom: '1.5rem',
};

const inputWrap = {
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  background: C.inputBg,
  padding: '1rem 1.25rem',
  borderRadius: '12px',
};

const inputStyle = {
  flex: 1,
  border: 'none',
  background: 'transparent',
  fontSize: '18px',
  fontWeight: '500',
  color: C.textPrimary,
  outline: 'none',
};

const selectStyle = {
  width: '100%',
  background: C.inputBg,
  border: '2px solid transparent',
  padding: '1rem 1.25rem',
  borderRadius: '12px',
  fontSize: '16px',
  fontWeight: '500',
  color: C.textPrimary,
  cursor: 'pointer',
  outline: 'none',
};

const labelStyle = {
  display: 'block',
  fontSize: '14px',
  fontWeight: '500',
  marginBottom: '0.75rem',
  color: C.textPrimary,
};

// The main action on each page. Red is the site's one "loud" colour, kept for
// the thing we want people to click; everything else stays blue and white.
const primaryBtn = {
  background: C.red,
  border: 'none',
  color: 'white',
  padding: '0.875rem 2rem',
  borderRadius: '12px',
  fontSize: '15px',
  fontWeight: '500',
  cursor: 'pointer',
  transition: 'all 0.2s',
  boxShadow: '0 4px 12px rgba(217,58,37,0.25)',
};

const secondaryBtn = {
  background: 'rgba(255,255,255,0.8)',
  border: 'none',
  color: C.textPrimary,
  padding: '0.875rem 2rem',
  borderRadius: '12px',
  fontSize: '15px',
  fontWeight: '500',
  cursor: 'pointer',
  transition: 'all 0.2s',
  boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
};

// ─── HELPERS ─────────────────────────────────────────────────────────────────
const fmtNZD = (v, decimals = 0) =>
  (v ?? 0).toLocaleString('en-NZ', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const parseMoney = (v) => Number(String(v).replace(/[^0-9.-]+/g, '')) || 0;

const fmtInput = (v) => (v ? Number(v).toLocaleString('en-NZ') : '');

const calcPMT = (principal, annualRate, years, periodsPerYear = 12) => {
  if (!principal || !years) return 0;
  const r = annualRate / 100 / periodsPerYear;
  const n = years * periodsPerYear;
  if (r === 0) return principal / n;
  return (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
};

const fmtYrsMonths = (totalMonths) => {
  const y = Math.floor(totalMonths / 12);
  const m = Math.round(totalMonths % 12);
  if (!y && !m) return '0 months';
  if (!y) return `${m} month${m !== 1 ? 's' : ''}`;
  if (!m) return `${y} year${y !== 1 ? 's' : ''}`;
  return `${y} yr${y !== 1 ? 's' : ''} ${m} mo${m !== 1 ? 's' : ''}`;
};

// ─── SHARED FIELD COMPONENTS ─────────────────────────────────────────────────
const MoneyField = ({ label, value, onChange, placeholder = '0', hint }) => (
  <div style={{ marginBottom: '1.5rem' }}>
    <label style={labelStyle}>{label}</label>
    <div style={inputWrap}>
      <span style={{ fontSize: '18px', color: C.textPrimary, fontWeight: '500' }}>$</span>
      <input
        type="text"
        inputMode="numeric"
        value={fmtInput(value)}
        onChange={(e) => onChange(parseMoney(e.target.value))}
        placeholder={placeholder}
        style={inputStyle}
        data-clarity-mask="true"
      />
    </div>
    {hint && <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0.5rem 0 0' }}>{hint}</p>}
  </div>
);

const RateField = ({ label, value, onChange, placeholder = '0.00', hint }) => (
  <div style={{ marginBottom: '1.5rem' }}>
    <label style={labelStyle}>{label}</label>
    <div style={{ display: 'flex', alignItems: 'center', background: C.inputBg, padding: '1rem 1.25rem', borderRadius: '12px', gap: '8px' }}>
      <input
        type="number"
        inputMode="decimal"
        step="0.01"
        value={value || ''}
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
        placeholder={placeholder}
        style={{ flex: 1, border: 'none', background: 'transparent', fontSize: '18px', fontWeight: '500', color: C.textPrimary, outline: 'none', minWidth: 0 }}
      />
      <span style={{ fontSize: '18px', color: C.textPrimary, fontWeight: '500', flexShrink: 0 }}>%</span>
    </div>
    {hint && <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0.5rem 0 0' }}>{hint}</p>}
  </div>
);

const SegmentedToggle = ({ options, value, onChange }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', background: 'white', borderRadius: '10px', padding: '4px', width: 'fit-content', maxWidth: '100%', boxSizing: 'border-box' }}>
    {options.map(opt => (
      <button
        key={opt.value}
        type="button"
        onClick={() => onChange(opt.value)}
        style={{
          background: value === opt.value ? C.red : 'transparent',
          color: value === opt.value ? 'white' : C.textSecondary,
          border: 'none', fontWeight: value === opt.value ? '600' : '500',
          padding: '8px 16px',
          minHeight: '44px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '8px',
          fontSize: '13px',
          cursor: 'pointer',
          transition: 'all 0.15s',
          whiteSpace: 'nowrap',
        }}
      >
        {opt.label}
      </button>
    ))}
  </div>
);

const Disclaimer = () => (
  <div style={{ background: C.inputBg, borderRadius: '12px', padding: '1rem', border: `1px solid ${C.borderLight}`, marginTop: '1.5rem' }}>
    <p style={{ fontSize: '12px', color: C.textSecondary, margin: 0, lineHeight: 1.6 }}>
      <strong>Disclaimer:</strong> This calculator is a guide only. It does not provide financial advice and does not consider your full financial situation. Results are based on the assumptions provided and may differ from actual outcomes. Please consult a professional before making any decisions.
    </p>
  </div>
);

const StatCard = ({ label, value, sub, highlight, onClick, hint }) => (
  <div
    onClick={onClick}
    style={{
      background: highlight ? (highlight === 'green' ? C.greenBg : C.redBg) : C.accentLight,
      borderRadius: '16px',
      padding: '1.5rem',
      border: `2px solid ${highlight ? (highlight === 'green' ? C.greenBorder : C.redBorder) : 'rgba(168,181,229,0.3)'}`,
      cursor: onClick ? 'pointer' : 'default',
      transition: 'all 0.2s',
    }}
    onMouseEnter={(e) => onClick && (e.currentTarget.style.transform = 'translateY(-2px)')}
    onMouseLeave={(e) => onClick && (e.currentTarget.style.transform = 'translateY(0)')}
  >
    <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0 0 0.5rem', fontWeight: '500' }}>{label}</p>
    <p style={{ fontSize: '26px', fontWeight: '500', margin: 0, color: highlight === 'green' ? C.green : highlight === 'red' ? C.red : C.textPrimary }}>
      {value}
    </p>
    {sub && <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0.25rem 0 0' }}>{sub}</p>}
    {hint && <p style={{ fontSize: '12px', color: C.textSecondary, margin: '0.5rem 0 0', display: 'flex', alignItems: 'center', gap: '4px' }}>
      <i className="ti ti-click" style={{ fontSize: '14px' }} /> {hint}
    </p>}
  </div>
);

// ─── AUTH HOOK ───────────────────────────────────────────────────────────────
function useAuth() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // If Supabase can't be reached (e.g. it's paused), carry on signed out
    // rather than leaving the page waiting.
    supabase.handleOAuthCallback()
      .then(() => supabase.getUser())
      .then(u => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const signOut = async () => { await supabase.signOut(); setUser(null); };
  const refreshUser = async () => { const u = await supabase.getUser(); setUser(u); };

  return { user, loading, signOut, refreshUser };
}

// ─── PASSWORD RESET SCREEN ───────────────────────────────────────────────────
// Opens by itself when someone arrives from a password reset email, so they
// can choose a new password. Also explains when an email link has expired.
const passwordRules = (p) => ({
  length: p.length >= 8,
  uppercase: /[A-Z]/.test(p),
  number: /[0-9]/.test(p),
  special: /[^A-Za-z0-9]/.test(p),
});

function PasswordResetModal() {
  const [view, setView] = useState(null); // null | 'recovery' | 'email-signin' | 'expired' | 'done'
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [email, setEmail] = useState('');

  useEffect(() => {
    const pick = () => { const o = supabase.takeLinkOutcome(); if (o) setView(o); };
    pick();
    window.addEventListener('pfs-auth-link', pick);
    return () => window.removeEventListener('pfs-auth-link', pick);
  }, []);

  // Show which account the email link signed in to, so nobody ends up in an
  // account that isn't theirs without noticing.
  useEffect(() => {
    if (view !== 'recovery' && view !== 'email-signin') return;
    let live = true;
    supabase.getUser().then(u => { if (live) setEmail(u?.email || ''); });
    return () => { live = false; };
  }, [view]);

  if (!view) return null;

  const notMe = async () => {
    await supabase.signOut();
    window.location.reload();
  };

  if (view === 'email-signin') {
    return (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2100, padding: '1rem' }}>
        <div role="dialog" aria-modal="true" aria-labelledby="pfs-signin-title" style={{ background: 'white', borderRadius: '24px', padding: 'clamp(1.5rem, 5vw, 2.5rem)', maxWidth: '440px', width: '100%', boxSizing: 'border-box', boxShadow: '0 20px 60px rgba(0,0,0,0.3)', textAlign: 'center' }}>
          <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: C.accentLight, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
            <i className="ti ti-check" style={{ fontSize: '32px', color: C.textPrimary }} />
          </div>
          <h3 id="pfs-signin-title" style={{ fontSize: '20px', fontWeight: '500', margin: '0 0 0.75rem', color: C.textPrimary }}>You're signed in</h3>
          <p style={{ fontSize: '14px', color: C.textSecondary, lineHeight: '1.6', margin: '0 0 1.5rem' }}>
            {email
              ? <>You're signed in as <strong style={{ color: C.textPrimary, overflowWrap: 'anywhere' }}>{email}</strong>. If that isn't your email address, sign out now.</>
              : 'Checking your account...'}
          </p>
          <button onClick={() => setView(null)} style={{ ...primaryBtn, width: '100%' }}>Continue</button>
          <button onClick={notMe} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '14px', marginTop: '1rem', fontWeight: '500', width: '100%' }}>
            That's not me, sign out
          </button>
        </div>
      </div>
    );
  }

  const checks = passwordRules(password);
  const valid = Object.values(checks).every(Boolean);
  const close = () => { setView(null); setPassword(''); setConfirm(''); setError(''); };

  const save = async () => {
    setError('');
    if (!valid) { setError('Please meet all password requirements'); return; }
    if (password !== confirm) { setError("The two passwords don't match"); return; }
    setSaving(true);
    const { error: err } = await supabase.updatePassword(password);
    setSaving(false);
    if (err) { setError(err); return; }
    setPassword(''); setConfirm('');
    setView('done');
  };

  const Check = ({ ok, label }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: ok ? C.green : C.textSecondary }}>
      <i className={`ti ti-${ok ? 'check' : 'circle'}`} style={{ fontSize: '14px' }} />
      {label}
    </div>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2100, padding: '1rem' }}>
      <div role="dialog" aria-modal="true" aria-labelledby="pfs-reset-title" style={{ background: 'white', borderRadius: '24px', padding: 'clamp(1.5rem, 5vw, 2.5rem)', maxWidth: '440px', width: '100%', boxSizing: 'border-box', boxShadow: '0 20px 60px rgba(0,0,0,0.3)', maxHeight: '90dvh', overflowY: 'auto' }}>
        {view === 'recovery' ? (
          <>
            <h3 id="pfs-reset-title" style={{ fontSize: '22px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>Choose a new password</h3>
            <p style={{ fontSize: '14px', color: C.textSecondary, lineHeight: '1.6', margin: '0 0 1.5rem' }}>
              {email
                ? <>Enter a new password for <strong style={{ color: C.textPrimary, overflowWrap: 'anywhere' }}>{email}</strong>. You'll be signed out on any other devices.</>
                : "Enter a new password for your account. You'll be signed out on any other devices."}
            </p>
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>New password</label>
              <div style={{ ...inputWrap, padding: '0.875rem 1rem' }}>
                <input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" style={{ ...inputStyle, fontSize: '15px' }} />
              </div>
            </div>
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>Confirm new password</label>
              <div style={{ ...inputWrap, padding: '0.875rem 1rem' }}>
                <input type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="••••••••" style={{ ...inputStyle, fontSize: '15px' }} onKeyDown={e => e.key === 'Enter' && save()} />
              </div>
            </div>
            {password.length > 0 && (
              <div style={{ background: C.inputBg, borderRadius: '10px', padding: '0.875rem', marginBottom: '1.25rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <Check ok={checks.length} label="8+ characters" />
                <Check ok={checks.uppercase} label="Uppercase letter" />
                <Check ok={checks.number} label="Number" />
                <Check ok={checks.special} label="Special character" />
              </div>
            )}
            {error && <p style={{ fontSize: '13px', color: C.red, margin: '0 0 1rem', padding: '0.75rem', background: '#FFEBEE', borderRadius: '8px' }}>{error}</p>}
            <button onClick={save} disabled={saving} style={{ ...primaryBtn, width: '100%', opacity: saving ? 0.7 : 1 }}>
              {saving ? 'Please wait...' : 'Save new password'}
            </button>
            <button onClick={close} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '14px', marginTop: '1rem', fontWeight: '500', width: '100%' }}>
              Not now
            </button>
            {email && (
              <button onClick={notMe} style={{ background: 'none', border: 'none', color: C.textSecondary, cursor: 'pointer', fontSize: '13px', marginTop: '0.25rem', width: '100%' }}>
                That's not my email, sign out
              </button>
            )}
          </>
        ) : (
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: C.accentLight, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
              <i className={`ti ti-${view === 'done' ? 'check' : 'clock'}`} style={{ fontSize: '32px', color: C.textPrimary }} />
            </div>
            <h3 id="pfs-reset-title" style={{ fontSize: '20px', fontWeight: '500', margin: '0 0 0.75rem', color: C.textPrimary }}>
              {view === 'done' ? 'Password updated' : 'This link has expired'}
            </h3>
            <p style={{ fontSize: '14px', color: C.textSecondary, lineHeight: '1.6', margin: '0 0 1.5rem' }}>
              {view === 'done'
                ? "You're signed in with your new password, and signed out on any other devices."
                : 'Email links only work once and expire after an hour. Open Sign in to request a new one.'}
            </p>
            <button onClick={close} style={{ ...primaryBtn, width: '100%' }}>{view === 'done' ? 'Done' : 'Got it'}</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── AUTH MODAL ──────────────────────────────────────────────────────────────
function AuthModal({ onClose, onSuccess }) {
  const [mode, setMode] = useState('signin'); // signin | signup | forgot | confirm
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState('');
  const [legalView, setLegalView] = useState(null); // null | 'privacy' | 'terms'
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef(null);
  const turnstileWidgetId = useRef(null);

  useEffect(() => {
    if (mode === 'confirm') return;
    setTurnstileToken('');
    const render = () => {
      if (!turnstileRef.current || !window.turnstile) return;
      if (turnstileWidgetId.current !== null) {
        try { window.turnstile.remove(turnstileWidgetId.current); } catch (e) {}
      }
      turnstileWidgetId.current = window.turnstile.render(turnstileRef.current, {
        sitekey: '0x4AAAAAAEMcplqQ59H92Bmy',
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };
    if (window.turnstile) {
      render();
    } else {
      const timer = setInterval(() => { if (window.turnstile) { clearInterval(timer); render(); } }, 100);
      return () => clearInterval(timer);
    }
    return () => {
      if (turnstileWidgetId.current !== null && window.turnstile) {
        try { window.turnstile.remove(turnstileWidgetId.current); } catch (e) {}
        turnstileWidgetId.current = null;
      }
    };
  }, [mode]);

  const resetTurnstile = () => {
    setTurnstileToken('');
    if (turnstileWidgetId.current !== null && window.turnstile) {
      try { window.turnstile.reset(turnstileWidgetId.current); } catch (e) {}
    }
  };

  const passwordChecks = {
    length: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    number: /[0-9]/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };
  const passwordValid = Object.values(passwordChecks).every(Boolean);

  const handleSubmit = async () => {
    setError('');
    if (mode === 'signup' && !passwordValid) { setError('Please meet all password requirements'); return; }
    if (mode === 'signup' && (!firstName.trim() || !lastName.trim())) { setError('Please enter your first and last name'); return; }
    
    setLoading(true);

    if (mode === 'forgot') {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/recover`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        // Back to whichever domain the person is on. It must be on the
        // Supabase redirect allow list, otherwise Supabase uses the Site URL.
        body: JSON.stringify({ email, redirect_to: window.location.origin, gotrue_meta_security: { captcha_token: turnstileToken } })
      });
      setLoading(false);
      if (res.ok) { setMode('confirm'); setConfirmEmail(email); }
      else { setError('Could not send reset email. Please try again.'); resetTurnstile(); }
      return;
    }

    if (mode === 'signup') {
      const { data, error: err } = await supabase.signUpWithEmail(email, password, turnstileToken);
      setLoading(false);
      if (err) {
        const msg = err.msg || err.message || err.error_description || '';
        if (msg.includes('already registered')) setError('An account with this email already exists. Please sign in.');
        else setError(msg || 'Something went wrong. Please try again.');
        resetTurnstile();
        return;
      }
      // Success - show confirmation screen regardless of whether access_token exists
      setConfirmEmail(email);
      setMode('confirm');
      return;
    }

    const { data, error: err } = await supabase.signInWithEmail(email, password, turnstileToken);
    setLoading(false);
    if (err) {
      const msg = err.msg || err.message || err.error_description || '';
      if (msg.includes('Invalid login')) setError('Incorrect email or password. Please try again.');
      else if (msg.includes('Email not confirmed')) setError('Please confirm your email first. Check your inbox.');
      else setError(msg || 'Something went wrong. Please try again.');
      resetTurnstile();
      return;
    }
    onSuccess();
  };

  const CheckItem = ({ ok, label }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: ok ? C.green : C.textSecondary }}>
      <i className={`ti ti-${ok ? 'check' : 'circle'}`} style={{ fontSize: '14px' }} />
      {label}
    </div>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000, padding: '1rem' }} onClick={onClose}>
      <div style={{ background: 'white', borderRadius: '24px', padding: 'clamp(1.5rem, 5vw, 2.5rem)', maxWidth: '440px', width: '100%', boxSizing: 'border-box', boxShadow: '0 20px 60px rgba(0,0,0,0.3)', maxHeight: '90dvh', overflowY: 'auto', overflowX: 'hidden' }} onClick={e => e.stopPropagation()}>
        
        {/* Privacy Policy / Terms of Use sub-view */}
        {legalView ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <button onClick={() => setLegalView(null)} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '14px', fontWeight: '500', padding: 0, display: 'flex', alignItems: 'center', gap: '4px' }}>
                <i className="ti ti-arrow-left" /> Back
              </button>
              <button onClick={onClose} style={{ background: C.inputBg, border: 'none', width: '36px', height: '36px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <i className="ti ti-x" style={{ fontSize: '18px', color: C.textPrimary }} />
              </button>
            </div>
            <h3 style={{ fontSize: '20px', fontWeight: '500', margin: '0 0 1rem', color: C.textPrimary }}>{legalView === 'terms' ? 'Terms of Use' : 'Privacy Policy'}</h3>
            {legalView === 'terms'
              ? <TERMS_OF_USE_CONTENT onNavigate={setLegalView} />
              : <PRIVACY_POLICY_CONTENT onNavigate={setLegalView} />}
          </>
        ) : mode === 'confirm' ? (
          /* Email confirmation / forgot password sent state */
          <>
            <div style={{ textAlign: 'center', padding: '1rem 0' }}>
              <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: C.accentLight, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                <i className="ti ti-mail" style={{ fontSize: '32px', color: C.textPrimary }} />
              </div>
              <h3 style={{ fontSize: '20px', fontWeight: '500', margin: '0 0 0.75rem', color: C.textPrimary }}>
                {mode === 'confirm' && email === confirmEmail && password ? 'Check your email' : 'Reset link sent'}
              </h3>
              <p style={{ fontSize: '14px', color: C.textSecondary, lineHeight: '1.6', margin: '0 0 1.5rem' }}>
                We've sent an email to <strong>{confirmEmail}</strong>.{' '}
                {password ? 'Click the confirmation link to activate your account.' : 'Click the link to reset your password.'}
              </p>
              <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0 0 1.5rem' }}>
                Can't find it? Check your spam folder.
              </p>
              <button onClick={onClose} style={{ ...primaryBtn, width: '100%' }}>Got it</button>
              <button onClick={() => { setMode('signin'); setPassword(''); }} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '14px', marginTop: '1rem', fontWeight: '500' }}>
                Back to sign in
              </button>
            </div>
          </>
        ) : (
          /* Sign in / Sign up form */
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ fontSize: '22px', fontWeight: '500', margin: 0, color: C.textPrimary }}>
                {mode === 'signin' ? 'Sign in' : mode === 'forgot' ? 'Reset password' : 'Create account'}
              </h3>
              <button onClick={onClose} style={{ background: C.inputBg, border: 'none', width: '36px', height: '36px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <i className="ti ti-x" style={{ fontSize: '18px', color: C.textPrimary }} />
              </button>
            </div>

            {mode !== 'forgot' && (
              <>
                <button
                  onClick={() => supabase.signInWithGoogle()}
                  style={{ width: '100%', background: 'white', border: `2px solid ${C.borderLight}`, borderRadius: '12px', padding: '0.875rem', fontSize: '15px', fontWeight: '500', color: C.textPrimary, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', marginBottom: '1.5rem', transition: 'all 0.2s' }}
                  onMouseEnter={e => e.currentTarget.style.borderColor = C.purple}
                  onMouseLeave={e => e.currentTarget.style.borderColor = C.borderLight}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.47 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                  </svg>
                  Continue with Google
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.5rem' }}>
                  <div style={{ flex: 1, height: '1px', background: C.borderLight }} />
                  <span style={{ fontSize: '13px', color: C.textSecondary }}>or</span>
                  <div style={{ flex: 1, height: '1px', background: C.borderLight }} />
                </div>
              </>
            )}

            {/* Name fields for signup */}
            {mode === 'signup' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0.75rem', marginBottom: '1rem' }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ ...labelStyle, marginBottom: '0.5rem', fontSize: '13px' }}>First name</label>
                  <div style={{ ...inputWrap, padding: '0.75rem 1rem' }}>
                    <input type="text" value={firstName} onChange={e => setFirstName(e.target.value)} placeholder="John" style={{ ...inputStyle, fontSize: '14px', minWidth: 0, width: '100%' }} />
                  </div>
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ ...labelStyle, marginBottom: '0.5rem', fontSize: '13px' }}>Last name</label>
                  <div style={{ ...inputWrap, padding: '0.75rem 1rem' }}>
                    <input type="text" value={lastName} onChange={e => setLastName(e.target.value)} placeholder="Smith" style={{ ...inputStyle, fontSize: '14px', minWidth: 0, width: '100%' }} />
                  </div>
                </div>
              </div>
            )}

            <div style={{ marginBottom: '1rem' }}>
              <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>Email</label>
              <div style={{ ...inputWrap, padding: '0.875rem 1rem' }}>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" style={{ ...inputStyle, fontSize: '15px' }} />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div style={{ marginBottom: mode === 'signup' ? '0.75rem' : '1.5rem' }}>
                <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>Password</label>
                <div style={{ ...inputWrap, padding: '0.875rem 1rem' }}>
                  <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" style={{ ...inputStyle, fontSize: '15px' }} onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
                </div>
              </div>
            )}

            {/* Password requirements for signup */}
            {mode === 'signup' && password.length > 0 && (
              <div style={{ background: C.inputBg, borderRadius: '10px', padding: '0.875rem', marginBottom: '1.25rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <CheckItem ok={passwordChecks.length} label="8+ characters" />
                <CheckItem ok={passwordChecks.uppercase} label="Uppercase letter" />
                <CheckItem ok={passwordChecks.number} label="Number" />
                <CheckItem ok={passwordChecks.special} label="Special character" />
              </div>
            )}

            {mode === 'signin' && (
              <div style={{ textAlign: 'right', marginBottom: '1.25rem', marginTop: '-0.5rem' }}>
                <button onClick={() => { setMode('forgot'); setError(''); }} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '13px', fontWeight: '500', padding: 0 }}>
                  Forgot password?
                </button>
              </div>
            )}

            {error && <p style={{ fontSize: '13px', color: C.red, margin: '0 0 1rem', padding: '0.75rem', background: '#FFEBEE', borderRadius: '8px' }}>{error}</p>}

            <div ref={turnstileRef} style={{ marginBottom: '1rem', minHeight: '65px' }} />

            <button
              onClick={handleSubmit}
              disabled={loading || !turnstileToken}
              style={{ ...primaryBtn, width: '100%', opacity: (loading || !turnstileToken) ? 0.7 : 1, cursor: !turnstileToken ? 'not-allowed' : 'pointer' }}
            >
              {loading ? 'Please wait...' : mode === 'signin' ? 'Sign in' : mode === 'forgot' ? 'Send reset link' : 'Create account'}
            </button>

            {mode !== 'forgot' && (
              <p style={{ textAlign: 'center', fontSize: '14px', color: C.textSecondary, marginTop: '1.25rem', marginBottom: 0 }}>
                {mode === 'signin' ? "Don't have an account? " : "Already have an account? "}
                <button onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); }} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontWeight: '500', fontSize: '14px', padding: 0 }}>
                  {mode === 'signin' ? 'Sign up' : 'Sign in'}
                </button>
              </p>
            )}

            {mode === 'forgot' && (
              <p style={{ textAlign: 'center', fontSize: '14px', color: C.textSecondary, marginTop: '1.25rem', marginBottom: 0 }}>
                <button onClick={() => { setMode('signin'); setError(''); }} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontWeight: '500', fontSize: '14px', padding: 0 }}>
                  Back to sign in
                </button>
              </p>
            )}

            <p style={{ textAlign: 'center', fontSize: '12px', color: C.textSecondary, marginTop: '1.25rem', marginBottom: 0 }}>
              By continuing, you agree to our{' '}
              <button onClick={() => setLegalView('terms')} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '12px', padding: 0, textDecoration: 'underline' }}>
                Terms of Use
              </button>
              {' '}and{' '}
              <button onClick={() => setLegalView('privacy')} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '12px', padding: 0, textDecoration: 'underline' }}>
                Privacy Policy
              </button>
              .
            </p>
          </>
        )}
      </div>
    </div>
  );
}

const PRIVACY_POLICY_CONTENT = ({ onNavigate }) => (
  <div style={{ fontSize: '13px', color: '#4a4a68', lineHeight: '1.7' }}>
    <p><strong>Parry Financial Services</strong><br />Last updated: December 2026</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>1. Introduction</h4>
    <p>Parry Financial Services ("we", "us", "our") operates the mortgage calculator tools and First Home Playbook available at parryfs.com, and runs lead forms on Facebook and Instagram. We are committed to protecting your personal information in accordance with the New Zealand Privacy Act 2020.</p>
    <p>This policy explains what information we collect, why we collect it, how we use it, and your rights regarding that information.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>2. Who We Are</h4>
    <p>
      <strong>Business name:</strong> Parry Financial Services<br />
      <strong>Contact:</strong> dan@parryfs.com<br />
      <strong>Location:</strong> Auckland, New Zealand
    </p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>3. What Information We Collect</h4>
    <p><strong>If you use the calculators without an account:</strong><br />We don't collect any personal details. All calculations happen in your browser and no data is stored. We do collect anonymised usage data through Cloudflare Web Analytics and Microsoft Clarity, including session recordings, to understand how people use the site. Financial input fields (like income, debts and property price) are masked in these recordings so the values you enter aren't visible to us.</p>
    <p><strong>Videos:</strong><br />Some First Home Playbook pages include short videos hosted on YouTube. They use YouTube's privacy enhanced mode and nothing loads from YouTube until you press play. Once you play a video, YouTube's own privacy policy applies to that video.</p>
    <p><strong>If you create an account:</strong></p>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li>First and last name</li>
      <li>Email address</li>
      <li>Password (stored as an encrypted hash - we never see your actual password)</li>
      <li>Scenarios you choose to save: the name you give the scenario, your maximum loan, purchase price and deposit percentage. We don't save the income, expenses, debts or age you enter into the calculator</li>
      <li>Key dates you choose to save in the Journey page (such as when your conditions are due and your settlement date), and whether you want email reminders. We store the dates only, not the address or price of the property</li>
      <li>Date and time of account creation and last sign in</li>
    </ul>
    <p><strong>If you sign in with Google:</strong><br />Your name and email address as provided by Google. We do not receive your Google password.</p>
    <p><strong>If you fill in a lead form or sign up to the First Home Playbook:</strong><br />Your name and email address, plus any other answers you give us on the form (for example, your timeframe for buying, deposit situation, or how we can help).</p>
    <p><strong>Automatically collected:</strong><br />Basic usage data, IP address (for security only), browser type and device type.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>4. What We Do Not Collect</h4>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li>Credit card or payment information</li>
      <li>IRD number or tax information</li>
      <li>Bank account details</li>
      <li>Information about specific properties beyond what you enter into the calculator</li>
    </ul>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>5. Why We Collect Your Information</h4>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li>To create and manage your account</li>
      <li>To save and retrieve your calculator scenarios</li>
      <li>To send account confirmation and password reset emails</li>
      <li>To give access to the First Home Playbook</li>
      <li>To contact people about their home buying plans and mortgage advice</li>
      <li>To send occasional emails with tips and updates, where people have opted in</li>
      <li>To improve the calculator tools over time</li>
      <li>To protect against fraud and abuse</li>
    </ul>
    <p>Where people have opted in to marketing, we may use email addresses, in a secure, hashed form, to show relevant ads on Facebook and Instagram.</p>
    <p>Email addresses and names received from Google when you sign in with Google are used only to create and run your account. They are not used to build advertising audiences.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>6. Who We Share Your Information With</h4>
    <p><strong>We do not sell your personal information to anyone, ever.</strong></p>
    <p>We use the following trusted third-party services:</p>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li><strong>Supabase</strong> - Secure database and authentication (Oceania region)</li>
      <li><strong>Google</strong> - Authentication only (if you use Google sign-in)</li>
      <li><strong>Resend</strong> - Sending confirmation and password reset emails, and key date reminders if you turn them on</li>
      <li><strong>Vercel</strong> - Website hosting</li>
      <li><strong>Meta (Facebook and Instagram)</strong> - Running our lead forms, and advertising where people have opted in to marketing</li>
      <li><strong>Microsoft Clarity</strong> - Website analytics, including masked session recordings</li>
      <li><strong>Cloudflare</strong> - Website analytics</li>
    </ul>
    <p>We only share your information with lenders, insurers or other finance providers when we're arranging finance for you, and only with your consent.</p>
    <p>Our use of information received from Google APIs follows the Google API Services User Data Policy, including the Limited Use requirements.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>7. How Long We Keep Your Information</h4>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li>Account information: Until you delete your account</li>
      <li>Saved scenarios: Until you delete them or close your account</li>
      <li>Lead form and Playbook sign up details: Up to two years, unless you become a client (in which case standard client record requirements apply) or ask us to delete them</li>
      <li>Usage logs: 90 days</li>
      <li>Email logs: 30 days</li>
    </ul>
    <p>When you delete your account, all personal information and saved scenarios are permanently deleted within 30 days.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>8. Security</h4>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li>All data transmitted over encrypted HTTPS connections</li>
      <li>Passwords hashed using industry-standard encryption</li>
      <li>Database access protected by Row Level Security (RLS)</li>
      <li>Reputable, security-audited third-party services</li>
    </ul>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>9. Children</h4>
    <p>This service is intended for adults (18 years and over). We do not knowingly collect information from anyone under 18. Contact us at dan@parryfs.com if you believe a minor has created an account.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>10. Your Rights Under the NZ Privacy Act 2020</h4>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li><strong>Access</strong> - Request a copy of the personal information we hold about you</li>
      <li><strong>Correct</strong> - Ask us to correct inaccurate or incomplete information</li>
      <li><strong>Delete</strong> - Request deletion of your account and all associated data</li>
      <li><strong>Withdraw consent</strong> - Delete your account at any time through the app</li>
    </ul>
    <p>You can unsubscribe from marketing emails at any time using the link in the email, or by contacting <strong>dan@parryfs.com</strong>.</p>
    <p>Contact us at <strong>dan@parryfs.com</strong>. We will respond within 20 working days as required by the Privacy Act 2020.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>11. Cookies</h4>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li>Authentication token - Keeps you signed in (Session / 7 days)</li>
      <li>Session data - Security and fraud prevention (Session)</li>
      <li>Microsoft Clarity - Cookies used to understand how people use the site</li>
    </ul>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>12. Disclaimer</h4>
    <p>The calculators on parryfs.com are provided for general information purposes only. They do not constitute financial advice and do not create an adviser/client relationship. Results are estimates based on information you provide and typical bank lending criteria, which may differ from actual bank decisions. For personalised financial advice, please contact a licensed mortgage adviser.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>13. Changes to This Policy</h4>
    <p>We may update this policy from time to time. Continued use of parryfs.com after changes are posted constitutes acceptance of the updated policy. Registered users will be notified of significant changes by email.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>14. Complaints</h4>
    <p>Contact us first at <strong>dan@parryfs.com</strong>. If unsatisfied, you may contact the <strong>Office of the Privacy Commissioner</strong>:</p>
    <ul style={{ paddingLeft: '1.25rem' }}>
      <li>Website: privacy.org.nz</li>
      <li>Phone: 0800 803 909</li>
      <li>Email: enquiries@privacy.org.nz</li>
    </ul>

    <p style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: `1px solid ${C.borderLight}`, fontSize: '12px' }}>
      Parry Financial Services | parryfs.com | dan@parryfs.com | <LegalLink to="terms" onNavigate={onNavigate}>Terms of Use</LegalLink>
    </p>
  </div>
);

// Cross links between the two legal pages. With onNavigate (the /privacy and
// /terms pages, or the AuthModal sub-views) the switch happens in-app;
// without it the plain href does a normal page load.
const LegalLink = ({ to, onNavigate, children }) => (
  <a
    href={`/${to}`}
    onClick={onNavigate ? e => { e.preventDefault(); onNavigate(to); } : undefined}
    style={{ color: C.blue, textDecoration: 'underline' }}
  >
    {children}
  </a>
);

const TERMS_OF_USE_CONTENT = ({ onNavigate }) => (
  <div style={{ fontSize: '13px', color: '#4a4a68', lineHeight: '1.7' }}>
    <p><strong>Parry Financial Services</strong><br />Last updated: October 2026</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>1. About the Tool</h4>
    <p>The mortgage calculator tools and First Home Playbook at parryfs.com (the "Tool") are provided by Parry Financial Services ("we", "us", "our") in New Zealand. By signing in or using the Tool, you agree to these terms. If you do not agree, please do not use the Tool.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>2. General information only</h4>
    <p>The Tool provides general estimates and information only. It is not financial advice, a credit assessment, a loan offer or a pre-approval. Results are based on the information you enter and on assumptions that may differ from any lender's actual policies, which change often. Your real borrowing capacity will depend on a lender's full assessment of your circumstances. If you would like personalised advice, please contact us to arrange a conversation. Personalised advice is only provided after we have assessed your situation directly.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>3. Your account and Google sign in</h4>
    <p>You can create an account with an email and password, or sign in using your Google account. You are responsible for keeping your account secure and for the accuracy of the information you enter. You must be at least 18 years old to use the Tool.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>4. Acceptable use</h4>
    <p>You agree not to misuse the Tool, including by attempting to disrupt it, accessing it by unauthorised means, copying or reselling it, or using it for unlawful purposes.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>5. Privacy</h4>
    <p>We collect and use your personal information as described in our <LegalLink to="privacy" onNavigate={onNavigate}>Privacy Policy</LegalLink>, which forms part of these terms.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>6. Intellectual property</h4>
    <p>The Tool, its design and its content belong to us. You may use it for your own personal, non commercial purposes only.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>7. No guarantees and limits on liability</h4>
    <p>We work to keep the Tool accurate and available, but we do not guarantee that it will be error free, uninterrupted, or that estimates will match what a lender offers. To the extent the law allows, we are not liable for any loss arising from your reliance on the Tool's results or from its unavailability. Nothing in these terms limits any rights you have under the Consumer Guarantees Act 1993 or the Fair Trading Act 1986 that cannot be excluded by law.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>8. Changes and ending access</h4>
    <p>We may update the Tool or these terms from time to time, and the latest version will be published on this page. We may suspend or end access to the Tool at any time. You can stop using it, or delete your account, at any time.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>9. Governing law</h4>
    <p>These terms are governed by the laws of New Zealand, and the New Zealand courts have jurisdiction over any dispute.</p>

    <h4 style={{ color: C.textPrimary, marginTop: '1.5rem' }}>10. Contact</h4>
    <p>
      Parry Financial Services<br />
      Email: <strong>dan@parryfs.com</strong>
    </p>
  </div>
);

function PrivacyPage({ onBack, onNavigate }) {
  return (
    <div>
      <button onClick={onBack} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '14px', fontWeight: '500', padding: 0, marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
        <i className="ti ti-arrow-left" /> Back to parryfs.com
      </button>
      <div style={card}>
        <h1 style={{ fontSize: '24px', fontWeight: '600', margin: '0 0 1.5rem', color: C.textPrimary }}>Privacy Policy</h1>
        <PRIVACY_POLICY_CONTENT onNavigate={onNavigate} />
      </div>
    </div>
  );
}

function TermsPage({ onBack, onNavigate }) {
  return (
    <div>
      <button onClick={onBack} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '14px', fontWeight: '500', padding: 0, marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
        <i className="ti ti-arrow-left" /> Back to parryfs.com
      </button>
      <div style={card}>
        <h1 style={{ fontSize: '24px', fontWeight: '600', margin: '0 0 1.5rem', color: C.textPrimary }}>Terms of Use</h1>
        <TERMS_OF_USE_CONTENT onNavigate={onNavigate} />
      </div>
    </div>
  );
}
function SavedScenarios({ onClose, onLoad }) {
  const [scenarios, setScenarios] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.getScenarios().then(({ data }) => { setScenarios(data || []); setLoading(false); });
  }, []);

  const handleDelete = async (id) => {
    await supabase.deleteScenario(id);
    setScenarios(scenarios.filter(s => s.id !== id));
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000, padding: '1rem' }} onClick={onClose}>
      <div style={{ background: 'white', borderRadius: '24px', padding: '2rem', maxWidth: '560px', width: '100%', maxHeight: '80dvh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <h3 style={{ fontSize: '20px', fontWeight: '500', margin: 0, color: C.textPrimary }}>Saved scenarios</h3>
          <button onClick={onClose} style={{ background: C.inputBg, border: 'none', width: '36px', height: '36px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <i className="ti ti-x" style={{ fontSize: '18px', color: C.textPrimary }} />
          </button>
        </div>

        {loading ? (
          <p style={{ textAlign: 'center', color: C.textSecondary, padding: '2rem 0' }}>Loading...</p>
        ) : scenarios.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2rem 0' }}>
            <i className="ti ti-inbox" style={{ fontSize: '48px', color: C.textSecondary, opacity: 0.3 }} />
            <p style={{ color: C.textSecondary, marginTop: '1rem' }}>No saved scenarios yet. Complete the Borrow Checker and save your results!</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
            {scenarios.map(s => (
              <div key={s.id} style={{ background: C.inputBg, borderRadius: '12px', padding: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                  <div>
                    <h4 style={{ fontSize: '16px', fontWeight: '500', margin: '0 0 0.25rem', color: C.textPrimary }}>{s.name}</h4>
                    <p style={{ fontSize: '12px', color: C.textSecondary, margin: 0 }}>{new Date(s.created_at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button onClick={() => { onLoad(s); onClose(); }} style={{ ...primaryBtn, padding: '0.5rem 1rem', fontSize: '13px' }}>Load</button>
                    <button onClick={() => handleDelete(s.id)} style={{ background: '#FFF0F0', border: 'none', color: C.red, padding: '0.5rem 1rem', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '500' }}>Delete</button>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', fontSize: '12px' }}>
                  <div><span style={{ color: C.textSecondary }}>Maximum loan</span><br /><strong>{s.results?.maxLoan != null ? `$${s.results.maxLoan.toLocaleString('en-NZ')}` : 'Not saved'}</strong></div>
                  <div><span style={{ color: C.textSecondary }}>Purchase price</span><br /><strong>{s.results?.maxPurchase != null ? `$${s.results.maxPurchase.toLocaleString('en-NZ')}` : 'Not saved'}</strong></div>
                  <div><span style={{ color: C.textSecondary }}>Deposit</span><br /><strong>{s.results?.depositPct != null ? `${s.results.depositPct.toFixed(1)}%` : 'Not saved'}</strong></div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── DELETE ACCOUNT ──────────────────────────────────────────────────────────
// Deletes the account and everything saved with it, after the person types
// DELETE to confirm. The privacy policy promises this can be done in the app.
function DeleteAccountModal({ email, onClose, onDeleted }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const ready = typed.trim().toUpperCase() === 'DELETE';

  const confirmDelete = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    const { error: err } = await supabase.deleteMyAccount();
    setBusy(false);
    if (err) { setError(err); return; }
    setDone(true);
  };

  const finish = () => { if (done) onDeleted(); else onClose(); };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2100, padding: '1rem' }} onClick={busy ? undefined : finish}>
      <div role="dialog" aria-modal="true" aria-labelledby="pfs-delete-title" style={{ background: 'white', borderRadius: '24px', padding: 'clamp(1.5rem, 5vw, 2.5rem)', maxWidth: '440px', width: '100%', boxSizing: 'border-box', boxShadow: '0 20px 60px rgba(0,0,0,0.3)', maxHeight: '90dvh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
        {done ? (
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: C.accentLight, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
              <i className="ti ti-check" style={{ fontSize: '32px', color: C.textPrimary }} />
            </div>
            <h3 id="pfs-delete-title" style={{ fontSize: '20px', fontWeight: '500', margin: '0 0 0.75rem', color: C.textPrimary }}>Your account has been deleted</h3>
            <p style={{ fontSize: '14px', color: C.textSecondary, lineHeight: '1.6', margin: '0 0 1.5rem' }}>
              Your account and everything saved with it are gone, and you won't get any more reminder emails. You can still use every calculator without an account.
            </p>
            <button onClick={finish} style={{ ...primaryBtn, width: '100%' }}>Close</button>
          </div>
        ) : (
          <>
            <h3 id="pfs-delete-title" style={{ fontSize: '22px', fontWeight: '500', margin: '0 0 0.75rem', color: C.textPrimary }}>Delete your account?</h3>
            <p style={{ fontSize: '14px', color: C.textSecondary, lineHeight: '1.6', margin: '0 0 1rem' }}>
              This permanently deletes the account for <strong style={{ color: C.textPrimary, overflowWrap: 'anywhere' }}>{email}</strong>, along with your saved scenarios, journey checklist and key dates, and stops any reminder emails. It can't be undone.
            </p>
            <label htmlFor="pfs-delete-confirm" style={{ ...labelStyle, marginBottom: '0.5rem' }}>Type DELETE to confirm</label>
            <div style={{ ...inputWrap, padding: '0.875rem 1rem', marginBottom: '1rem' }}>
              <input id="pfs-delete-confirm" type="text" autoComplete="off" autoCapitalize="characters" value={typed} onChange={e => setTyped(e.target.value)} placeholder="DELETE" style={{ ...inputStyle, fontSize: '15px' }} onKeyDown={e => e.key === 'Enter' && confirmDelete()} />
            </div>
            {error && <p style={{ fontSize: '13px', color: C.red, margin: '0 0 1rem', padding: '0.75rem', background: '#FFEBEE', borderRadius: '8px' }}>{error}</p>}
            <button onClick={confirmDelete} disabled={!ready || busy} style={{ ...primaryBtn, width: '100%', opacity: (!ready || busy) ? 0.5 : 1, cursor: (!ready || busy) ? 'not-allowed' : 'pointer' }}>
              {busy ? 'Deleting...' : 'Delete my account'}
            </button>
            <button onClick={onClose} disabled={busy} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', fontSize: '14px', marginTop: '1rem', fontWeight: '500', width: '100%' }}>
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ─── USER MENU ───────────────────────────────────────────────────────────────
function UserMenu({ user, onSignOut, onSavedScenarios }) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const initial = (user?.email || '?')[0].toUpperCase();

  return (
    <div style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{
          width: '36px', height: '36px', borderRadius: '50%',
          background: 'white', border: 'none', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '14px', fontWeight: '700', color: C.textPrimary,
          flexShrink: 0
        }}
      >
        {initial}
      </button>

      {open && (
        <>
          {/* Backdrop to close menu */}
          <div style={{ position: 'fixed', inset: 0, zIndex: 99 }} onClick={() => setOpen(false)} />
          <div style={{
            position: 'absolute', top: '44px', right: 0,
            background: 'white', borderRadius: '12px',
            boxShadow: '0 8px 30px rgba(0,0,0,0.15)',
            minWidth: '200px', zIndex: 100,
            overflow: 'hidden'
          }}>
            <div style={{ padding: '0.875rem 1rem', borderBottom: `1px solid ${C.borderLight}` }}>
              <p style={{ fontSize: '12px', color: C.textSecondary, margin: 0 }}>Signed in as</p>
              <p style={{ fontSize: '13px', fontWeight: '500', color: C.textPrimary, margin: '0.25rem 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user?.email}</p>
            </div>
            <button
              onClick={() => { setOpen(false); onSavedScenarios(); }}
              style={{ width: '100%', background: 'none', border: 'none', padding: '0.875rem 1rem', textAlign: 'left', cursor: 'pointer', fontSize: '14px', color: C.textPrimary, display: 'flex', alignItems: 'center', gap: '10px' }}
              onMouseEnter={e => e.currentTarget.style.background = C.inputBg}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}
            >
              <i className="ti ti-bookmark" style={{ fontSize: '16px', color: C.textSecondary }} />
              Saved scenarios
            </button>
            <button
              onClick={() => { setOpen(false); onSignOut(); }}
              style={{ width: '100%', background: 'none', border: 'none', padding: '0.875rem 1rem', textAlign: 'left', cursor: 'pointer', fontSize: '14px', color: C.red, display: 'flex', alignItems: 'center', gap: '10px', borderTop: `1px solid ${C.borderLight}` }}
              onMouseEnter={e => e.currentTarget.style.background = '#FFF0F0'}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}
            >
              <i className="ti ti-logout" style={{ fontSize: '16px' }} />
              Sign out
            </button>
            <button
              onClick={() => { setOpen(false); setDeleting(true); }}
              style={{ width: '100%', background: 'none', border: 'none', padding: '0.75rem 1rem', textAlign: 'left', cursor: 'pointer', fontSize: '13px', color: C.textSecondary, display: 'flex', alignItems: 'center', gap: '10px', borderTop: `1px solid ${C.borderLight}` }}
              onMouseEnter={e => e.currentTarget.style.background = C.inputBg}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}
            >
              <i className="ti ti-trash" style={{ fontSize: '16px' }} />
              Delete my account
            </button>
          </div>
        </>
      )}

      {deleting && (
        <DeleteAccountModal
          email={user?.email}
          onClose={() => setDeleting(false)}
          onDeleted={() => { setDeleting(false); onSignOut(); }}
        />
      )}
    </div>
  );
}

// ─── TOP NAV ─────────────────────────────────────────────────────────────────
// Every page has its own address so links can be shared and bookmarked.
const TAB_PATHS = {
  home: '/',
  borrow: '/borrow-checker',
  repayment: '/loan-repayment',
  quickrepay: '/quick-repay',
  comparison: '/mortgage-comparison',
  breakeven: '/break-even',
  costtowait: '/cost-to-wait',
  'first-home-playbook': '/first-home-playbook',
  welcome: '/welcome',
  articles: '/articles',
  privacy: '/privacy',
  terms: '/terms',
};

function tabFromPath(path) {
  if (path.startsWith('/first-home-playbook')) return 'first-home-playbook';
  const found = Object.entries(TAB_PATHS).find(([id, p]) => p !== '/' && (path === p || path.startsWith(p + '/')));
  return found ? found[0] : 'home';
}

const MORE_TOOLS = [
  { id: 'repayment', label: 'Loan Repayment', icon: 'ti-calculator' },
  { id: 'quickrepay', label: 'Quick Repay', icon: 'ti-trending-up' },
  { id: 'comparison', label: 'Mortgage Comparison', icon: 'ti-arrows-exchange' },
  { id: 'breakeven', label: 'Break Even', icon: 'ti-scale' },
  { id: 'costtowait', label: 'Cost to Wait', icon: 'ti-clock' },
];

const NAV_LINKS = [
  { label: 'Your journey', path: '/first-home-playbook/journey', isActive: (p) => p.startsWith('/first-home-playbook/journey') },
  { label: 'Know your numbers', path: '/borrow-checker', isActive: (p) => p.startsWith('/borrow-checker') || p.startsWith('/first-home-playbook/calculator') },
  { label: 'The Playbook', path: '/first-home-playbook', isActive: (p) => p.startsWith('/first-home-playbook') && !/^\/first-home-playbook\/(journey|calculator|book-a-call)/.test(p) },
  // Shown once there is at least one article to read.
  ...(ARTICLES.length ? [{ label: 'Articles', path: '/articles', isActive: (p) => p.startsWith('/articles') }] : []),
];

const NavLink = ({ to, go, children, style, onClick }) => (
  <a
    href={to}
    onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      if (onClick) onClick();
      go(to);
    }}
    style={style}
  >
    {children}
  </a>
);

const TopNav = ({ path, go, user, authLoading, onSignIn, onSignOut, onSavedScenarios }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);
  const isMobile = useWindowWidth() < 1080; // the full menu needs about 1060px
  const moreActive = MORE_TOOLS.some(t => path.startsWith(TAB_PATHS[t.id]));

  useEffect(() => { setMenuOpen(false); setMoreOpen(false); }, [path]);
  useEffect(() => {
    if (!moreOpen) return;
    const close = (e) => { if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [moreOpen]);

  const linkStyle = (active) => ({
    color: 'white', opacity: active ? 1 : 0.85, textDecoration: 'none', fontSize: '15px',
    fontWeight: active ? 600 : 500, padding: '0.5rem 0', whiteSpace: 'nowrap',
    borderBottom: active ? '2px solid white' : '2px solid transparent',
  });
  const planBtn = { background: C.red, color: 'white', textDecoration: 'none', padding: '0.7rem 1.15rem', borderRadius: '999px', fontSize: '14px', fontWeight: 600, whiteSpace: 'nowrap' };
  const account = user ? (
    <UserMenu user={user} onSignOut={onSignOut} onSavedScenarios={onSavedScenarios} />
  ) : (
    // Kept in place but invisible while the sign-in check runs, so a signed-in
    // visitor doesn't see "Sign in" flash before their menu appears.
    <button onClick={onSignIn} aria-hidden={authLoading || undefined} tabIndex={authLoading ? -1 : undefined} style={{ background: 'white', border: 'none', color: C.navy, padding: '0.6rem 1.1rem', borderRadius: '999px', cursor: 'pointer', fontSize: '14px', fontWeight: 600, whiteSpace: 'nowrap', visibility: authLoading ? 'hidden' : 'visible' }}>
      Sign in
    </button>
  );

  return (
    <nav aria-label="Main" style={{ background: C.sky, position: 'sticky', top: 0, zIndex: 100, width: '100%', boxShadow: '0 2px 16px rgba(15,30,58,0.12)' }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', alignItems: 'center', gap: '1.5rem', padding: isMobile ? '0.75rem 1rem' : '0.9rem 1.5rem' }}>
        {/* App name as real text (Google OAuth branding checks the home page for it) */}
        <NavLink to="/" go={go} style={{ color: 'white', textDecoration: 'none', fontFamily: C.headingFont, fontWeight: 700, fontSize: isMobile ? '17px' : '19px', whiteSpace: 'nowrap', marginRight: 'auto' }}>
          First Home Playbook
        </NavLink>

        {!isMobile && (
          <>
            {NAV_LINKS.map(l => <NavLink key={l.path} to={l.path} go={go} style={linkStyle(l.isActive(path))}>{l.label}</NavLink>)}
            <div ref={moreRef} style={{ position: 'relative' }}>
              <button onClick={() => setMoreOpen(o => !o)} aria-expanded={moreOpen} style={{ ...linkStyle(moreActive), background: 'none', border: 'none', borderBottom: moreActive ? '2px solid white' : '2px solid transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontFamily: 'inherit' }}>
                More tools <i className="ti ti-chevron-down" style={{ fontSize: '14px' }} />
              </button>
              {moreOpen && (
                <div style={{ position: 'absolute', top: 'calc(100% + 10px)', right: 0, background: 'white', borderRadius: '14px', boxShadow: '0 12px 40px rgba(15,30,58,0.18)', padding: '0.5rem', minWidth: '230px', zIndex: 200 }}>
                  {MORE_TOOLS.map(t => (
                    <NavLink key={t.id} to={TAB_PATHS[t.id]} go={go} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '0.7rem 0.85rem', borderRadius: '10px', color: C.navy, textDecoration: 'none', fontSize: '14px', fontWeight: path.startsWith(TAB_PATHS[t.id]) ? 600 : 500, background: path.startsWith(TAB_PATHS[t.id]) ? C.inputBg : 'transparent' }}>
                      <i className={`ti ${t.icon}`} style={{ fontSize: '17px', color: C.accent }} /> {t.label}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
            {/* White outline, so red stays for the main action on the page itself */}
            <NavLink to="/first-home-playbook/book-a-call" go={go} style={{ ...planBtn, background: 'transparent', border: '1px solid white' }}>Get your plan</NavLink>
            {account}
          </>
        )}

        {isMobile && (
          <button onClick={() => setMenuOpen(o => !o)} aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} style={{ width: '44px', height: '44px', borderRadius: '12px', border: 'none', background: 'rgba(255,255,255,0.18)', color: 'white', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <i className={`ti ${menuOpen ? 'ti-x' : 'ti-menu-2'}`} style={{ fontSize: '22px' }} />
          </button>
        )}
      </div>

      {isMobile && menuOpen && (
        <div style={{ background: 'white', borderTop: `1px solid ${C.borderLight}`, padding: '0.75rem 1rem 1.25rem', boxShadow: '0 12px 30px rgba(15,30,58,0.15)', maxHeight: 'calc(100vh - 68px)', overflowY: 'auto' }}>
          {[{ label: 'Home', path: '/', isActive: (p) => p === '/' }, ...NAV_LINKS].map(l => (
            <NavLink key={l.path} to={l.path} go={go} style={{ display: 'block', padding: '0.9rem 0.5rem', color: C.navy, textDecoration: 'none', fontSize: '16px', fontWeight: l.isActive(path) ? 700 : 500, borderBottom: `1px solid ${C.borderLight}` }}>{l.label}</NavLink>
          ))}
          <p style={{ margin: '1rem 0.5rem 0.25rem', fontSize: '12px', fontWeight: 600, color: C.textSecondary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>More tools</p>
          {MORE_TOOLS.map(t => (
            <NavLink key={t.id} to={TAB_PATHS[t.id]} go={go} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '0.75rem 0.5rem', color: C.navy, textDecoration: 'none', fontSize: '15px', fontWeight: path.startsWith(TAB_PATHS[t.id]) ? 700 : 500 }}>
              <i className={`ti ${t.icon}`} style={{ fontSize: '18px', color: C.accent }} /> {t.label}
            </NavLink>
          ))}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', marginTop: '1rem' }}>
            <NavLink to="/first-home-playbook/book-a-call" go={go} style={{ ...planBtn, flex: 1, textAlign: 'center', padding: '0.95rem', borderRadius: '12px', fontSize: '15px' }}>Get your plan</NavLink>
            <div style={{ background: C.sky, borderRadius: '999px', padding: '4px' }}>{account}</div>
          </div>
        </div>
      )}
    </nav>
  );
};

// ─── 1. BORROW CHECKER ───────────────────────────────────────────────────────
// Shown with the Borrow Checker results. It's the one red button on that screen,
// so saving uses the quieter white button. A real link, so it also works with a
// middle click.
const BOOK_A_CALL_PATH = '/first-home-playbook/book-a-call';
function TalkItThrough({ onTalk, title, text, label, isMobile }) {
  return (
    <div style={{ background: C.navy, borderRadius: '16px', padding: isMobile ? '1.25rem' : '1.5rem', marginBottom: '1.5rem', display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'stretch' : 'center', gap: isMobile ? '1rem' : '1.5rem', textAlign: 'left' }}>
      <div style={{ flex: 1 }}>
        <h3 style={{ fontSize: '18px', fontWeight: '600', margin: '0 0 0.35rem', color: 'white' }}>{title}</h3>
        <p style={{ fontSize: '14px', color: '#C2CDE2', margin: 0, lineHeight: 1.6 }}>{text}</p>
      </div>
      <a
        href={BOOK_A_CALL_PATH}
        onClick={(e) => { if (!onTalk || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); onTalk(); }}
        style={{ ...primaryBtn, boxShadow: 'none', fontSize: '16px', fontWeight: '600', padding: '0.95rem 1.5rem', textDecoration: 'none', textAlign: 'center', whiteSpace: 'nowrap' }}
      >
        {label}
      </a>
    </div>
  );
}

function BorrowChecker({ onSavePrompt, onSave, onTalk }) {
  const windowWidth = useWindowWidth();
  const isMobile = windowWidth < 768;
  const [page, setPage] = useState(1);
  const [showCover, setShowCover] = useState(true);
  const totalPages = 5;
  const stepsTopRef = useRef(null);
  useScrollToTopOnChange(stepsTopRef, showCover ? 0 : page);

  const [purchasePrice, setPurchasePrice] = useState(650000);
  const [deposit, setDeposit] = useState(0);
  const [mode, setMode] = useState('discover'); // Only 'discover' is offered now; 'know' (property in mind) path removed from the UI
  const [depositKiwiSaver, setDepositKiwiSaver] = useState(0);
  const [depositSavings, setDepositSavings] = useState(0);
  const [depositGift, setDepositGift] = useState(0);
  const [depositOther, setDepositOther] = useState(0);
  const [maxBorrowing, setMaxBorrowing] = useState(null);
  const [applicationType, setApplicationType] = useState('single');
  const [isFirstHomeBuyer, setIsFirstHomeBuyer] = useState(true); // The site is for first home buyers, so start ticked (this also shows the KiwiSaver box)
  const [dependents, setDependents] = useState(0);
  const [applicantAge, setApplicantAge] = useState('');
  const [partnerAge, setPartnerAge] = useState('');
  const [baseSalary, setBaseSalary] = useState(0); // Starts blank so nobody gets a result based on a salary they didn't enter
  const [variableIncome, setVariableIncome] = useState(0);
  const [kiwiSaverRate, setKiwiSaverRate] = useState(3.5);
  const [hasStudentLoan, setHasStudentLoan] = useState(false);
  const [partnerBaseSalary, setPartnerBaseSalary] = useState(0);
  const [partnerVariableIncome, setPartnerVariableIncome] = useState(0);
  const [partnerKiwiSaverRate, setPartnerKiwiSaverRate] = useState(3.5);
  const [partnerHasStudentLoan, setPartnerHasStudentLoan] = useState(false);
  const [salaryMode, setSalaryMode] = useState('gross');
  const [netIncomeAmount, setNetIncomeAmount] = useState(0);
  const [netIncomeFreq, setNetIncomeFreq] = useState('weekly');
  const [partnerSalaryMode, setPartnerSalaryMode] = useState('gross');
  const [partnerNetIncomeAmount, setPartnerNetIncomeAmount] = useState(0);
  const [partnerNetIncomeFreq, setPartnerNetIncomeFreq] = useState('weekly');
  const [hasGovtIncome, setHasGovtIncome] = useState(false);
  const [wffAmount, setWffAmount] = useState(0);
  const [wffFreq, setWffFreq] = useState('weekly');
  const [partnerWffAmount, setPartnerWffAmount] = useState(0);
  const [partnerWffFreq, setPartnerWffFreq] = useState('weekly');
  const [childSupportReceivedAmount, setChildSupportReceivedAmount] = useState(0);
  const [childSupportReceivedFreq, setChildSupportReceivedFreq] = useState('weekly');
  const [partnerChildSupportReceivedAmount, setPartnerChildSupportReceivedAmount] = useState(0);
  const [partnerChildSupportReceivedFreq, setPartnerChildSupportReceivedFreq] = useState('weekly');
  const [nzSuperAmount, setNzSuperAmount] = useState(0);
  const [nzSuperMode, setNzSuperMode] = useState('gross');
  const [partnerNzSuperAmount, setPartnerNzSuperAmount] = useState(0);
  const [partnerNzSuperMode, setPartnerNzSuperMode] = useState('gross');
  // Boarder income has no gross/net toggle by design - board payments aren't taxable income,
  // so the gross/net distinction that applies to salary, NZ Super etc. doesn't apply here.
  const [numBoarders, setNumBoarders] = useState(0);
  const [boarderWeeklyIncome, setBoarderWeeklyIncome] = useState(0);
  const [creditCardLimit, setCreditCardLimit] = useState(0);
  const [bnplLimit, setBnplLimit] = useState(0);
  const [otherMonthlyLoans, setOtherMonthlyLoans] = useState(0);
  const [declaredExpenses, setDeclaredExpenses] = useState(0);
  const [showExpenseCalc, setShowExpenseCalc] = useState(false);
  const [expenseItems, setExpenseItems] = useState({
    homeContentsInsurance: { amount: '', freq: 'monthly' },
    lifeDisabilityIncome: { amount: '', freq: 'monthly' },
    powerGas: { amount: '', freq: 'monthly' },
    phoneInternet: { amount: '', freq: 'monthly' },
    transportFuel: { amount: '', freq: 'monthly' },
    groceries: { amount: '', freq: 'monthly' },
    education: { amount: '', freq: 'monthly' },
    childcare: { amount: '', freq: 'monthly' },
    childSupport: { amount: '', freq: 'monthly' },
    clothingPersonalCare: { amount: '', freq: 'monthly' },
    donationsTithing: { amount: '', freq: 'monthly' },
    entertainmentRecreation: { amount: '', freq: 'monthly' },
    healthMedicalInsurance: { amount: '', freq: 'monthly' },
    otherLiving: { amount: '', freq: 'monthly' },
  });

  const expenseLabels = {
    homeContentsInsurance: 'Home & contents insurance',
    lifeDisabilityIncome: 'Life, disability & income protection',
    powerGas: 'Power & gas',
    phoneInternet: 'Phone & internet',
    transportFuel: 'Transport & fuel',
    groceries: 'Groceries',
    education: 'Education',
    childcare: 'Childcare',
    childSupport: 'Child support',
    clothingPersonalCare: 'Clothing & personal care',
    donationsTithing: 'Donations & tithing',
    entertainmentRecreation: 'Entertainment & recreation',
    healthMedicalInsurance: 'Health & medical insurance',
    otherLiving: 'Other living expenses',
  };

  const ADDITIONAL_EXPENSE_KEYS = ['entertainmentRecreation', 'donationsTithing', 'childSupport', 'otherLiving'];

  const toMonthly = (amount, freq) => {
    const num = parseFloat(amount) || 0;
    if (freq === 'weekly') return num * 52 / 12;
    if (freq === 'fortnightly') return num * 26 / 12;
    return num;
  };

  const totalExpenses = Object.values(expenseItems).reduce((sum, item) => sum + toMonthly(item.amount, item.freq), 0);
  
  const coreExpenses = Object.entries(expenseItems)
    .filter(([key]) => !ADDITIONAL_EXPENSE_KEYS.includes(key))
    .reduce((sum, [, item]) => sum + toMonthly(item.amount, item.freq), 0);

  const additionalExpenses = Object.entries(expenseItems)
    .filter(([key]) => ADDITIONAL_EXPENSE_KEYS.includes(key))
    .reduce((sum, [, item]) => sum + toMonthly(item.amount, item.freq), 0);

  const applyExpenses = () => {
    setDeclaredExpenses(Math.round(totalExpenses));
    setShowExpenseCalc(false);
  };

  const updateExpenseItem = (key, field, value) => {
    setExpenseItems(prev => ({ ...prev, [key]: { ...prev[key], [field]: value } }));
  };
  const [results, setResults] = useState(null);
  const [validationError, setValidationError] = useState(null);
  const [showRepayCalc, setShowRepayCalc] = useState(false);
  const [showDepositOptions, setShowDepositOptions] = useState(false);
  const [showUmiBreakdown, setShowUmiBreakdown] = useState(false);
  const [calcLoanAmount, setCalcLoanAmount] = useState(0);
  const [calcRate, setCalcRate] = useState(6.5);
  const [calcTerm, setCalcTerm] = useState(30);

  // Total household income across every source (salary/wages, government income, boarders) -
  // used to catch the "nothing entered" case regardless of which income type it came from,
  // so e.g. a NZ Super-only applicant with $0 salary still passes.
  function hasAnyIncome() {
    const primaryIncome = salaryMode === 'net'
      ? (parseFloat(netIncomeAmount) || 0)
      : (parseFloat(baseSalary) || 0) + (parseFloat(variableIncome) || 0);
    const partnerIncome = applicationType === 'joint'
      ? (partnerSalaryMode === 'net'
          ? (parseFloat(partnerNetIncomeAmount) || 0)
          : (parseFloat(partnerBaseSalary) || 0) + (parseFloat(partnerVariableIncome) || 0))
      : 0;
    const govtIncome = hasGovtIncome
      ? (parseFloat(wffAmount) || 0) + (parseFloat(childSupportReceivedAmount) || 0) + (parseFloat(nzSuperAmount) || 0)
        + (applicationType === 'joint'
            ? (parseFloat(partnerWffAmount) || 0) + (parseFloat(partnerChildSupportReceivedAmount) || 0) + (parseFloat(partnerNzSuperAmount) || 0)
            : 0)
      : 0;
    const boarderIncome = numBoarders > 0 ? (parseFloat(boarderWeeklyIncome) || 0) : 0;
    return (primaryIncome + partnerIncome + govtIncome + boarderIncome) > 0;
  }

  useEffect(() => {
    if (page === 5) {
      if (mode === 'know' && (!purchasePrice || purchasePrice <= 0)) {
        setValidationError('Enter a purchase price on the first step to see your results.');
        setResults(null);
        return;
      }
      if (!hasAnyIncome()) {
        setValidationError('Enter at least one source of income to see your results.');
        setResults(null);
        setMaxBorrowing(null);
        return;
      }
      setValidationError(null);
      if (mode === 'discover') {
        calculateMaxBorrowing();
      } else {
        calculate();
      }
    }
  }, [page, purchasePrice, deposit, applicationType, isFirstHomeBuyer, dependents, applicantAge, partnerAge,
    baseSalary, variableIncome, kiwiSaverRate, hasStudentLoan,
    partnerBaseSalary, partnerVariableIncome, partnerKiwiSaverRate, partnerHasStudentLoan,
    salaryMode, netIncomeAmount, netIncomeFreq, partnerSalaryMode, partnerNetIncomeAmount, partnerNetIncomeFreq,
    hasGovtIncome, wffAmount, wffFreq, partnerWffAmount, partnerWffFreq,
    childSupportReceivedAmount, childSupportReceivedFreq, partnerChildSupportReceivedAmount, partnerChildSupportReceivedFreq,
    nzSuperAmount, nzSuperMode, partnerNzSuperAmount, partnerNzSuperMode,
    numBoarders, boarderWeeklyIncome, creditCardLimit, bnplLimit, otherMonthlyLoans, declaredExpenses, additionalExpenses, mode]);

  useEffect(() => {
    if (results) {
      setCalcLoanAmount(results.loan);
      setCalcRate(6.5);
      setCalcTerm(30);
    }
  }, [results]);

  useEffect(() => {
    if (maxBorrowing && maxBorrowing.canBorrow) {
      setCalcLoanAmount(maxBorrowing.maxLoan);
      setCalcRate(6.5);
      setCalcTerm(30);
    }
  }, [maxBorrowing]);

  function calcNetIncome(gross, ksRate) {
    if (!gross) return 0;
    const acc = Math.min(gross, 156641) * 0.0175;
    const brackets = [
      { lower: 0, upper: 15600, rate: 0.105 },
      { lower: 15600, upper: 53500, rate: 0.175 },
      { lower: 53500, upper: 78100, rate: 0.30 },
      { lower: 78100, upper: 180000, rate: 0.33 },
      { lower: 180000, upper: Infinity, rate: 0.39 },
    ];
    let tax = 0;
    for (const b of brackets) {
      if (gross > b.lower) tax += (Math.min(gross, b.upper) - b.lower) * b.rate;
    }
    // IETC (Independent Earner Tax Credit) - matches ASB calculator
    // Full credit $520 for incomes $24,000 - $66,000
    // Phases out at 13 cents per dollar between $66,000 and $70,000
    // No credit above $70,000 or below $24,000
    let ietc = 0;
    if (gross >= 24000 && gross < 66000) {
      ietc = 520;
    } else if (gross >= 66000 && gross < 70000) {
      ietc = Math.max(0, 520 - (gross - 66000) * 0.13);
    }
    return gross - tax - acc + ietc - gross * (ksRate / 100);
  }

  // Inverts calcNetIncome via bisection - estimates the gross salary that would produce a given
  // take-home pay at a given KiwiSaver rate. Used only for eligibility/gate checks (KO threshold,
  // DTI, GLEE floor) that are legislated on gross income; an approximation when income is entered
  // as net, since real take-home pay may reflect deductions (student loan, secondary tax, etc.)
  // this formula doesn't model.
  function grossUpIncome(netAnnual, ksRate) {
    if (!netAnnual || netAnnual <= 0) return 0;
    let lo = 0, hi = Math.max(netAnnual * 2, 300000);
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (calcNetIncome(mid, ksRate) < netAnnual) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // Monthly net salary when that applicant is in Net (take-home) mode. Returns null in Gross mode.
  function salaryNetMonthly(isPartner) {
    const smode = isPartner ? partnerSalaryMode : salaryMode;
    if (smode !== 'net') return null;
    const amt = isPartner ? partnerNetIncomeAmount : netIncomeAmount;
    const freq = isPartner ? partnerNetIncomeFreq : netIncomeFreq;
    return toMonthly(amt, freq);
  }

  // Annualised gross-equivalent used for KO threshold / DTI / GLEE floor calcs, which need a "gross" figure
  // regardless of whether the applicant entered gross or net income.
  function salaryGrossEquivalentAnnual(isPartner, shadedVarForApplicant) {
    const smode = isPartner ? partnerSalaryMode : salaryMode;
    if (smode === 'net') {
      const ksRate = isPartner ? partnerKiwiSaverRate : kiwiSaverRate;
      return grossUpIncome(salaryNetMonthly(isPartner) * 12, ksRate);
    }
    const base = isPartner ? partnerBaseSalary : baseSalary;
    return base + shadedVarForApplicant;
  }

  // Monthly non-taxable/govt income for one applicant: WFF + child support received + NZ Super.
  function govtIncomeMonthlyFor(isPartner) {
    if (!hasGovtIncome) return 0;
    const wffAmt = isPartner ? partnerWffAmount : wffAmount;
    const wffFq = isPartner ? partnerWffFreq : wffFreq;
    const csAmt = isPartner ? partnerChildSupportReceivedAmount : childSupportReceivedAmount;
    const csFq = isPartner ? partnerChildSupportReceivedFreq : childSupportReceivedFreq;
    const superAmt = isPartner ? partnerNzSuperAmount : nzSuperAmount;
    const superMode = isPartner ? partnerNzSuperMode : nzSuperMode;

    const wffMonthly = toMonthly(wffAmt, wffFq);
    const csMonthly = toMonthly(csAmt, csFq);
    const superMonthly = superMode === 'gross'
      ? calcNetIncome(superAmt * 26, 0) / 12
      : toMonthly(superAmt, 'fortnightly');

    return wffMonthly + csMonthly + superMonthly;
  }

  // Annual gross-equivalent NZ Super for one applicant, or 0 if none/not applicable.
  // NZ Super is taxable income and counts toward Kainga Ora / DTI gross income tests, unlike
  // WFF and child support received, which are non-taxable and excluded from those tests.
  function nzSuperGrossAnnualFor(isPartner) {
    if (!hasGovtIncome) return 0;
    const amt = isPartner ? partnerNzSuperAmount : nzSuperAmount;
    const mode = isPartner ? partnerNzSuperMode : nzSuperMode;
    if (!amt) return 0;
    return mode === 'gross' ? amt * 26 : grossUpIncome(amt * 26, 0);
  }

  function calculate() {
    const loan = purchasePrice - deposit;
    const lvr = (loan / purchasePrice) * 100;

    const shadedVar = salaryMode === 'net' ? 0 : variableIncome * 0.8;
    const shadedPVar = (applicationType === 'joint' && partnerSalaryMode !== 'net') ? partnerVariableIncome * 0.8 : 0;

    const primaryGross = salaryGrossEquivalentAnnual(false, shadedVar);
    const partnerGross = applicationType === 'joint' ? salaryGrossEquivalentAnnual(true, shadedPVar) : 0;
    const primaryGrossWithSuper = primaryGross + nzSuperGrossAnnualFor(false);
    const partnerGrossWithSuper = partnerGross + (applicationType === 'joint' ? nzSuperGrossAnnualFor(true) : 0);
    const totalBase = primaryGrossWithSuper + partnerGrossWithSuper;

    // Kāinga Ora eligibility: $95k single, $150k single with dependants, $150k joint
    const isKO = isFirstHomeBuyer && checkKaingaOraIncomeCap({ applicationType, baseSalary: primaryGrossWithSuper, partnerBaseSalary: partnerGrossWithSuper, dependents });

    // Minimum deposit:
    // 5%  - Kainga Ora eligible
    // 10% - standard low deposit (non-KO, banks will lend but limited options)
    // 20% - full standard lending, all bank options available
    const minDepPct = isKO ? 5 : 10;
    const minDep = purchasePrice * (minDepPct / 100);
    const depPass = deposit >= minDep;
    const isFullDeposit = deposit >= purchasePrice * 0.20;

    const cappedBoarder = Math.min(boarderWeeklyIncome, 240);
    const shadedBoarder = cappedBoarder * 52 * numBoarders * 0.8;
    const usableGross = totalBase + shadedBoarder;

    const primaryNet = salaryMode === 'net' ? salaryNetMonthly(false) * 12 : calcNetIncome(baseSalary + shadedVar, kiwiSaverRate);
    const partnerNet = applicationType === 'joint'
      ? (partnerSalaryMode === 'net' ? salaryNetMonthly(true) * 12 : calcNetIncome(partnerBaseSalary + shadedPVar, partnerKiwiSaverRate))
      : 0;
    // Boarder income - 80% shade already applied, no additional tax deduction
    const boarderNet = shadedBoarder / 12;
    const govtMonthly = govtIncomeMonthlyFor(false) + (applicationType === 'joint' ? govtIncomeMonthlyFor(true) : 0);
    const netMonthly = (primaryNet + partnerNet) / 12 + boarderNet + govtMonthly;

    const gleeFloor = 829 + (applicationType === 'single' ? 430 : 860) + dependents * 161 + Math.round((usableGross / 12) * 0.07);

    // Core declared expenses (compared against GLEE floor)
    // Additional expenses (entertainment, donations, child support) always added on top
    const coreDeclared = Math.round(declaredExpenses - additionalExpenses);
    const livingExp = Math.max(coreDeclared, gleeFloor) + Math.round(additionalExpenses);
    const usingGlee = Math.max(coreDeclared, gleeFloor) === gleeFloor;

    const ccExp = creditCardLimit * 0.038;
    const bnplExp = bnplLimit * 0.05;
    const slThreshold = 24128;
    const slMonthly = (hasStudentLoan && salaryMode !== 'net' && primaryGross > slThreshold ? (primaryGross - slThreshold) * 0.12 / 12 : 0)
                    + (partnerHasStudentLoan && partnerSalaryMode !== 'net' && partnerGross > slThreshold ? (partnerGross - slThreshold) * 0.12 / 12 : 0);

    const totalDebt = loan + creditCardLimit + bnplLimit;
    const dti = usableGross > 0 ? totalDebt / usableGross : 0;
    const dtiPass = dti <= 6.0;

    // Loan term calculation
    // KO: hard cap, loan must mature before age 72, use older borrower
    // Standard: 30 years always (banks handle age case-by-case)
    const primaryAge = parseInt(applicantAge) || 0;
    const partnerAgeInt = parseInt(partnerAge) || 0;
    const olderAge = applicationType === 'joint' ? Math.max(primaryAge, partnerAgeInt) : primaryAge;
    const koLoanTerm = olderAge > 0 ? Math.min(30, Math.max(1, 72 - olderAge)) : 30;
    const loanTerm = isKO && olderAge > 0 ? koLoanTerm : 30;
    const isOver55 = olderAge >= 55 && !isKO;

    const monthlyRate = 0.07 / 12;
    const n = loanTerm * 12;
    const stressedPmt = loan > 0 ? (loan * monthlyRate * Math.pow(1 + monthlyRate, n)) / (Math.pow(1 + monthlyRate, n) - 1) : 0;
    const umi = netMonthly - stressedPmt - livingExp - ccExp - bnplExp - slMonthly - otherMonthlyLoans;

    const isKO2 = isKO;
    let reqUmi = 350, umiStatus = 'standard';
    if (!isFullDeposit) {
      reqUmi = isKO ? 350 : 600;
      umiStatus = isKO ? 'kainga_ora' : 'challenging';
    }
    const umiPass = umi >= reqUmi;

    const feedback = [];
    
    const hasExistingDebt = creditCardLimit > 0 || bnplLimit > 0 || otherMonthlyLoans > 0;
    const debtAdvice = hasExistingDebt 
      ? 'Consider reducing existing debts or looking at a lower purchase price to improve your position.'
      : 'Consider increasing your deposit or looking at a lower purchase price to improve your position.';

    // Status banner - exactly one, chosen by priority:
    // 1. deposit below minimum, 2. servicing (DTI or UMI) fails,
    // 3. under 20% deposit with servicing passing, 4. fully mortgage ready
    if (!depPass) {
      const shortfall = minDep - deposit;
      feedback.push(isKO
        ? { type: 'info', title: 'You qualify for Kāinga Ora First Home Loan', message: `Great news! You're eligible for a Kāinga Ora First Home Loan with just a 5% deposit. You'll need to save an additional $${fmtNZD(shortfall)} to meet this requirement.` }
        : { type: 'danger', title: 'Deposit too low', message: `You'll need a minimum 10% deposit ($${fmtNZD(minDep)}) to be considered for a mortgage on this property. You're $${fmtNZD(shortfall)} short.` }
      );
    } else if (!dtiPass) {
      if (isKO && !umiPass) {
        // Merge DTI and KO UMI fail into single message
        feedback.push({ type: 'warning', title: 'Loan amount too high', message: `The mortgage is too large relative to your income. Even with Kāinga Ora eligibility, the repayments can't be serviced at this price. ${debtAdvice}` });
      } else {
        feedback.push(hasExistingDebt
          ? { type: 'warning', title: 'Debt levels', message: 'Your total debt (including this mortgage) is higher than banks typically allow. Consider paying down existing debts or increasing your deposit to lower the loan amount.' }
          : { type: 'warning', title: 'Loan amount too high', message: 'The mortgage loan is too large relative to your income. Consider increasing your deposit or looking at a lower-priced property.' }
        );
      }
    } else if (!umiPass) {
      if (isKO) {
        feedback.push({ type: 'warning', title: 'Almost there', message: `You qualify for a Kāinga Ora First Home Loan based on your deposit and income (minimum 5%, $${fmtNZD(minDep)}), but your monthly budget is a little tight. ${debtAdvice}` });
      } else if (!isFullDeposit) {
        feedback.push({ type: 'warning', title: 'Deposit and servicing need attention', message: `With less than 20% deposit and a tight monthly budget, lending options are limited. ${debtAdvice}`, expandable: !hasExistingDebt });
      } else {
        feedback.push({ type: 'warning', title: 'Strong deposit, servicing needs work', message: `Your deposit is solid but your monthly budget is too tight for banks to lend comfortably. ${debtAdvice}` });
      }
    } else if (isKO) {
      feedback.push({ type: 'success', title: 'Kāinga Ora ready!', message: `Excellent! You meet all the criteria for a Kāinga Ora First Home Loan. Your minimum deposit is 5% ($${fmtNZD(minDep)}) and you have $${fmtNZD(deposit)}. You're ready to start house hunting with confidence.` });
    } else if (!isFullDeposit) {
      feedback.push({ type: 'success', title: "You're mortgage ready, with fewer lenders", message: `Your servicing is strong. Your minimum deposit is 10% ($${fmtNZD(minDep)}) and you have $${fmtNZD(deposit)}. With less than 20% deposit you'll have a smaller choice of lenders and may pay a low equity margin, but you can start house hunting.`, expandable: true });
    } else {
      feedback.push({ type: 'success', title: "You're mortgage ready!", message: "Great news! With a strong 20%+ deposit and solid servicing, you'll have excellent lending options across all major banks." });
    }

    // Living expenses floor notification
    // gleeFloor is a bank-minimum for CORE expenses only, so it must be compared against
    // coreDeclared (not the full declaredExpenses, which also includes entertainment,
    // donations, child support etc. - additionalExpenses is always added on top of whichever
    // of the two is used, so it isn't part of this comparison either way).
    if (usingGlee) {
      feedback.push({ type: 'info', title: 'Living expenses adjusted', message: `Banks use standard minimum living costs of $${fmtNZD(gleeFloor)} per month for your core expenses, which is higher than the $${fmtNZD(coreDeclared)} you declared. Combined with your other declared expenses, this calculation uses $${fmtNZD(livingExp)} per month in total.` });
    }

    // Over 55 note for standard lending
    if (isOver55) {
      feedback.push({ type: 'info', title: 'Age consideration', message: `As you're 55 or over, your mortgage adviser will need to document a retirement repayment strategy as part of your application. This is standard practice and doesn't prevent you from borrowing.` });
    }

    setResults({ loan, lvr, depPass, minDep, minDepPct, isFullDeposit, netMonthly, dti, dtiPass, stressedPmt, loanTerm, isOver55, livingExp, ccExp, bnplExp, slMonthly, umi, reqUmi, umiPass, umiStatus, isKO, feedback, usingGlee });
  }

  // The borrowing calculation. Its inputs are named exactly like the form's
  // values, so the body below reads (and works) the same as before; the
  // insights just run it again with one of these changed.
  function computeMaxBorrowing({ deposit, creditCardLimit, bnplLimit, otherMonthlyLoans, numBoarders, boarderWeeklyIncome }) {
    const shadedVar = salaryMode === 'net' ? 0 : variableIncome * 0.8;
    const shadedPVar = (applicationType === 'joint' && partnerSalaryMode !== 'net') ? partnerVariableIncome * 0.8 : 0;

    const primaryGross = salaryGrossEquivalentAnnual(false, shadedVar);
    const partnerGross = applicationType === 'joint' ? salaryGrossEquivalentAnnual(true, shadedPVar) : 0;
    const primaryGrossWithSuper = primaryGross + nzSuperGrossAnnualFor(false);
    const partnerGrossWithSuper = partnerGross + (applicationType === 'joint' ? nzSuperGrossAnnualFor(true) : 0);
    const totalBase = primaryGrossWithSuper + partnerGrossWithSuper;

    const primaryNet = salaryMode === 'net' ? salaryNetMonthly(false) * 12 : calcNetIncome(baseSalary + shadedVar, kiwiSaverRate);
    const partnerNet = applicationType === 'joint'
      ? (partnerSalaryMode === 'net' ? salaryNetMonthly(true) * 12 : calcNetIncome(partnerBaseSalary + shadedPVar, partnerKiwiSaverRate))
      : 0;
    const boarderNet = (Math.min(boarderWeeklyIncome, 240) * 52 * numBoarders * 0.8) / 12;
    const govtMonthly = govtIncomeMonthlyFor(false) + (applicationType === 'joint' ? govtIncomeMonthlyFor(true) : 0);
    const netMonthly = (primaryNet + partnerNet) / 12 + boarderNet + govtMonthly;

    const usableGross = totalBase;
    const gleeFloor = 829 + (applicationType === 'single' ? 430 : 860) + dependents * 161 + Math.round((usableGross / 12) * 0.07);
    const coreDeclared = Math.round(declaredExpenses - additionalExpenses);
    const livingExp = Math.max(coreDeclared, gleeFloor) + Math.round(additionalExpenses);

    const ccExp = creditCardLimit * 0.038;
    const bnplExp = bnplLimit * 0.05;
    const slThreshold = 24128;
    const primarySL = hasStudentLoan && salaryMode !== 'net' ? Math.max(0, (primaryGross - slThreshold) * 0.12 / 12) : 0;
    const partnerSL = partnerHasStudentLoan && partnerSalaryMode !== 'net' ? Math.max(0, (partnerGross - slThreshold) * 0.12 / 12) : 0;
    const slMonthly = primarySL + partnerSL;

    const isKO = isFirstHomeBuyer && checkKaingaOraIncomeCap({ applicationType, baseSalary: primaryGrossWithSuper, partnerBaseSalary: totalBase - primaryGrossWithSuper, dependents });

    const primaryAge = parseInt(applicantAge) || 0;
    const partnerAgeInt = parseInt(partnerAge) || 0;
    const olderAge = applicationType === 'joint' ? Math.max(primaryAge, partnerAgeInt) : primaryAge;
    const loanTerm = isKO && olderAge > 0 ? Math.min(30, Math.max(1, 72 - olderAge)) : 30;
    const n = loanTerm * 12;
    const r = 0.07 / 12;
    const maxLoanFromDTI = usableGross * 6 - creditCardLimit - bnplLimit;

    // Deposit cap: banks need at least 5% deposit (Kainga Ora First Home Loan) or 10% otherwise,
    // so the deposit limits the purchase price to deposit / minDepPct, and the loan to that less the deposit.
    const minDepPct = isKO ? 0.05 : 0.10;
    const maxLoanFromDeposit = Math.max(0, deposit / minDepPct - deposit);

    // The <20%-deposit servicing buffer ($600 vs $350) depends on the resulting purchase
    // price's LVR, but that price is what we're solving for here (unlike Know-price mode,
    // where price is a known input) - so resolve it with a small fixed-point loop instead of
    // assuming the loose (>=20%) buffer applies regardless of the deposit actually entered.
    function maxLoanFor(reqUmi) {
      const availableForMortgage = netMonthly - livingExp - ccExp - bnplExp - slMonthly - otherMonthlyLoans - reqUmi;
      if (availableForMortgage <= 0) return 0;
      const maxLoanFromServicing = availableForMortgage * (Math.pow(1 + r, n) - 1) / (r * Math.pow(1 + r, n));
      return Math.max(0, Math.min(maxLoanFromServicing, maxLoanFromDTI, maxLoanFromDeposit));
    }

    let reqUmi = 350; // optimistic starting guess - refined below if it turns out deposit is <20%
    let maxLoan = maxLoanFor(reqUmi);
    for (let i = 0; i < 5; i++) {
      const maxPurchaseGuess = maxLoan + deposit;
      const depositPctGuess = maxPurchaseGuess > 0 ? (deposit / maxPurchaseGuess) * 100 : 0;
      const nextReqUmi = isKO ? 350 : (depositPctGuess >= 20 ? 350 : 600);
      if (nextReqUmi === reqUmi) break;
      reqUmi = nextReqUmi;
      maxLoan = maxLoanFor(reqUmi);
    }

    if (maxLoan <= 0) {
      return { maxLoan: 0, maxPurchase: deposit, canBorrow: false, tips: [], noDeposit: deposit <= 0 };
    }

    const limitedByDeposit = maxLoan >= maxLoanFromDeposit - 1;
    const maxPurchase = maxLoan + deposit;

    const tips = [];

    if (creditCardLimit > 0) {
      const ccImpact = creditCardLimit * 0.038 * (Math.pow(1 + r, n) - 1) / (r * Math.pow(1 + r, n));
      tips.push({ type: 'credit_card', message: `Reducing or closing your credit card limits could increase your borrowing capacity by approximately $${fmtNZD(Math.round(ccImpact / 1000) * 1000)}. Contact your bank to reduce limits on cards you don't fully use.` });
    }

    if (bnplLimit > 0) {
      const bnplImpact = bnplLimit * 0.05 * (Math.pow(1 + r, n) - 1) / (r * Math.pow(1 + r, n));
      tips.push({ type: 'bnpl', message: `Closing your Buy Now Pay Later accounts (Afterpay, Laybuy etc.) could increase your borrowing capacity by approximately $${fmtNZD(Math.round(bnplImpact / 1000) * 1000)}. These are easy to close online.` });
    }

    const currentDepositPct = maxPurchase > 0 ? (deposit / maxPurchase) * 100 : 0;

    return { maxLoan: Math.round(maxLoan), maxPurchase: Math.round(maxPurchase), canBorrow: maxLoan > 0, tips, depositPct: currentDepositPct, isKO, loanTerm, netMonthly, livingExp, limitedByDeposit, minDepPct: minDepPct * 100,
      limitedByIncomeCap: !limitedByDeposit && maxLoan >= maxLoanFromDTI - 1 };
  }

  function calculateMaxBorrowing() {
    const inputs = { deposit, creditCardLimit, bnplLimit, otherMonthlyLoans, numBoarders, boarderWeeklyIncome };
    const result = computeMaxBorrowing(inputs);
    result.insights = result.canBorrow ? borrowingInsights(inputs, result) : null;
    setMaxBorrowing(result);
  }

  // "What's shaping your number": runs the same calculation again with one
  // thing changed and reports the difference. Nothing here changes the result.
  function borrowingInsights(inputs, base) {
    const roundK = (n) => Math.round(n / 1000) * 1000;
    const gainFrom = (change) => {
      const r = computeMaxBorrowing({ ...inputs, ...change });
      return { loan: roundK(r.maxLoan - base.maxLoan), purchase: roundK(r.maxPurchase - base.maxPurchase) };
    };

    const limit = base.limitedByDeposit ? 'deposit' : base.limitedByIncomeCap ? 'income-cap' : 'servicing';

    const levers = [];
    if (inputs.otherMonthlyLoans > 0) {
      levers.push({ debt: true, icon: 'ti-car', label: `Paying off your car or personal loans ($${fmtNZD(inputs.otherMonthlyLoans)} a month)`, ...gainFrom({ otherMonthlyLoans: 0 }) });
    }
    if (inputs.creditCardLimit > 0) {
      levers.push({ debt: true, icon: 'ti-credit-card', label: `Closing your $${fmtNZD(inputs.creditCardLimit)} of credit card limits`, ...gainFrom({ creditCardLimit: 0 }) });
    }
    if (inputs.bnplLimit > 0) {
      levers.push({ debt: true, icon: 'ti-device-mobile', label: 'Closing your Buy Now Pay Later accounts', ...gainFrom({ bnplLimit: 0 }) });
    }
    if (!(Number(inputs.numBoarders) > 0)) {
      levers.push({ icon: 'ti-home', label: 'Taking in a boarder paying $200 a week', ...gainFrom({ numBoarders: 1, boarderWeeklyIncome: 200 }), note: 'Lenders treat boarder income differently, so check with an adviser.' });
    }
    levers.push({ icon: 'ti-pig-money', label: 'Saving another $10,000 of deposit', ...gainFrom({ deposit: (inputs.deposit || 0) + 10000 }), deposit: true });

    // Only show changes that make a real difference
    const shown = levers.filter((l) => l.purchase >= 5000);
    const debtsHeldBack = limit === 'deposit' && levers.some((l) => l.debt);

    // What a 20% deposit would look like. At 20% the calculation uses a smaller
    // buffer, so the loan can go up as well. That means 20% of today's maximum
    // price isn't enough: find the loan at the smaller buffer first (by running
    // the calculation with a very large deposit), then the deposit that is 20%.
    // Left out when the deposit is what's holding the result back, as 20% is
    // usually a long way off and "What's setting your limit" covers it.
    let twenty = null;
    if (limit !== 'deposit' && base.depositPct < 20) {
      const loanAtTwenty = computeMaxBorrowing({ ...inputs, deposit: 100000000 }).maxLoan;
      const target = Math.ceil(loanAtTwenty / 4 / 1000) * 1000;
      const r = computeMaxBorrowing({ ...inputs, deposit: target });
      if (r.canBorrow && r.depositPct >= 20 && target > inputs.deposit) {
        twenty = { deposit: target, more: roundK(target - inputs.deposit), loan: roundK(r.maxLoan), purchase: roundK(r.maxPurchase), loanGoesUp: r.maxLoan - base.maxLoan >= 1000 };
      }
    }

    return { limit, levers: shown, debtsHeldBack, twenty };
  }

  const ProgressBar = () => (
    <div>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '0.75rem' }}>
        {[1,2,3,4,5].map(p => (
          <div key={p} style={{ flex: 1, height: '6px', borderRadius: '3px', background: p <= page ? C.accent : 'rgba(21,34,56,0.12)', transition: 'background 0.3s' }} />
        ))}
      </div>
      <p style={{ fontSize: '13px', color: C.textSecondary, margin: 0, textAlign: 'center' }}>Step {page} of {totalPages}</p>
    </div>
  );

  const Nav = () => (
    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2rem', gap: '1rem' }}>
      <button onClick={() => setPage(Math.max(1, page - 1))} style={{ ...secondaryBtn, opacity: page === 1 ? 0 : 1, pointerEvents: page === 1 ? 'none' : 'auto' }}>
        <i className="ti ti-arrow-left" style={{ marginRight: '6px' }} /> Back
      </button>
      {page < totalPages
        ? <button onClick={() => setPage(page + 1)} style={primaryBtn}>Continue <i className="ti ti-arrow-right" style={{ marginLeft: '6px' }} /></button>
        : <button onClick={() => { setPage(1); setResults(null); setMaxBorrowing(null); }} style={secondaryBtn}>Start Over</button>
      }
    </div>
  );

  const fmtType = (t) => ({ success: C.greenBg, danger: C.redBg, warning: C.orangeBg, info: C.blueBg }[t]);
  const fmtBorder = (t) => ({ success: C.greenBorder, danger: C.redBorder, warning: C.orangeBorder, info: C.blueBorder }[t]);
  const fmtIcon = (t) => ({ success: '#4CAF50', danger: '#F44336', warning: '#FF9800', info: '#2196F3' }[t]);
  const fmtIconName = (t) => ({ success: 'check', danger: 'alert-circle', warning: 'alert-triangle', info: 'info-circle' }[t]);

  if (showCover) {
    return (
      <div>
        <div style={{ ...card, padding: isMobile ? '1.5rem' : '2.5rem' }}>
          <h2 style={{ fontFamily: C.headingFont, fontSize: isMobile ? '26px' : '32px', fontWeight: 700, color: C.navy, lineHeight: 1.15, margin: '0 0 0.6rem' }}>Four short steps</h2>
          <p style={{ fontSize: '17px', color: C.textSecondary, lineHeight: 1.6, margin: '0 0 1.5rem' }}>Rough numbers are fine. The closer they are, the closer your result will be. It helps to know:</p>
          <ul style={{ listStyle: 'none', margin: '0 0 1.75rem', padding: 0, display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, minmax(0, 1fr))', gap: isMobile ? '1rem' : '1.25rem 2rem' }}>
            {[
              ['ti-wallet', 'Your deposit', 'KiwiSaver, savings and any help from family'],
              ['ti-cash', 'Your income', 'Your pay before tax, from a recent payslip'],
              ['ti-credit-card', 'Your debts', 'Credit card limits (not balances) and loan repayments'],
              ['ti-shopping-cart', 'Your living costs', "There's a calculator to help if you're not sure"],
            ].map(([icon, title, text]) => (
              <li key={title} style={{ display: 'flex', gap: '0.85rem', alignItems: 'flex-start' }}>
                <i className={`ti ${icon}`} aria-hidden="true" style={{ fontSize: '24px', color: C.sky, flexShrink: 0 }} />
                <div>
                  <p style={{ fontSize: '17px', fontWeight: 600, color: C.navy, margin: 0 }}>{title}</p>
                  <p style={{ fontSize: '15px', color: C.textSecondary, lineHeight: 1.5, margin: '0.1rem 0 0' }}>{text}</p>
                </div>
              </li>
            ))}
          </ul>
          <button onClick={() => setShowCover(false)} style={{ ...primaryBtn, boxShadow: 'none', width: '100%', fontSize: '18px', fontWeight: 600, padding: '1rem 1.5rem' }}>Get started</button>
          <p style={{ fontSize: '14px', color: C.textSecondary, margin: '1.25rem 0 0', lineHeight: 1.6 }}>
            This calculator is a guide only. Results are based on the information you provide and typical bank lending criteria. They do not constitute financial advice and may differ from actual bank decisions. For personalised advice, speak with a mortgage adviser.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div ref={stepsTopRef}>
      <div style={{ ...card, padding: '1.25rem 1.5rem', marginBottom: '1rem' }}>
        <ProgressBar />
      </div>

      <div style={{ ...card, padding: isMobile ? '1.5rem 1.25rem' : '2.5rem' }}>
        {/* PAGE 1 */}
        {page === 1 && (
          <div>
            <>
                <h2 style={{ fontSize: '22px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>Tell us about your deposit</h2>
                <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 2rem' }}>Break down where your deposit is coming from</p>

                {/* First home buyer checkbox */}
                <div style={{ background: C.inputBg, padding: '1.25rem', borderRadius: '12px', marginBottom: '1.5rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={isFirstHomeBuyer} onChange={e => {
                      setIsFirstHomeBuyer(e.target.checked);
                      // Unticking hides the KiwiSaver box, so take it out of the total too
                      if (!e.target.checked) { setDepositKiwiSaver(0); setDeposit(depositSavings + depositGift + depositOther); }
                    }} style={{ width: '20px', height: '20px', cursor: 'pointer' }} />
                    <div>
                      <span style={{ fontWeight: '500', color: C.textPrimary, display: 'block', marginBottom: '0.25rem' }}>I'm buying my first home</span>
                      <span style={{ fontSize: '13px', color: C.textSecondary }}>First home buyers may qualify for Kāinga Ora and lower deposit requirements</span>
                    </div>
                  </label>
                </div>

                {/* KiwiSaver - only shown for first home buyers */}
                {isFirstHomeBuyer && (
                  <MoneyField label="KiwiSaver" value={depositKiwiSaver} onChange={v => { setDepositKiwiSaver(v); setDeposit(v + depositSavings + depositGift + depositOther); }} placeholder="0" hint="Your KiwiSaver balance available for first home withdrawal" />
                )}

                <MoneyField label="Savings" value={depositSavings} onChange={v => { setDepositSavings(v); setDeposit(depositKiwiSaver + v + depositGift + depositOther); }} placeholder="0" hint="Cash savings in your bank account" />
                <MoneyField label="Family gift" value={depositGift} onChange={v => { setDepositGift(v); setDeposit(depositKiwiSaver + depositSavings + v + depositOther); }} placeholder="0" hint="Cash contribution from family" />
                <MoneyField label="Other" value={depositOther} onChange={v => { setDepositOther(v); setDeposit(depositKiwiSaver + depositSavings + depositGift + v); }} placeholder="0" hint="Any other sources" />

                {deposit > 0 && (
                  <div style={{ background: C.accentLight, borderRadius: '12px', padding: '1rem 1.25rem', marginTop: '0.5rem' }}>
                    <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 0.25rem' }}>Total deposit</p>
                    <p style={{ fontSize: '24px', fontWeight: '500', color: C.textPrimary, margin: 0 }}>${fmtNZD(deposit)}</p>
                  </div>
                )}
            </>
          </div>
        )}

        {/* PAGE 2 */}
        {page === 2 && (
          <div>
            <h2 style={{ fontSize: '22px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>Tell us about yourself</h2>
            <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 2rem' }}>This helps us understand your situation</p>
            <div style={{ marginBottom: '2rem' }}>
              <label style={labelStyle}>Are you applying alone or with someone?</label>
              <select value={applicationType} onChange={e => setApplicationType(e.target.value)} style={selectStyle}>
                <option value="single">Just me</option>
                <option value="joint">With a partner</option>
              </select>
            </div>

            <div style={{ marginBottom: '2rem' }}>
              <label style={labelStyle}>{applicationType === 'joint' ? 'Your age' : 'Your age'}</label>
              <div style={inputWrap}>
                <input type="number" inputMode="numeric" min="18" max="75" value={applicantAge} onChange={e => setApplicantAge(e.target.value)} placeholder="e.g. 32" style={inputStyle} />
              </div>
            </div>

            {applicationType === 'joint' && (
              <div style={{ marginBottom: '2rem' }}>
                <label style={labelStyle}>Partner's age</label>
                <div style={inputWrap}>
                  <input type="number" inputMode="numeric" min="18" max="75" value={partnerAge} onChange={e => setPartnerAge(e.target.value)} placeholder="e.g. 30" style={inputStyle} />
                </div>
              </div>
            )}
            {mode !== 'discover' && (
              <div style={{ background: C.inputBg, padding: '1.25rem', borderRadius: '12px', marginBottom: '2rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={isFirstHomeBuyer} onChange={e => setIsFirstHomeBuyer(e.target.checked)} style={{ width: '20px', height: '20px', cursor: 'pointer' }} />
                  <div>
                    <span style={{ fontWeight: '500', color: C.textPrimary, display: 'block', marginBottom: '0.25rem' }}>I'm buying my first home</span>
                    <span style={{ fontSize: '13px', color: C.textSecondary }}>First home buyers may qualify for lower deposit requirements</span>
                  </div>
                </label>
              </div>
            )}
            <div>
              <label style={labelStyle}>How many dependents do you have?</label>
              <select value={dependents} onChange={e => setDependents(Number(e.target.value))} style={selectStyle}>
                <option value={0}>None</option>
                <option value={1}>1 child</option>
                <option value={2}>2 children</option>
                <option value={3}>3 or more children</option>
              </select>
            </div>
          </div>
        )}

        {/* PAGE 3 */}
        {page === 3 && (
          <div>
            <h2 style={{ fontSize: '22px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>What's your annual income?</h2>
            <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 2rem' }}>Include all sources of regular income</p>
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={labelStyle}>{applicationType === 'joint' ? 'How is your income best described?' : 'How is your income best described?'}</label>
              <SegmentedToggle
                options={[{ value: 'gross', label: 'Gross (before tax)' }, { value: 'net', label: 'Net (take-home)' }]}
                value={salaryMode}
                onChange={setSalaryMode}
              />
            </div>

            {salaryMode === 'gross' ? (
              <>
                <MoneyField label={applicationType === 'joint' ? 'Your base salary or wages (before tax)' : 'Base salary or wages (before tax)'} value={baseSalary} onChange={setBaseSalary} placeholder="e.g. 85,000" />
                <MoneyField label={applicationType === 'joint' ? 'Your additional income from bonuses, overtime or commission (optional)' : 'Additional income from bonuses, overtime or commission (optional)'} value={variableIncome} onChange={setVariableIncome} placeholder="0" />
                <div style={{ marginBottom: '2rem' }}>
                  <label style={labelStyle}>{applicationType === 'joint' ? 'Your KiwiSaver contribution rate' : 'KiwiSaver contribution rate'}</label>
                  <select value={kiwiSaverRate} onChange={e => setKiwiSaverRate(Number(e.target.value))} style={selectStyle}>
                    <option value={0}>Not contributing</option>
                    <option value={3}>3%</option>
                    <option value={3.5}>3.5% (default)</option>
                    <option value={4}>4%</option>
                    <option value={6}>6%</option>
                    <option value={8}>8%</option>
                    <option value={10}>10%</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                <MoneyField label={applicationType === 'joint' ? 'Your take-home pay' : 'Take-home pay'} value={netIncomeAmount} onChange={setNetIncomeAmount} placeholder="1,200" />
                <div style={{ marginBottom: '1.25rem' }}>
                  <label style={labelStyle}>Frequency</label>
                  <SegmentedToggle
                    options={[{ value: 'weekly', label: 'Weekly' }, { value: 'fortnightly', label: 'Fortnightly' }, { value: 'monthly', label: 'Monthly' }]}
                    value={netIncomeFreq}
                    onChange={setNetIncomeFreq}
                  />
                </div>
                <div style={{ marginBottom: '2rem' }}>
                  <label style={labelStyle}>KiwiSaver contribution rate</label>
                  <select value={kiwiSaverRate} onChange={e => setKiwiSaverRate(Number(e.target.value))} style={selectStyle}>
                    <option value={0}>Not contributing</option>
                    <option value={3}>3%</option>
                    <option value={3.5}>3.5% (default)</option>
                    <option value={4}>4%</option>
                    <option value={6}>6%</option>
                    <option value={8}>8%</option>
                    <option value={10}>10%</option>
                  </select>
                  <p style={{ fontSize: '12px', color: C.textSecondary, margin: '0.5rem 0 0' }}>Used to estimate your gross income for eligibility checks (Kāinga Ora, debt-to-income)</p>
                </div>
              </>
            )}

            {salaryMode !== 'net' && (
              <div style={{ background: C.inputBg, padding: '1.25rem', borderRadius: '12px', marginBottom: '2rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={hasStudentLoan} onChange={e => setHasStudentLoan(e.target.checked)} style={{ width: '20px', height: '20px', cursor: 'pointer' }} />
                  <div>
                    <span style={{ fontWeight: '500', color: C.textPrimary, display: 'block', marginBottom: '0.25rem' }}>I have a student loan</span>
                    <span style={{ fontSize: '13px', color: C.textSecondary }}>Repayments will be calculated based on your income</span>
                  </div>
                </label>
              </div>
            )}

            {applicationType === 'joint' && (
              <div style={{ background: C.accentLight, borderRadius: '12px', padding: '1.5rem', marginBottom: '2rem', border: '1px solid rgba(168,181,229,0.3)' }}>
                <h3 style={{ fontSize: '16px', fontWeight: '500', margin: '0 0 1.25rem', color: C.textPrimary }}>Partner's income</h3>

                <div style={{ marginBottom: '1.25rem' }}>
                  <label style={labelStyle}>How is your partner's income best described?</label>
                  <SegmentedToggle
                    options={[{ value: 'gross', label: 'Gross (before tax)' }, { value: 'net', label: 'Net (take-home)' }]}
                    value={partnerSalaryMode}
                    onChange={setPartnerSalaryMode}
                  />
                </div>

                {partnerSalaryMode === 'gross' ? (
                  <>
                    <MoneyField label="Partner's base salary or wages (before tax)" value={partnerBaseSalary} onChange={setPartnerBaseSalary} placeholder="0" />
                    <MoneyField label="Partner's additional income (optional)" value={partnerVariableIncome} onChange={setPartnerVariableIncome} placeholder="0" />
                    <div style={{ marginBottom: '1.25rem' }}>
                      <label style={labelStyle}>Partner's KiwiSaver contribution rate</label>
                      <select value={partnerKiwiSaverRate} onChange={e => setPartnerKiwiSaverRate(Number(e.target.value))} style={{ ...selectStyle, background: 'white' }}>
                        <option value={0}>Not contributing</option>
                        <option value={3}>3%</option>
                        <option value={3.5}>3.5% (default)</option>
                        <option value={4}>4%</option>
                        <option value={6}>6%</option>
                        <option value={8}>8%</option>
                        <option value={10}>10%</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <MoneyField label="Partner's take-home pay" value={partnerNetIncomeAmount} onChange={setPartnerNetIncomeAmount} placeholder="1,200" />
                    <div style={{ marginBottom: '1.25rem' }}>
                      <label style={labelStyle}>Frequency</label>
                      <SegmentedToggle
                        options={[{ value: 'weekly', label: 'Weekly' }, { value: 'fortnightly', label: 'Fortnightly' }, { value: 'monthly', label: 'Monthly' }]}
                        value={partnerNetIncomeFreq}
                        onChange={setPartnerNetIncomeFreq}
                      />
                    </div>
                    <div style={{ marginBottom: '1.25rem' }}>
                      <label style={labelStyle}>Partner's KiwiSaver contribution rate</label>
                      <select value={partnerKiwiSaverRate} onChange={e => setPartnerKiwiSaverRate(Number(e.target.value))} style={{ ...selectStyle, background: 'white' }}>
                        <option value={0}>Not contributing</option>
                        <option value={3}>3%</option>
                        <option value={3.5}>3.5% (default)</option>
                        <option value={4}>4%</option>
                        <option value={6}>6%</option>
                        <option value={8}>8%</option>
                        <option value={10}>10%</option>
                      </select>
                    </div>
                  </>
                )}

                {partnerSalaryMode !== 'net' && (
                  <div style={{ background: 'rgba(168,181,229,0.15)', padding: '1rem', borderRadius: '10px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={partnerHasStudentLoan} onChange={e => setPartnerHasStudentLoan(e.target.checked)} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                      <div>
                        <span style={{ fontWeight: '500', color: C.textPrimary, display: 'block', marginBottom: '0.25rem' }}>Partner has a student loan</span>
                        <span style={{ fontSize: '12px', color: C.textSecondary }}>Repayments calculated on partner's income</span>
                      </div>
                    </label>
                  </div>
                )}
              </div>
            )}

            <div style={{ background: C.inputBg, padding: '1.25rem', borderRadius: '12px', marginBottom: hasGovtIncome ? '1.25rem' : '2rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }}>
                <input type="checkbox" checked={hasGovtIncome} onChange={e => setHasGovtIncome(e.target.checked)} style={{ width: '20px', height: '20px', cursor: 'pointer' }} />
                <div>
                  <span style={{ fontWeight: '500', color: C.textPrimary, display: 'block', marginBottom: '0.25rem' }}>Do you receive any government income?</span>
                  <span style={{ fontSize: '13px', color: C.textSecondary }}>Working for Families, child support, or NZ Superannuation</span>
                </div>
              </label>
            </div>

            {hasGovtIncome && (
              <div style={{ background: C.accentLight, borderRadius: '12px', padding: '1.5rem', marginBottom: '2rem', border: '1px solid rgba(168,181,229,0.3)' }}>
                <h3 style={{ fontSize: '16px', fontWeight: '500', margin: '0 0 1.25rem', color: C.textPrimary }}>{applicationType === 'joint' ? 'Your government income' : 'Government income'}</h3>

                <MoneyField label="Working for Families" value={wffAmount} onChange={setWffAmount} placeholder="0" hint="Banks may accept Working for Families at 100% however acceptance is at the lender's discretion and is age dependent on your children." />
                <div style={{ marginBottom: '1.25rem' }}>
                  <label style={labelStyle}>Frequency</label>
                  <SegmentedToggle
                    options={[{ value: 'weekly', label: 'Weekly' }, { value: 'fortnightly', label: 'Fortnightly' }]}
                    value={wffFreq}
                    onChange={setWffFreq}
                  />
                </div>

                <MoneyField label="Child support received" value={childSupportReceivedAmount} onChange={setChildSupportReceivedAmount} placeholder="0" hint="Child support received may be accepted at 100% however acceptance is at the lender's discretion and is age dependent on your children." />
                <div style={{ marginBottom: '1.25rem' }}>
                  <label style={labelStyle}>Frequency</label>
                  <SegmentedToggle
                    options={[{ value: 'weekly', label: 'Weekly' }, { value: 'fortnightly', label: 'Fortnightly' }, { value: 'monthly', label: 'Monthly' }]}
                    value={childSupportReceivedFreq}
                    onChange={setChildSupportReceivedFreq}
                  />
                </div>

                <MoneyField label="NZ Superannuation (fortnightly)" value={nzSuperAmount} onChange={setNzSuperAmount} placeholder="0" />
                <div style={{ marginBottom: applicationType === 'joint' ? '1.25rem' : 0 }}>
                  <label style={labelStyle}>Is this before or after tax?</label>
                  <SegmentedToggle
                    options={[{ value: 'gross', label: 'Gross (before tax)' }, { value: 'net', label: 'Net (take-home)' }]}
                    value={nzSuperMode}
                    onChange={setNzSuperMode}
                  />
                </div>

                {applicationType === 'joint' && (
                  <div style={{ background: 'rgba(168,181,229,0.15)', borderRadius: '10px', padding: '1.25rem', marginTop: '1.5rem' }}>
                    <h4 style={{ fontSize: '15px', fontWeight: '500', margin: '0 0 1.1rem', color: C.textPrimary }}>Partner's government income</h4>

                    <MoneyField label="Partner's Working for Families" value={partnerWffAmount} onChange={setPartnerWffAmount} placeholder="0" hint="Banks may accept Working for Families at 100% however acceptance is at the lender's discretion and is age dependent on your children." />
                    <div style={{ marginBottom: '1.25rem' }}>
                      <label style={labelStyle}>Frequency</label>
                      <SegmentedToggle
                        options={[{ value: 'weekly', label: 'Weekly' }, { value: 'fortnightly', label: 'Fortnightly' }]}
                        value={partnerWffFreq}
                        onChange={setPartnerWffFreq}
                      />
                    </div>

                    <MoneyField label="Partner's child support received" value={partnerChildSupportReceivedAmount} onChange={setPartnerChildSupportReceivedAmount} placeholder="0" hint="Child support received may be accepted at 100% however acceptance is at the lender's discretion and is age dependent on your children." />
                    <div style={{ marginBottom: '1.25rem' }}>
                      <label style={labelStyle}>Frequency</label>
                      <SegmentedToggle
                        options={[{ value: 'weekly', label: 'Weekly' }, { value: 'fortnightly', label: 'Fortnightly' }, { value: 'monthly', label: 'Monthly' }]}
                        value={partnerChildSupportReceivedFreq}
                        onChange={setPartnerChildSupportReceivedFreq}
                      />
                    </div>

                    <MoneyField label="Partner's NZ Superannuation (fortnightly)" value={partnerNzSuperAmount} onChange={setPartnerNzSuperAmount} placeholder="0" />
                    <div>
                      <label style={labelStyle}>Is this before or after tax?</label>
                      <SegmentedToggle
                        options={[{ value: 'gross', label: 'Gross (before tax)' }, { value: 'net', label: 'Net (take-home)' }]}
                        value={partnerNzSuperMode}
                        onChange={setPartnerNzSuperMode}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{ marginBottom: numBoarders > 0 ? '2rem' : 0 }}>
              <label style={labelStyle}>Do you have boarders?</label>
              <select value={numBoarders} onChange={e => setNumBoarders(Number(e.target.value))} style={selectStyle}>
                <option value={0}>No boarders</option>
                <option value={1}>1 boarder</option>
                <option value={2}>2 boarders</option>
              </select>
            </div>
            {numBoarders > 0 && (
              <MoneyField label="Weekly rent per boarder (before tax)" value={boarderWeeklyIncome} onChange={setBoarderWeeklyIncome} placeholder="200" hint="Lenders may cap boarder income to a reasonable figure or as otherwise stated in their credit policy." />
            )}
          </div>
        )}

        {/* PAGE 4 */}
        {page === 4 && (
          <div>
            <h2 style={{ fontSize: '22px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>Your current debts and expenses</h2>
            <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 2rem' }}>Be honest here - banks will check these anyway</p>
            <MoneyField label="Total credit card limits" value={creditCardLimit} onChange={setCreditCardLimit} placeholder="0" hint="Add up all your credit card limits, even if you don't use them" />
            <MoneyField label="Buy Now Pay Later limits (Afterpay, Zip, etc.)" value={bnplLimit} onChange={setBnplLimit} placeholder="0" />
            <MoneyField label="Other loan repayments per month (car loans, personal loans, etc.)" value={otherMonthlyLoans} onChange={setOtherMonthlyLoans} placeholder="0" hint="For loan repayments only - not child support (add that in the expense calculator above)" />

            {hasGovtIncome && (toMonthly(childSupportReceivedAmount, childSupportReceivedFreq) > 0 || toMonthly(partnerChildSupportReceivedAmount, partnerChildSupportReceivedFreq) > 0) && (
              <div style={{ background: C.blueBg, border: `1px solid ${C.blueBorder}`, borderRadius: '12px', padding: '1.25rem', marginBottom: '1.5rem' }}>
                <label style={{ ...labelStyle, marginBottom: '0.25rem' }}>Child support received</label>
                <p style={{ fontSize: '18px', fontWeight: '500', color: C.textPrimary, margin: '0 0 0.5rem' }}>
                  ${fmtNZD(toMonthly(childSupportReceivedAmount, childSupportReceivedFreq) + toMonthly(partnerChildSupportReceivedAmount, partnerChildSupportReceivedFreq))} / month
                </p>
                <p style={{ fontSize: '13px', color: C.textSecondary, margin: 0 }}>Based on what you entered on the income page. Update it there if this changes.</p>
              </div>
            )}

            <div style={{ marginBottom: '1.5rem' }}>
              <label style={labelStyle}>Monthly living expenses</label>
              <div style={inputWrap}>
                <span style={{ fontSize: '18px', color: C.textPrimary, fontWeight: '500' }}>$</span>
                <input
                  type="text"
                  value={fmtInput(declaredExpenses)}
                  onChange={e => setDeclaredExpenses(parseMoney(e.target.value))}
                  placeholder="2,000"
                  style={inputStyle}
                />
              </div>
              <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0.5rem 0 0' }}>Banks have minimum requirements based on household size</p>
              <button
                onClick={() => setShowExpenseCalc(true)}
                style={{ background: 'none', border: 'none', padding: '0.5rem 0 0', fontSize: '14px', color: C.blue, cursor: 'pointer', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <i className="ti ti-calculator" style={{ fontSize: '16px' }} />
                Not sure? Help me calculate my expenses
              </button>
            </div>

            {/* Expense Calculator Modal */}
            {showExpenseCalc && (
              <div
                style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}
                onClick={() => setShowExpenseCalc(false)}
              >
                <div
                  style={{ background: 'white', borderRadius: '24px', padding: isMobile ? '1.25rem' : '2rem', maxWidth: '600px', width: '100%', maxHeight: '85dvh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}
                  onClick={e => e.stopPropagation()}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <h3 style={{ fontSize: '20px', fontWeight: '500', margin: 0, color: C.textPrimary }}>Expense calculator</h3>
                    <button onClick={() => setShowExpenseCalc(false)} style={{ background: C.inputBg, border: 'none', width: '36px', height: '36px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="ti ti-x" style={{ fontSize: '18px', color: C.textPrimary }} />
                    </button>
                  </div>
                  <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 1.5rem' }}>Enter what you know and toggle the frequency. We'll convert everything to a monthly total.</p>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', marginBottom: '1.5rem' }}>
                    {Object.keys(expenseItems).map(key => {
                      const { amount, freq: current } = expenseItems[key];
                      const monthly = toMonthly(amount, current);
                      return (
                        // Fixed columns, so the buttons and boxes line up on every row
                        <div key={key} style={{ display: 'grid', gridTemplateColumns: isMobile ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr) auto 120px', alignItems: 'center', gap: '0.6rem 0.75rem', background: C.inputBg, borderRadius: '12px', padding: '0.75rem 1rem' }}>
                          <label htmlFor={`expense-${key}`} style={{ gridColumn: isMobile ? '1 / -1' : 'auto', fontSize: '15px', lineHeight: 1.35, color: C.textPrimary, fontWeight: '500' }}>{expenseLabels[key]}</label>
                          <div role="group" aria-label={`How often: ${expenseLabels[key]}`} style={{ display: 'flex', alignItems: 'center', gap: '2px', background: 'white', borderRadius: '8px', padding: '4px' }}>
                            {[['weekly', 'Weekly'], ['fortnightly', 'F/N'], ['monthly', 'Monthly']].map(([freq, text]) => (
                              <button
                                key={freq}
                                type="button"
                                onClick={() => updateExpenseItem(key, 'freq', freq)}
                                aria-pressed={current === freq}
                                aria-label={freq === 'fortnightly' ? 'Fortnightly' : undefined}
                                style={{ background: current === freq ? C.sky : 'transparent', color: current === freq ? 'white' : C.textSecondary, border: 'none', padding: '7px 9px', borderRadius: '6px', fontSize: '13px', fontWeight: '500', cursor: 'pointer' }}
                              >
                                {text}
                              </button>
                            ))}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'white', borderRadius: '8px', padding: '8px 10px', minWidth: 0 }}>
                            <span style={{ fontSize: '16px', color: C.textSecondary }}>$</span>
                            <input
                              id={`expense-${key}`}
                              type="number"
                              inputMode="decimal"
                              min="0"
                              value={amount}
                              onChange={e => updateExpenseItem(key, 'amount', e.target.value)}
                              placeholder="0"
                              style={{ width: '100%', border: 'none', background: 'transparent', fontSize: '16px', color: C.textPrimary, outline: 'none', fontWeight: '500', minWidth: 0 }}
                            />
                          </div>
                          {current !== 'monthly' && monthly > 0 && (
                            <span style={{ gridColumn: '1 / -1', fontSize: '14px', color: C.textSecondary, textAlign: 'right' }}>= ${fmtNZD(Math.round(monthly))} a month</span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Total */}
                  <div style={{ background: C.headerBg, borderRadius: '16px', padding: '1.25rem', marginBottom: '1.25rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '16px', fontWeight: '500', color: C.textPrimary }}>Total monthly expenses</span>
                      <span style={{ fontSize: '26px', fontWeight: '500', color: C.textPrimary }}>${fmtNZD(Math.round(totalExpenses))}</span>
                    </div>
                  </div>

                  <button
                    onClick={applyExpenses}
                    style={{ ...primaryBtn, width: '100%' }}
                  >
                    Use this amount
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* PAGE 5 - VALIDATION ERROR (missing income or purchase price) */}
        {page === 5 && validationError && (
          <div>
            <h2 style={{ fontFamily: C.headingFont, fontSize: isMobile ? '26px' : '32px', fontWeight: 700, margin: '0 0 1rem', color: C.navy }}>We need a bit more information</h2>
            <div style={{ background: C.orangeBg, border: `1px solid ${C.orangeBorder}`, borderRadius: '12px', padding: '1.25rem 1.5rem' }}>
              <p style={{ fontSize: '14px', color: C.textPrimary, margin: 0 }}>{validationError}</p>
            </div>
            {/* No income is the only thing that can be missing here: income is step 3 */}
            {mode === 'discover' && <button onClick={() => setPage(3)} style={{ ...primaryBtn, marginTop: '1.25rem' }}>Add my income</button>}
          </div>
        )}

        {/* PAGE 5 - DISCOVER MODE RESULTS */}
        {page === 5 && mode === 'discover' && maxBorrowing && (
          <div>
            <h2 style={{ fontFamily: C.headingFont, fontSize: isMobile ? '26px' : '32px', fontWeight: 700, margin: '0 0 1.5rem', color: C.navy }}>Your borrowing power</h2>

            {maxBorrowing.canBorrow ? (
              <>
                {/* Main result cards */}
                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, 1fr)', gap: '1rem', marginBottom: '2rem' }}>
                  <div style={{ background: C.accentLight, borderRadius: '16px', padding: '1.5rem' }}>
                    <p style={{ fontSize: '15px', color: C.textSecondary, margin: '0 0 0.5rem' }}>Maximum borrowing</p>
                    <p style={{ fontSize: '32px', fontWeight: '500', color: C.textPrimary, margin: '0 0 0.25rem' }}>${fmtNZD(maxBorrowing.maxLoan)}</p>
                    <p style={{ fontSize: '14px', color: C.textSecondary, margin: 0 }}>
                      {maxBorrowing.limitedByDeposit
                        ? `Limited by your deposit (minimum ${maxBorrowing.minDepPct}% deposit)`
                        : `Tested at 7% over ${maxBorrowing.loanTerm} years`}
                    </p>
                  </div>
                  <div style={{ background: C.green + '18', borderRadius: '16px', padding: '1.5rem', border: `2px solid ${C.green}` }}>
                    <p style={{ fontSize: '15px', color: C.textSecondary, margin: '0 0 0.5rem' }}>Maximum purchase price</p>
                    <p style={{ fontSize: '32px', fontWeight: '500', color: C.green, margin: '0 0 0.25rem' }}>${fmtNZD(maxBorrowing.maxPurchase)}</p>
                    <p style={{ fontSize: '14px', color: C.textSecondary, margin: 0 }}>Your loan + ${fmtNZD(deposit)} deposit</p>
                  </div>
                </div>

                {/* Deposit info */}
                <div style={{ background: C.inputBg, borderRadius: '12px', padding: '1.25rem', marginBottom: '1.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <p style={{ fontSize: '15px', color: C.textSecondary, margin: '0 0 0.25rem' }}>Your deposit</p>
                      <p style={{ fontSize: '20px', fontWeight: '500', color: C.textPrimary, margin: 0 }}>${fmtNZD(deposit)} ({maxBorrowing.depositPct.toFixed(1)}%)</p>
                    </div>
                    {maxBorrowing.isKO && (
                      <div style={{ background: C.green + '18', borderRadius: '8px', padding: '0.5rem 1rem' }}>
                        <p style={{ fontSize: '14px', fontWeight: '500', color: C.green, margin: 0 }}>May qualify for a Kāinga Ora loan</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Estimated repayment */}
                <button
                  type="button"
                  onClick={() => setShowRepayCalc(true)}
                  style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', background: C.inputBg, borderRadius: '12px', padding: '1.25rem', marginBottom: '1.5rem', cursor: 'pointer' }}
                >
                  <span style={{ display: 'block', fontSize: '15px', color: C.textSecondary, marginBottom: '0.25rem' }}>Estimated monthly repayment</span>
                  <span style={{ display: 'block', fontSize: '20px', fontWeight: '500', color: C.textPrimary, marginBottom: '0.25rem' }}>${fmtNZD(calcPMT(maxBorrowing.maxLoan, 6.5, 30))}/mo</span>
                  <span style={{ display: 'block', fontSize: '14px', color: C.textSecondary, marginBottom: '0.5rem' }}>Based on a 6.5% interest rate over 30 years</span>
                  <span style={{ fontSize: '15px', fontWeight: 600, color: C.sky, textDecoration: 'underline', textUnderlineOffset: '3px' }}>Try other rates and terms</span>
                </button>

                <TalkItThrough
                  onTalk={onTalk}
                  isMobile={isMobile}
                  title="Want to know what this means for you?"
                  text="This is an estimate, and each bank works it out differently. We'll go through your numbers with you. Free, no pressure, no credit check."
                  label="Talk through my results"
                />

                {/* What's shaping your number: the same calculation re-run with one thing changed */}
                {maxBorrowing.insights && (
                  <div style={{ marginBottom: '1.5rem' }}>
                    <h3 style={{ fontSize: '16px', fontWeight: '500', color: C.textPrimary, margin: '0 0 0.75rem' }}>What's shaping your number</h3>
                    <div style={{ background: C.inputBg, borderRadius: '12px', padding: '1rem 1.25rem', marginBottom: '1.25rem' }}>
                      <p style={{ fontSize: '15px', color: C.textSecondary, margin: '0 0 0.25rem' }}>What's setting your limit</p>
                      <p style={{ fontSize: '15px', fontWeight: '500', color: C.textPrimary, margin: '0 0 0.35rem' }}>
                        {maxBorrowing.insights.limit === 'deposit' ? 'Your deposit' : maxBorrowing.insights.limit === 'income-cap' ? 'The limit on borrowing compared with your income' : 'Your income after expenses'}
                      </p>
                      <p style={{ fontSize: '16px', color: C.textSecondary, margin: 0, lineHeight: '1.6' }}>
                        {maxBorrowing.insights.limit === 'deposit'
                          ? `Banks need at least a ${maxBorrowing.minDepPct}% deposit, so your deposit caps the price you can buy at. Growing your deposit is what lifts this number.${maxBorrowing.insights.debtsHeldBack ? " Clearing debts won't raise it yet, but it will help once your deposit grows." : ''}`
                          : maxBorrowing.insights.limit === 'income-cap'
                            ? 'Banks generally cap total lending at about 6 times your income before tax, including any credit card limits, so lowering limits or growing your income lifts this number.'
                            : "Banks check you could still afford repayments if rates rose to 7%, after your living costs and other commitments, like loans and credit cards. Reducing those commitments, or adding income, lifts this number."}
                      </p>
                    </div>
                    {maxBorrowing.insights.levers.length > 0 && (
                      <>
                        <p style={{ fontSize: '16px', color: C.textSecondary, margin: '0 0 0.75rem' }}>What could change it</p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                          {maxBorrowing.insights.levers.map((l) => (
                            <div key={l.label} style={{ background: C.inputBg, borderRadius: '12px', padding: '1rem 1.25rem', display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                              <i className={`ti ${l.icon}`} aria-hidden="true" style={{ fontSize: '22px', color: C.sky, flexShrink: 0 }} />
                              <span style={{ flex: 1, minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: '16px', color: C.textPrimary, lineHeight: '1.5' }}>{l.label}</span>
                                {l.note && <span style={{ display: 'block', fontSize: '14px', color: C.textSecondary, lineHeight: '1.45' }}>{l.note}</span>}
                              </span>
                              <span style={{ fontSize: '15px', fontWeight: '600', color: C.green, whiteSpace: 'nowrap' }}>+${fmtNZD(l.purchase)}</span>
                            </div>
                          ))}
                        </div>
                        <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0.75rem 0 0', lineHeight: '1.5' }}>Each figure is the change to your maximum purchase price if you made just that one change, using the same calculation as above.</p>
                      </>
                    )}
                  </div>
                )}

                {/* Getting to 20%: the calculation run again at a 20% deposit */}
                {maxBorrowing.insights?.twenty && (
                  <div style={{ background: C.inputBg, borderRadius: '12px', padding: '1rem 1.25rem' }}>
                    <p style={{ fontSize: '16px', fontWeight: 600, color: C.textPrimary, margin: '0 0 0.35rem' }}>Getting to a 20% deposit</p>
                    <p style={{ fontSize: '16px', color: C.textPrimary, margin: 0, lineHeight: '1.6' }}>
                      You'd need a deposit of about ${fmtNZD(maxBorrowing.insights.twenty.deposit)}, which is ${fmtNZD(maxBorrowing.insights.twenty.more)} more than you have now.{' '}
                      {maxBorrowing.insights.twenty.loanGoesUp
                        ? `Banks are usually more flexible at 20%, so you could also borrow more: up to about $${fmtNZD(maxBorrowing.insights.twenty.loan)}, for a home up to about $${fmtNZD(maxBorrowing.insights.twenty.purchase)}.`
                        : `That could mean a home up to about $${fmtNZD(maxBorrowing.insights.twenty.purchase)}, and it can open up more lenders and potentially a better interest rate.`}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <>
              <div style={{ background: C.inputBg, borderRadius: '16px', padding: '2rem', textAlign: 'center', marginBottom: '1.5rem' }}>
                <i className="ti ti-info-circle" aria-hidden="true" style={{ display: 'block', fontSize: '28px', color: C.sky, margin: '0 0 0.75rem' }} />
                <h3 style={{ fontSize: '18px', fontWeight: '500', color: C.textPrimary, margin: '0 0 0.5rem' }}>Borrowing capacity is limited</h3>
                <p style={{ fontSize: '16px', color: C.textSecondary, margin: 0, lineHeight: '1.6' }}>{maxBorrowing.noDeposit
                  ? "You'll need a deposit before a bank can lend. Go back to the first step and enter your KiwiSaver, savings or any family gift."
                  : "Based on your current income and expenses, we're unable to calculate a borrowing capacity. Consider reducing debts or speaking with a mortgage adviser to explore your options."}</p>
              </div>
              <TalkItThrough
                onTalk={onTalk}
                isMobile={isMobile}
                title="This isn't a bank's decision"
                text="It's an estimate from the numbers you entered. We can go through them with you and work out what your next step could be. Free, no pressure, no credit check."
                label="Talk through my results"
              />
              </>
            )}

            {declaredExpenses === 0 && (
              <div style={{ background: C.inputBg, borderRadius: '12px', padding: '1rem 1.25rem', marginTop: '0.75rem' }}>
                <p style={{ fontSize: '16px', color: C.textPrimary, margin: 0, lineHeight: '1.6' }}>
                  Your result is based on bank minimum living costs. For a more accurate picture, go back and use the expense calculator.
                </p>
              </div>
            )}

            {onSavePrompt && (
              <div style={{ background: C.accentLight, borderRadius: '16px', padding: '1.5rem', marginTop: '1.5rem', textAlign: 'center' }}>
                <h4 style={{ fontSize: '16px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>Save your results</h4>
                <p style={{ fontSize: '16px', color: C.textSecondary, margin: '0 0 1rem' }}>Create a free account to save this and come back anytime.</p>
                <button onClick={onSavePrompt} style={{ ...secondaryBtn, background: 'white' }}>Save my results</button>
              </div>
            )}
            {onSave && (
              <div style={{ marginTop: '1rem', textAlign: 'center' }}>
                <button onClick={() => onSave({}, maxBorrowing)} style={{ ...secondaryBtn, border: `1px solid ${C.borderLight}` }}>
                  <i className="ti ti-bookmark" style={{ marginRight: '6px' }} />
                  Save this scenario
                </button>
              </div>
            )}
          </div>
        )}

        {/* PAGE 5 - STANDARD RESULTS */}
        {page === 5 && mode !== 'discover' && results && (
          <div>
            <h2 style={{ fontSize: '22px', fontWeight: '500', margin: '0 0 2rem', color: C.textPrimary }}>Your results</h2>

            <div style={{ marginBottom: '2rem' }}>
              {results.feedback.map((item, i) => (
                <div key={i} style={{ background: fmtType(item.type), borderRadius: '16px', padding: '1.5rem', marginBottom: '1rem', border: `2px solid ${fmtBorder(item.type)}` }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: fmtIcon(item.type), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <i className={`ti ti-${fmtIconName(item.type)}`} style={{ fontSize: '20px', color: 'white' }} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <h3 style={{ fontSize: '17px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>{item.title}</h3>
                      <p style={{ fontSize: '14px', lineHeight: '1.6', margin: 0, color: '#4a4a68' }}>{item.message}</p>
                      {item.expandable && (
                        <div style={{ marginTop: '1rem' }}>
                          <button onClick={() => setShowDepositOptions(!showDepositOptions)} style={{ ...secondaryBtn, padding: '0.75rem 1.25rem', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <i className={`ti ti-chevron-${showDepositOptions ? 'up' : 'down'}`} /> Ways to increase your deposit
                          </button>
                          {showDepositOptions && (
                            <div style={{ marginTop: '1rem', background: 'white', borderRadius: '12px', padding: '1.5rem' }}>
                              {[
                                { icon: 'ti-gift', title: 'Family gift', text: "A one-off cash contribution from family. Banks view this favorably as it reduces the loan amount and increases your equity. The gift must be properly documented with a statutory declaration." },
                                { icon: 'ti-shield-check', title: 'Family guarantee', text: "Your family uses their own property as additional security for your loan. This allows you to borrow with a smaller deposit while your family guarantees a portion of the loan. They don't give you money upfront." },
                                { icon: 'ti-file-text', title: 'Family loan', text: "A properly documented loan from family that's structured to meet bank requirements. The loan terms, repayment schedule, and interest (if any) must be clearly recorded, and banks will factor the repayments into your servicing." },
                                { icon: 'ti-pig-money', title: 'KiwiSaver withdrawal', text: "First home buyers can withdraw their KiwiSaver funds (excluding $1,000 minimum) after 3 years of contributions. This can significantly boost your deposit." },
                              ].map((opt, j) => (
                                <div key={j} style={{ marginBottom: '1.25rem' }}>
                                  <h4 style={{ fontSize: '15px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <i className={`ti ${opt.icon}`} style={{ color: C.orange }} /> {opt.title}
                                  </h4>
                                  <p style={{ fontSize: '13px', lineHeight: '1.6', margin: 0, color: '#4a4a68' }}>{opt.text}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, 1fr)', gap: '1rem', marginBottom: '2rem' }}>
              <StatCard label="Loan amount" value={`$${fmtNZD(results.loan)}`} />
              <StatCard label="Your deposit" value={`${((deposit / purchasePrice) * 100).toFixed(1)}%`} />
              <StatCard
                label="Estimated repayment"
                value={`$${fmtNZD(calcPMT(results.loan, 6.5, 30))}/mo`}
                hint="Click to explore different rates and terms"
                onClick={() => setShowRepayCalc(true)}
              />
              <div
                onClick={() => setShowUmiBreakdown(!showUmiBreakdown)}
                style={{ background: results.umiPass ? C.greenBg : C.redBg, borderRadius: '16px', padding: '1.5rem', border: `2px solid ${results.umiPass ? C.greenBorder : C.redBorder}`, cursor: 'pointer', transition: 'all 0.2s' }}
                onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-2px)'}
                onMouseLeave={e => e.currentTarget.style.transform = 'translateY(0)'}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: showUmiBreakdown ? '1rem' : 0 }}>
                  <div>
                    <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0 0 0.5rem', fontWeight: '500' }}>Left each month</p>
                    <p style={{ fontSize: '26px', fontWeight: '500', margin: 0, color: results.umiPass ? C.green : C.red }}>{results.umi < 0 ? '-' : ''}${fmtNZD(Math.abs(results.umi))}</p>
                  </div>
                  <i className={`ti ti-chevron-${showUmiBreakdown ? 'up' : 'down'}`} style={{ fontSize: '20px', color: C.textPrimary }} />
                </div>
                {!showUmiBreakdown && <p style={{ fontSize: '12px', color: C.textSecondary, margin: '0.5rem 0 0', display: 'flex', alignItems: 'center', gap: '4px' }}><i className="ti ti-click" style={{ fontSize: '14px' }} /> Click to see how this was calculated</p>}
                {showUmiBreakdown && (
                  <div style={{ background: 'white', borderRadius: '12px', padding: '1.25rem' }} onClick={e => e.stopPropagation()}>
                    <h4 style={{ fontSize: '14px', fontWeight: '500', margin: '0 0 1rem', color: C.textPrimary }}>How we calculated this</h4>
                    <div style={{ fontSize: '13px' }}>
                      {[
                        { label: 'Your net monthly income', value: `+$${fmtNZD(results.netMonthly)}`, color: C.green },
                        { label: `Mortgage (stressed at 7% / ${results.loanTerm} yrs)`, value: `-$${fmtNZD(results.stressedPmt)}`, color: C.red },
                        { label: 'Living expenses', value: `-$${fmtNZD(results.livingExp)}`, color: C.red },
                        ...(results.ccExp > 0 ? [{ label: 'Credit cards (3.8% of limits)', value: `-$${fmtNZD(results.ccExp)}`, color: C.red }] : []),
                        ...(results.bnplExp > 0 ? [{ label: 'BNPL (5% of limits)', value: `-$${fmtNZD(results.bnplExp)}`, color: C.red }] : []),
                        ...((hasStudentLoan || partnerHasStudentLoan) && results.slMonthly > 0 ? [{ label: 'Student loan repayment', value: `-$${fmtNZD(results.slMonthly)}`, color: C.red }] : []),
                        ...(otherMonthlyLoans > 0 ? [{ label: 'Other loan repayments', value: `-$${fmtNZD(otherMonthlyLoans)}`, color: C.red }] : []),
                      ].map((row, j) => (
                        <div key={j} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '0.5rem' }}>
                          <span style={{ color: C.textSecondary, flex: 1 }}>{row.label}</span>
                          <span style={{ fontWeight: '500', color: row.color, flexShrink: 0 }}>{row.value}</span>
                        </div>
                      ))}
                      <div style={{ borderTop: `2px solid ${C.borderLight}`, paddingTop: '0.75rem', marginTop: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: '500', color: C.textPrimary, flex: 1 }}>Uncommitted monthly income</span>
                        <span style={{ fontWeight: '600', fontSize: '16px', color: results.umiPass ? C.green : C.red, flexShrink: 0 }}>{results.umi < 0 ? '-' : ''}${fmtNZD(Math.abs(results.umi))}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {declaredExpenses === 0 && (
              <div style={{ background: '#FFF8E7', borderRadius: '12px', padding: '1rem 1.25rem', border: '1px solid #FFE082', marginBottom: '1rem' }}>
                <p style={{ fontSize: '13px', color: C.textPrimary, margin: 0, lineHeight: '1.6' }}>
                  💡 Your result is based on bank minimum living costs. For a more accurate picture, go back and use the expense calculator.
                </p>
              </div>
            )}

            {onSavePrompt && (
              <div style={{ background: C.accentLight, borderRadius: '16px', padding: '1.5rem', marginTop: '1rem', border: `1px solid rgba(168,181,229,0.3)`, textAlign: 'center' }}>
                <i className="ti ti-bookmark" style={{ fontSize: '28px', color: C.textSecondary, marginBottom: '0.5rem', display: 'block' }} />
                <h4 style={{ fontSize: '16px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>Save your results</h4>
                <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 1rem' }}>Create a free account to save this scenario and come back to it anytime.</p>
                <button onClick={onSavePrompt} style={{ ...primaryBtn }}>Save my results</button>
              </div>
            )}
            {onSave && (
              <div style={{ marginTop: '1rem', textAlign: 'center' }}>
                <button onClick={onSave} style={{ ...primaryBtn }}>
                  <i className="ti ti-bookmark" style={{ marginRight: '6px' }} />
                  Save this scenario
                </button>
              </div>
            )}
          </div>
        )}
        <Nav />
      </div>

      {/* Repayment Modal */}
      {showRepayCalc && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }} onClick={() => setShowRepayCalc(false)}>
          <div style={{ background: 'white', borderRadius: '24px', padding: '2.5rem', maxWidth: '500px', width: '100%', maxHeight: '90dvh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <h3 style={{ fontSize: '22px', fontWeight: '500', margin: 0, color: C.textPrimary }}>Repayment calculator</h3>
              <button onClick={() => setShowRepayCalc(false)} style={{ background: C.inputBg, border: 'none', width: '36px', height: '36px', borderRadius: '50%', cursor: 'pointer' }}>
                <i className="ti ti-x" style={{ fontSize: '20px', color: C.textPrimary }} />
              </button>
            </div>
            <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 1.5rem' }}>
              {mode === 'discover'
                ? 'Pre-filled with your maximum borrowing amount. Adjust the rate and term to explore different scenarios.'
                : 'Pre-filled with your loan amount. Adjust the rate and term to explore different scenarios.'}
            </p>
            {mode === 'discover' ? (
              <div style={{ ...inputWrap, marginBottom: '1.5rem' }}>
                <span style={{ fontSize: '13px', color: C.textSecondary, flex: 1 }}>Loan amount</span>
                <span style={{ fontSize: '18px', fontWeight: '500', color: C.textPrimary }}>${fmtNZD(calcLoanAmount)}</span>
              </div>
            ) : (
              <MoneyField label="Loan amount" value={calcLoanAmount} onChange={setCalcLoanAmount} />
            )}
            <div style={{ marginBottom: '2rem' }}>
              <label style={labelStyle}>Interest rate: {calcRate.toFixed(2)}%</label>
              <input type="range" min="3" max="10" step="0.1" value={calcRate} onChange={e => setCalcRate(Number(e.target.value))} style={{ width: '100%', height: '8px', borderRadius: '4px', outline: 'none', cursor: 'pointer' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.5rem' }}>
                <span style={{ fontSize: '12px', color: C.textSecondary }}>3%</span>
                <span style={{ fontSize: '12px', color: C.textSecondary }}>10%</span>
              </div>
            </div>
            <div style={{ marginBottom: '2rem' }}>
              <label style={labelStyle}>Loan term: {calcTerm} years</label>
              <input type="range" min="5" max="30" step="1" value={calcTerm} onChange={e => setCalcTerm(Number(e.target.value))} style={{ width: '100%', height: '8px', borderRadius: '4px', outline: 'none', cursor: 'pointer' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.5rem' }}>
                <span style={{ fontSize: '12px', color: C.textSecondary }}>5 years</span>
                <span style={{ fontSize: '12px', color: C.textSecondary }}>30 years</span>
              </div>
            </div>
            <div style={{ background: C.headerBg, borderRadius: '16px', padding: '2rem', textAlign: 'center' }}>
              <p style={{ fontSize: '14px', color: '#4a4a68', margin: '0 0 0.5rem', fontWeight: '500' }}>Monthly repayment</p>
              <p style={{ fontSize: '36px', fontWeight: '500', margin: 0, color: C.textPrimary }}>${fmtNZD(calcPMT(calcLoanAmount, calcRate, calcTerm))}</p>
            </div>
            <div style={{ marginTop: '1.5rem', padding: '1rem', background: C.inputBg, borderRadius: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                <span style={{ fontSize: '13px', color: C.textSecondary }}>Total to repay</span>
                <span style={{ fontSize: '13px', fontWeight: '500', color: C.textPrimary }}>${fmtNZD(calcPMT(calcLoanAmount, calcRate, calcTerm) * calcTerm * 12)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '13px', color: C.textSecondary }}>Total interest</span>
                <span style={{ fontSize: '13px', fontWeight: '500', color: C.textPrimary }}>${fmtNZD(calcPMT(calcLoanAmount, calcRate, calcTerm) * calcTerm * 12 - calcLoanAmount)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
      <Disclaimer />
    </div>
  );
}

// ─── 2. LOAN REPAYMENT ───────────────────────────────────────────────────────
function LoanRepayment() {
  const [loans, setLoans] = useState([{ id: '1', name: 'Loan 1', balance: 500000, rate: 6.5, years: 30, months: 0, interestOnly: false }]);
  const [showAmort, setShowAmort] = useState(false);
  const [freq, setFreq] = useState('monthly');

  const freqMap = { monthly: 12, fortnightly: 26, weekly: 52 };
  const freqLabel = { monthly: 'Monthly', fortnightly: 'Fortnightly', weekly: 'Weekly' };

  const addLoan = () => setLoans([...loans, { id: Date.now().toString(), name: `Loan ${loans.length + 1}`, balance: 0, rate: 0, years: 30, months: 0, interestOnly: false }]);
  const removeLoan = (id) => loans.length > 1 && setLoans(loans.filter(l => l.id !== id));
  const updateLoan = (id, field, value) => setLoans(loans.map(l => l.id === id ? { ...l, [field]: value } : l));

  const calcPayment = (l) => {
    const totalMonths = l.years * 12 + l.months;
    if (!totalMonths) return 0;
    const ppy = freqMap[freq];
    const n = (totalMonths / 12) * ppy;
    const r = l.rate / 100 / ppy;
    if (l.interestOnly) return (l.balance * l.rate / 100) / ppy;
    if (!r) return l.balance / n;
    return (l.balance * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  };

  const totalBalance = loans.reduce((s, l) => s + l.balance, 0);
  const wtdRate = totalBalance > 0 ? loans.reduce((s, l) => s + l.rate * l.balance, 0) / totalBalance : 0;
  const totalPayment = loans.reduce((s, l) => s + calcPayment(l), 0);

  const amortRows = (() => {
    const maxMonths = Math.max(...loans.map(l => l.years * 12 + l.months));
    if (!totalBalance || !maxMonths) return [];
    const ppy = freqMap[freq];
    const n = (maxMonths / 12) * ppy;
    const r = wtdRate / 100 / ppy;
    const pmt = r ? (totalBalance * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : totalBalance / n;
    const rows = [];
    let bal = totalBalance;
    for (let i = 1; i <= n && bal > 0.5; i++) {
      const int = bal * r;
      const prin = Math.min(pmt - int, bal);
      bal = Math.max(0, bal - prin);
      rows.push({ num: i, interest: int, principal: prin, payment: int + prin, balance: bal });
    }
    return rows;
  })();

  return (
    <div>
      <div style={{ ...card, padding: '1.25rem 1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <label style={{ fontSize: '14px', fontWeight: '500', color: C.textPrimary, whiteSpace: 'nowrap' }}>Repayment frequency</label>
            <select value={freq} onChange={e => setFreq(e.target.value)} style={{ background: 'rgba(255,255,255,0.8)', border: 'none', padding: '0.625rem 1rem', borderRadius: '10px', fontSize: '15px', fontWeight: '500', color: C.textPrimary, cursor: 'pointer', outline: 'none' }}>
              <option value="monthly">Monthly</option>
              <option value="fortnightly">Fortnightly</option>
              <option value="weekly">Weekly</option>
            </select>
          </div>
        </div>
      </div>

      {loans.map((loan) => (
        <div key={loan.id} style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
            <h3 style={{ fontSize: '18px', fontWeight: '500', margin: 0, color: C.textPrimary }}>{loan.name}</h3>
            {loans.length > 1 && (
              <button onClick={() => removeLoan(loan.id)} style={{ background: '#FFF0F0', border: 'none', color: '#C62828', padding: '0.5rem 1rem', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: '500' }}>Remove</button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {/* Loan balance */}
            <div style={{ width: '160px', flexShrink: 0 }}>
              <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>Loan balance</label>
              <div style={{ ...inputWrap, padding: '0.75rem 0.875rem' }}>
                <span style={{ fontSize: '15px', fontWeight: '500', flexShrink: 0 }}>$</span>
                <input type="text" value={fmtInput(loan.balance)} onChange={e => updateLoan(loan.id, 'balance', parseMoney(e.target.value))} style={{ ...inputStyle, fontSize: '15px', minWidth: 0 }} placeholder="500,000" />
              </div>
            </div>
            {/* Rate */}
            <div style={{ width: '110px', flexShrink: 0 }}>
              <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>Rate</label>
              <div style={{ ...inputWrap, padding: '0.75rem 0.75rem' }}>
                <input type="number" inputMode="decimal" step="0.01" value={loan.rate || ''} onChange={e => updateLoan(loan.id, 'rate', parseFloat(e.target.value) || 0)} style={{ ...inputStyle, fontSize: '15px', minWidth: 0, width: '52px' }} placeholder="6.5" />
                <span style={{ fontSize: '14px', fontWeight: '500', flexShrink: 0 }}>%</span>
              </div>
            </div>
            {/* Term */}
            <div style={{ flexShrink: 0 }}>
              <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>Term</label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <div style={{ width: '70px' }}>
                  <div style={{ ...inputWrap, padding: '0.75rem 0.75rem' }}>
                    <input type="number" inputMode="numeric" min="0" max="40" value={loan.years || ''} onChange={e => updateLoan(loan.id, 'years', Math.min(40, Math.max(0, parseInt(e.target.value) || 0)))} style={{ ...inputStyle, fontSize: '15px', minWidth: 0, width: '32px' }} placeholder="30" />
                  </div>
                  <span style={{ fontSize: '12px', color: C.textSecondary }}>Years</span>
                </div>
                <div style={{ width: '70px' }}>
                  <div style={{ ...inputWrap, padding: '0.75rem 0.75rem' }}>
                    <input type="number" inputMode="numeric" min="0" max="11" value={loan.months || ''} onChange={e => updateLoan(loan.id, 'months', Math.min(11, Math.max(0, parseInt(e.target.value) || 0)))} style={{ ...inputStyle, fontSize: '15px', minWidth: 0, width: '32px' }} placeholder="0" />
                  </div>
                  <span style={{ fontSize: '12px', color: C.textSecondary }}>Months</span>
                </div>
              </div>
            </div>
            {/* Loan type */}
            <div style={{ width: '160px', flexShrink: 0 }}>
              <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>Loan type</label>
              <select value={loan.interestOnly ? 'io' : 'pi'} onChange={e => updateLoan(loan.id, 'interestOnly', e.target.value === 'io')} style={{ ...selectStyle, padding: '0.75rem 0.875rem', fontSize: '14px' }}>
                <option value="pi">Principal & Interest</option>
                <option value="io">Interest Only</option>
              </select>
            </div>
            {/* Payment */}
            <div style={{ flex: 1, minWidth: '160px' }}>
              <label style={{ ...labelStyle, marginBottom: '0.5rem' }}>{freqLabel[freq]} payment</label>
              <div style={{ background: C.accentLight, borderRadius: '12px', padding: '0.75rem 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '22px', fontWeight: '500', color: C.green }}>${fmtNZD(calcPayment(loan), 2)}</span>
                <span style={{ fontSize: '13px', color: C.textSecondary }}>{freqLabel[freq]}</span>
              </div>
            </div>
          </div>
        </div>
      ))}

      <button onClick={addLoan} style={{ ...secondaryBtn, width: '100%', marginBottom: '1.5rem' }}>+ Add Another Loan</button>

      <div style={{ ...card, background: C.accentLight }}>
        <h3 style={{ fontSize: '18px', fontWeight: '500', margin: '0 0 1.5rem', color: C.textPrimary }}>Summary</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1.5rem', textAlign: 'center' }}>
          {[
            { label: 'Total loan amount', value: `$${fmtNZD(totalBalance)}` },
            { label: 'Weighted average rate', value: `${wtdRate.toFixed(2)}%` },
            { label: `Total ${freqLabel[freq].toLowerCase()} payment`, value: `$${fmtNZD(totalPayment, 2)}` },
          ].map((s, i) => (
            <div key={i}>
              <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0 0 0.5rem' }}>{s.label}</p>
              <p style={{ fontSize: '24px', fontWeight: '500', margin: 0, color: i === 2 ? C.green : C.textPrimary }}>{s.value}</p>
            </div>
          ))}
        </div>
      </div>

      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: showAmort ? '1.5rem' : 0 }}>
          <h3 style={{ fontSize: '18px', fontWeight: '500', margin: 0, color: C.textPrimary }}>Amortisation Schedule</h3>
          <button onClick={() => setShowAmort(!showAmort)} style={{ ...secondaryBtn, padding: '0.625rem 1.25rem', fontSize: '14px' }}>{showAmort ? 'Hide' : 'Show'} Schedule</button>
        </div>
        {showAmort && (
          <div style={{ overflowX: 'auto', marginTop: '1rem' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: C.inputBg }}>
                  {[freqLabel[freq], 'Payment', 'Principal', 'Interest', 'Balance'].map(h => (
                    <th key={h} style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: '500', color: C.textSecondary, borderBottom: `1px solid ${C.borderLight}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {amortRows.map((row, i) => (
                  <tr key={i} style={{ borderBottom: `1px solid ${C.borderLight}` }}>
                    <td style={{ padding: '0.625rem 1rem', textAlign: 'right', color: C.textSecondary }}>{row.num}</td>
                    <td style={{ padding: '0.625rem 1rem', textAlign: 'right' }}>${fmtNZD(row.payment, 2)}</td>
                    <td style={{ padding: '0.625rem 1rem', textAlign: 'right', color: C.green }}>${fmtNZD(row.principal, 2)}</td>
                    <td style={{ padding: '0.625rem 1rem', textAlign: 'right', color: C.red }}>${fmtNZD(row.interest, 2)}</td>
                    <td style={{ padding: '0.625rem 1rem', textAlign: 'right', fontWeight: '500' }}>${fmtNZD(row.balance, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Disclaimer />
    </div>
  );
}

// ─── 3. QUICK REPAY ──────────────────────────────────────────────────────────
// Whole number / decimal input that lets the box be empty while typing, and
// only passes a clamped number up once the value is valid. (The old version
// put "1" back the moment the box was cleared, so typing 25 gave 125 years.)
const BoundedNumberField = ({ label, value, onChange, min, max, step = 1, decimals = false, suffix, hint }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]);
  const clamp = (n) => Math.min(max, Math.max(min, n));
  const handle = (e) => {
    const t = e.target.value;
    setText(t);
    const n = decimals ? parseFloat(t) : parseInt(t, 10);
    if (!isNaN(n) && n >= min && n <= max) onChange(n);
  };
  const blur = () => {
    const n = decimals ? parseFloat(text) : parseInt(text, 10);
    const v = isNaN(n) ? value : clamp(n);
    setText(String(v));
    onChange(v);
  };
  return (
    <div style={{ marginBottom: '1.5rem' }}>
      <label style={labelStyle}>{label}</label>
      <div style={inputWrap}>
        <input type="number" inputMode={decimals ? 'decimal' : 'numeric'} min={min} max={max} step={step}
          value={text} onChange={handle} onBlur={blur} style={{ ...inputStyle, minWidth: 0 }} />
        {suffix && <span style={{ fontSize: '16px', color: C.textSecondary, fontWeight: '500', flexShrink: 0 }}>{suffix}</span>}
      </div>
      {hint && <p style={{ fontSize: '13px', color: C.textSecondary, margin: '0.5rem 0 0' }}>{hint}</p>}
    </div>
  );
};

// Waits until typing pauses before passing the value on, so the schedule and
// chart aren't rebuilt on every keystroke.
function useDebounced(value, delay = 250) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), delay); return () => clearTimeout(t); }, [value, delay]);
  return v;
}

const QR_FREQ = { Monthly: 12, Fortnightly: 26, Weekly: 52 };
const QR_MAX_LOAN = 20000000;
const QR_MAX_RATE = 30;

// Pure function so it can be tested on its own.
// Periods are numbered from 1; extras and lump sums timed "after 0 years" land
// on the first payment.
function quickRepaySchedule({ loanAmount, rate, years, freq, extraAmt = 0, extraAfter = 0, lumpSum = 0, lumpAfter = 0 }) {
  const ppy = QR_FREQ[freq] || 12;
  const n = Math.round(years * ppy);
  const rp = rate / 100 / ppy;
  if (!(loanAmount > 0) || !(n > 0) || !(rate >= 0)) return null;
  const pmt = rp === 0 ? loanAmount / n : (loanAmount * rp) / (1 - Math.pow(1 + rp, -n));
  const extraStart = Math.max(1, Math.round(extraAfter * ppy) + 1);
  const lumpPeriod = Math.max(1, Math.round(lumpAfter * ppy) + 1);
  let bal = loanAmount, totalInterest = 0, periods = 0;
  const yearly = []; // one row per year of the loan
  let yr = { interest: 0, principal: 0 };
  for (let i = 1; i <= n && bal > 0.005; i++) {
    const interest = bal * rp;
    let prin = pmt - interest;
    if (extraAmt > 0 && i >= extraStart) prin += extraAmt;
    if (lumpSum > 0 && i === lumpPeriod) prin += lumpSum;
    if (prin > bal) prin = bal;
    bal = Math.max(0, bal - prin);
    totalInterest += interest;
    periods = i;
    yr.interest += interest; yr.principal += prin;
    if (i % ppy === 0 || bal <= 0.005 || i === n) {
      yearly.push({ year: Math.ceil(i / ppy), interest: yr.interest, principal: yr.principal, paid: yr.interest + yr.principal, balance: bal });
      yr = { interest: 0, principal: 0 };
    }
  }
  return { pmt, periods, totalInterest, yearly, ppy };
}

// Chart points: one per year is plenty and keeps the chart light on phones
const toChartPoints = (loanAmount, withExtra, base) => {
  const out = [];
  for (let y = 0; y <= base.yearly.length; y++) {
    const w = y === 0 ? loanAmount : withExtra.yearly[y - 1] ? withExtra.yearly[y - 1].balance : null;
    out.push({ year: y, withExtra: w, original: y === 0 ? loanAmount : base.yearly[y - 1].balance });
  }
  return out;
};

function QuickRepay() {
  const windowWidth = useWindowWidth();
  const isMobile = windowWidth < 768;
  const [loanAmount, setLoanAmount] = useState(500000);
  const [rate, setRate] = useState(5.75);
  const [years, setYears] = useState(30);
  const [freq, setFreq] = useState('Fortnightly');
  const [extraAmt, setExtraAmt] = useState(100);
  const [extraAfter, setExtraAfter] = useState(0);
  const [lumpSum, setLumpSum] = useState(0);
  const [lumpAfter, setLumpAfter] = useState(0);
  const [showSchedule, setShowSchedule] = useState(false);

  const inputs = useDebounced({
    loanAmount: Math.min(loanAmount, QR_MAX_LOAN), rate: Math.min(rate, QR_MAX_RATE), years, freq,
    extraAmt, extraAfter, lumpSum, lumpAfter,
  });

  const results = React.useMemo(() => {
    const withExtra = quickRepaySchedule(inputs);
    const base = quickRepaySchedule({ ...inputs, extraAmt: 0, lumpSum: 0 });
    if (!withExtra || !base) return null;
    return {
      withExtra, base,
      interestSaved: Math.max(0, base.totalInterest - withExtra.totalInterest),
      monthsSaved: Math.max(0, (base.periods - withExtra.periods) / base.ppy * 12),
      chart: toChartPoints(inputs.loanAmount, withExtra, base),
    };
  }, [inputs]);

  const reset = () => { setLoanAmount(500000); setRate(5.75); setYears(30); setFreq('Fortnightly'); setExtraAmt(100); setExtraAfter(0); setLumpSum(0); setLumpAfter(0); };
  const freqWord = { Monthly: 'month', Fortnightly: 'fortnight', Weekly: 'week' }[freq];
  const hasExtras = extraAmt > 0 || lumpSum > 0;
  const saving = results && results.interestSaved > 0.5;
  const grid = { display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)', columnGap: '1.5rem' };
  const sectionTitle = { fontSize: '16px', fontWeight: '500', margin: '0 0 1rem', color: C.textPrimary };

  return (
    <div>
      <div style={card}>
        <h3 style={sectionTitle}>Your loan</h3>
        <div style={grid}>
          <MoneyField label="Loan amount" value={loanAmount} onChange={v => setLoanAmount(Math.min(v, QR_MAX_LOAN))} placeholder="500,000" />
          <RateField label="Interest rate" value={rate} onChange={v => setRate(Math.min(v, QR_MAX_RATE))} placeholder="5.75" />
          <BoundedNumberField label="Loan term" value={years} onChange={setYears} min={1} max={40} suffix="years" />
        </div>
        <div style={{ marginBottom: '1.5rem' }}>
          <label style={labelStyle}>Repayment frequency</label>
          <SegmentedToggle options={['Weekly', 'Fortnightly', 'Monthly'].map(f => ({ value: f, label: f }))} value={freq} onChange={setFreq} />
        </div>

        <div style={{ borderTop: `1px solid ${C.borderLight}`, margin: '0.5rem 0 1.5rem' }} />
        <h3 style={sectionTitle}>Extra repayments</h3>
        <div style={grid}>
          <MoneyField label={`Extra per ${freqWord}`} value={extraAmt} onChange={setExtraAmt} placeholder="0" />
          <BoundedNumberField label="Starting after" value={extraAfter} onChange={setExtraAfter} min={0} max={40} step={0.5} decimals suffix="years" hint="0 means from your next repayment" />
          <div />
          <MoneyField label="One off lump sum" value={lumpSum} onChange={setLumpSum} placeholder="0" />
          <BoundedNumberField label="Paid after" value={lumpAfter} onChange={setLumpAfter} min={0} max={40} step={0.5} decimals suffix="years" hint="0 means now" />
        </div>
        <button onClick={reset} style={{ ...secondaryBtn, width: isMobile ? '100%' : 'auto', background: '#FFF0F0', color: C.red }}>Reset</button>
      </div>

      {!results && (
        <div style={{ ...card, textAlign: 'center', background: C.accentLight }}>
          <p style={{ color: C.textSecondary, margin: 0 }}>Enter a loan amount, rate and term to see your results</p>
        </div>
      )}

      {results && (
        <>
          <div style={{ ...card, background: saving ? C.greenBg : C.accentLight, border: `2px solid ${saving ? C.greenBorder : 'rgba(168,181,229,0.3)'}`, textAlign: 'center' }}>
            {saving ? (
              <h3 style={{ fontSize: '20px', fontWeight: '500', margin: 0, color: C.textPrimary, lineHeight: 1.5 }}>
                You could save <span style={{ color: C.green }}>${fmtNZD(results.interestSaved)}</span> in interest
                {results.monthsSaved >= 1 && <> and be mortgage free <span style={{ color: C.green }}>{fmtYrsMonths(results.monthsSaved)}</span> sooner</>}.
              </h3>
            ) : (
              <h3 style={{ fontSize: '18px', fontWeight: '500', margin: 0, color: C.textPrimary }}>
                {hasExtras ? 'Your extra repayments start after the loan is already paid off. Try an earlier start.' : 'Add an extra repayment or lump sum to see what you could save.'}
              </h3>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
            <StatCard label={`Regular repayment`} value={`$${fmtNZD(results.base.pmt)}`} sub={`per ${freqWord}`} />
            <StatCard label="With extra" value={`$${fmtNZD(results.base.pmt + (extraAmt || 0))}`} sub={`per ${freqWord}`} />
            <StatCard label="Paid off in" value={fmtYrsMonths(results.withExtra.periods / results.withExtra.ppy * 12)} sub={`instead of ${fmtYrsMonths(results.base.periods / results.base.ppy * 12)}`} />
            <StatCard label="Total interest" value={`$${fmtNZD(results.withExtra.totalInterest)}`} sub={`instead of $${fmtNZD(results.base.totalInterest)}`} />
          </div>

          <div style={card}>
            <h3 style={sectionTitle}>Loan balance over time</h3>
            <Suspense fallback={<div style={{ height: isMobile ? 220 : 280 }} />}>
              <BalanceChart data={results.chart} height={isMobile ? 220 : 280} colors={{ original: C.orange, withExtra: C.accent }} fmtNZD={fmtNZD} />
            </Suspense>
          </div>

          <div style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
              <h3 style={{ ...sectionTitle, margin: 0 }}>Year by year</h3>
              <button onClick={() => setShowSchedule(s => !s)} style={{ ...secondaryBtn, padding: '0.625rem 1.25rem', fontSize: '14px' }}>{showSchedule ? 'Hide' : 'Show'} schedule</button>
            </div>
            {showSchedule && (
              <div style={{ overflowX: 'auto', marginTop: '1rem' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: C.inputBg }}>
                      {['Year', 'Paid', 'Principal', 'Interest', 'Balance'].map(h => <th key={h} style={{ padding: '0.75rem', textAlign: 'right', fontWeight: '500', color: C.textSecondary, borderBottom: `1px solid ${C.borderLight}`, whiteSpace: 'nowrap' }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {results.withExtra.yearly.map(row => (
                      <tr key={row.year} style={{ borderBottom: `1px solid ${C.borderLight}` }}>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', color: C.textSecondary }}>{row.year}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right' }}>${fmtNZD(row.paid)}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', color: C.green }}>${fmtNZD(row.principal)}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', color: C.red }}>${fmtNZD(row.interest)}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', fontWeight: '500' }}>${fmtNZD(row.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
      <Disclaimer />
    </div>
  );
}

// ─── 4. MORTGAGE COMPARISON ──────────────────────────────────────────────────
const MCTextField = ({ label, value, onChange, placeholder }) => (
  <div>
    <label style={{ fontSize: '12px', fontWeight: '500', color: C.textSecondary, display: 'block', marginBottom: '0.375rem' }}>{label}</label>
    <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      style={{ width: '100%', background: C.inputBg, border: 'none', padding: '0.625rem 0.875rem', borderRadius: '8px', fontSize: '14px', color: C.textPrimary, outline: 'none', boxSizing: 'border-box' }} />
  </div>
);

const MCNumField = ({ label, value, onChange, placeholder, suffix }) => (
  <div>
    <label style={{ fontSize: '12px', fontWeight: '500', color: C.textSecondary, display: 'block', marginBottom: '0.375rem' }}>{label}</label>
    <div style={{ display: 'flex', alignItems: 'center', background: C.inputBg, borderRadius: '8px', overflow: 'hidden' }}>
      <input type="number" inputMode="decimal" step="0.01" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        style={{ flex: 1, border: 'none', background: 'transparent', padding: '0.625rem 0.875rem', fontSize: '14px', color: C.textPrimary, outline: 'none', boxSizing: 'border-box' }} />
      {suffix && <span style={{ padding: '0 0.75rem', fontSize: '14px', color: C.textSecondary, flexShrink: 0 }}>{suffix}</span>}
    </div>
  </div>
);

const MCCurrencyField = ({ label, value, onChange, placeholder }) => {
  const [display, setDisplay] = React.useState(value ? Number(value).toLocaleString('en-NZ') : '');

  const handleChange = (e) => {
    const raw = e.target.value.replace(/,/g, '');
    setDisplay(e.target.value);
    onChange(raw);
  };

  const handleBlur = () => {
    const num = parseFloat(value.toString().replace(/,/g, ''));
    if (!isNaN(num)) {
      setDisplay(num.toLocaleString('en-NZ'));
    } else {
      setDisplay('');
    }
  };

  const handleFocus = () => {
    const raw = value.toString().replace(/,/g, '');
    setDisplay(raw);
  };

  return (
    <div>
      <label style={{ fontSize: '12px', fontWeight: '500', color: C.textSecondary, display: 'block', marginBottom: '0.375rem' }}>{label}</label>
      <div style={{ display: 'flex', alignItems: 'center', background: C.inputBg, borderRadius: '8px', padding: '0.625rem 0.875rem', gap: '4px' }}>
        <span style={{ fontSize: '14px', color: C.textSecondary, flexShrink: 0 }}>$</span>
        <input
          type="text"
          inputMode="numeric"
          value={display}
          onChange={handleChange}
          onBlur={handleBlur}
          onFocus={handleFocus}
          placeholder={placeholder}
          style={{ flex: 1, border: 'none', background: 'transparent', fontSize: '14px', color: C.textPrimary, outline: 'none' }}
        />
      </div>
    </div>
  );
};

function MortgageComparison() {
  const initLoan = () => ({ name: '', amount: '', rate: '', curRepayment: '', curFreq: 'Monthly', newRate: '', newRepayment: '', newFreq: 'Monthly' });
  const [loans, setLoans] = useState([initLoan(), initLoan(), initLoan(), initLoan()]);
  const [results, setResults] = useState([]);

  const freqPeriods = { Weekly: 52, Fortnightly: 26, Monthly: 12 };

  const update = (i, field, value) => {
    const next = [...loans];
    next[i] = { ...next[i], [field]: value };
    setLoans(next);
  };

  const calcTerm = (amt, r, pmt, freq) => {
    const ppy = freqPeriods[freq];
    const rp = r / 100 / ppy;
    if (!rp) return { months: Math.ceil(amt / pmt) / ppy * 12, interest: 0 };
    const n = -Math.log(1 - (amt * rp) / pmt) / Math.log(1 + rp);
    return { months: n / ppy * 12, interest: Math.max(0, n * pmt - amt) };
  };

  const calc = () => {
    setResults(loans.map(l => {
      const amt = parseFloat(l.amount.toString().replace(/,/g, '')) || 0;
      const rate = parseFloat(l.rate) || 0;
      const curRep = parseFloat(l.curRepayment.toString().replace(/,/g, '')) || 0;
      if (!amt || !rate || !curRep) return null;
      const cur = calcTerm(amt, rate, curRep, l.curFreq);
      const nr = parseFloat(l.newRate) || rate;
      const nrep = parseFloat(l.newRepayment.toString().replace(/,/g, '')) || curRep;
      const nw = calcTerm(amt, nr, nrep, l.newFreq);
      return { curTerm: fmtYrsMonths(cur.months), newTerm: fmtYrsMonths(nw.months), saved: Math.max(0, cur.months - nw.months), interestSaved: Math.max(0, cur.interest - nw.interest) };
    }));
  };

  const reset = () => { setLoans([initLoan(), initLoan(), initLoan(), initLoan()]); setResults([]); };

  const inputStyle2 = { width: '100%', background: C.inputBg, border: 'none', padding: '0.625rem 0.875rem', borderRadius: '8px', fontSize: '14px', color: C.textPrimary, outline: 'none', boxSizing: 'border-box' };

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
        {loans.map((l, i) => (
          <div key={i} style={{ ...card, marginBottom: 0, padding: '1.25rem' }}>
            <h4 style={{ fontSize: '15px', fontWeight: '500', margin: '0 0 1rem', color: C.textPrimary }}>Loan {i + 1}</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
              <MCTextField label="Loan name (optional)" value={l.name} onChange={v => update(i, 'name', v)} placeholder={`Loan ${i + 1}`} />
              <MCCurrencyField label="Loan amount ($)" value={l.amount} onChange={v => update(i, 'amount', v)} placeholder="500,000" />
              <MCNumField label="Current interest rate" value={l.rate} onChange={v => update(i, 'rate', v)} placeholder="5.99" suffix="%" />
              <MCCurrencyField label="Current repayment ($)" value={l.curRepayment} onChange={v => update(i, 'curRepayment', v)} placeholder="0" />
              <div>
                <label style={{ fontSize: '12px', fontWeight: '500', color: C.textSecondary, display: 'block', marginBottom: '0.375rem' }}>Frequency</label>
                <select value={l.curFreq} onChange={e => update(i, 'curFreq', e.target.value)} style={{ ...selectStyle, padding: '0.625rem 0.875rem', fontSize: '14px' }}>
                  {['Monthly', 'Fortnightly', 'Weekly'].map(f => <option key={f}>{f}</option>)}
                </select>
              </div>
              <div style={{ borderTop: `1px solid ${C.borderLight}`, paddingTop: '0.875rem' }}>
                <MCNumField label="New interest rate" value={l.newRate} onChange={v => update(i, 'newRate', v)} placeholder="Optional" suffix="%" />
              </div>
              <MCCurrencyField label="New repayment ($)" value={l.newRepayment} onChange={v => update(i, 'newRepayment', v)} placeholder="Optional" />
              <div>
                <label style={{ fontSize: '12px', fontWeight: '500', color: C.textSecondary, display: 'block', marginBottom: '0.375rem' }}>New frequency</label>
                <select value={l.newFreq} onChange={e => update(i, 'newFreq', e.target.value)} style={{ ...selectStyle, padding: '0.625rem 0.875rem', fontSize: '14px' }}>
                  {['Monthly', 'Fortnightly', 'Weekly'].map(f => <option key={f}>{f}</option>)}
                </select>
              </div>
              {results[i] && (
                <div style={{ background: C.accentLight, borderRadius: '10px', padding: '1rem', marginTop: '0.5rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '13px' }}>
                    <div><p style={{ color: C.textSecondary, margin: '0 0 0.25rem' }}>Current term</p><p style={{ fontWeight: '500', margin: 0 }}>{results[i].curTerm}</p></div>
                    <div><p style={{ color: C.textSecondary, margin: '0 0 0.25rem' }}>New term</p><p style={{ fontWeight: '500', margin: 0 }}>{results[i].newTerm}</p></div>
                    {results[i].saved > 0 && <div style={{ gridColumn: '1/-1' }}><p style={{ color: C.textSecondary, margin: '0 0 0.25rem' }}>Time saved</p><p style={{ fontWeight: '500', margin: 0, color: C.green }}>{fmtYrsMonths(results[i].saved)}</p></div>}
                    {results[i].interestSaved > 0 && <div style={{ gridColumn: '1/-1' }}><p style={{ color: C.textSecondary, margin: '0 0 0.25rem' }}>Interest saved</p><p style={{ fontWeight: '500', margin: 0, color: C.green }}>${fmtNZD(results[i].interestSaved)}</p></div>}
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem' }}>
        <button onClick={calc} style={{ ...primaryBtn, flex: 1 }}>Calculate Comparison</button>
        <button onClick={reset} style={{ ...secondaryBtn, flex: 1, background: '#FFF0F0', color: C.red }}>Reset All</button>
      </div>
      <Disclaimer />
    </div>
  );
}

// ─── 5. BREAK EVEN ───────────────────────────────────────────────────────────
function BreakEven() {
  const isMobile = useWindowWidth() < 768;
  const [balance, setBalance] = useState(500000);
  const [curRate, setCurRate] = useState(6.5);
  const [breakFee, setBreakFee] = useState(12000);
  const [newRate, setNewRate] = useState(5.0);
  const [newTermMonths, setNewTermMonths] = useState(36);
  const [followRate, setFollowRate] = useState(6.0);
  const [fixedExpiry, setFixedExpiry] = useState('');
  const [maturityDate, setMaturityDate] = useState('');
  const [result, setResult] = useState(null);

  const parseDate = (s) => { const parts = s.split('/'); if (parts.length !== 3) return null; const d = new Date(parts[2], parts[1] - 1, parts[0]); return isNaN(d) ? null : d; };

  const monthsBetween = (a, b) => {
    if (b <= a) return 0;
    const y = b.getFullYear() - a.getFullYear();
    const m = b.getMonth() - a.getMonth();
    const d = b.getDate() - a.getDate();
    return Math.max(0, Math.ceil(y * 12 + m + (d < 0 ? -1 : 0)));
  };

  const pmt = (r, n, pv) => { if (!r) return pv / n; const f = Math.pow(1 + r, n); return pv * (r * f) / (f - 1); };

  const calc = () => {
    const today = new Date();
    const expiry = parseDate(fixedExpiry);
    const maturity = parseDate(maturityDate);
    if (!expiry || !maturity) return;

    const monthsToMat = monthsBetween(today, maturity);
    const monthsToExp = monthsBetween(today, expiry);
    const window = newTermMonths;

    const rCur = curRate / 100 / 12, rNew = newRate / 100 / 12, rFollow = followRate / 100 / 12;
    const pMin = pmt(rCur, monthsToMat, balance);
    const pMinNew = pmt(rNew, monthsToMat, balance);

    // Stay scenario
    let stayBal = balance, stayInt = 0;
    for (let m = 1; m <= window; m++) {
      if (stayBal <= 0) break;
      const r = m <= monthsToExp ? rCur : rFollow;
      const p = m <= monthsToExp ? pMin : pmt(r, monthsToMat - m, stayBal);
      const interest = stayBal * r;
      const prin = Math.min(p - interest, stayBal);
      stayBal = Math.max(0, stayBal - prin);
      stayInt += interest;
    }

    // Break scenario
    let breakBal = balance, breakInt = 0;
    for (let m = 1; m <= window; m++) {
      if (breakBal <= 0) break;
      const interest = breakBal * rNew;
      const prin = Math.min(pMinNew - interest, breakBal);
      breakBal = Math.max(0, breakBal - prin);
      breakInt += interest;
    }

    const delta = (stayInt + stayBal) - (breakInt + breakBal + breakFee);
    setResult({ delta, stayInt, stayBal, breakInt, breakBal, window, expiry: expiry < today });
  };

  return (
    <div>
      <div style={card}>
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)', columnGap: '1.5rem' }}>
          <MoneyField label="Loan balance" value={balance} onChange={setBalance} />
          <RateField label="Current fixed rate (%)" value={curRate} onChange={setCurRate} />
          <MoneyField label="Break fee" value={breakFee} onChange={setBreakFee} />
          <RateField label="Proposed new rate (%)" value={newRate} onChange={setNewRate} />
          <div style={{ marginBottom: '1.5rem' }}>
            <label style={labelStyle}>New fixed term (months)</label>
            <div style={inputWrap}><input type="number" inputMode="numeric" value={newTermMonths} onChange={e => setNewTermMonths(parseInt(e.target.value) || 0)} style={inputStyle} /></div>
          </div>
          <RateField label="Assumed follow-on rate (%)" value={followRate} onChange={setFollowRate} hint="Rate used for 'stay' scenario after fixed expiry" />
          <div style={{ marginBottom: '1.5rem' }}>
            <label style={labelStyle}>Fixed term expiry date</label>
            <div style={inputWrap}><input type="text" value={fixedExpiry} onChange={e => setFixedExpiry(e.target.value)} placeholder="DD/MM/YYYY" style={inputStyle} /></div>
          </div>
          <div style={{ marginBottom: '1.5rem' }}>
            <label style={labelStyle}>Loan maturity date</label>
            <div style={inputWrap}><input type="text" value={maturityDate} onChange={e => setMaturityDate(e.target.value)} placeholder="DD/MM/YYYY" style={inputStyle} /></div>
          </div>
        </div>
        <button onClick={calc} style={{ ...primaryBtn, width: '100%', marginTop: '0.5rem' }}>Calculate Break-Even</button>
      </div>

      {result && (
        <div style={{ ...card, background: result.delta > 0 ? C.greenBg : C.redBg, border: `2px solid ${result.delta > 0 ? C.greenBorder : C.redBorder}` }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '48px', marginBottom: '1rem' }}>{result.delta > 0 ? '✅' : '❌'}</div>
            <h3 style={{ fontSize: '20px', fontWeight: '500', margin: '0 0 1rem', color: C.textPrimary }}>
              {result.delta > 0
                ? `Breaking and refixing could save approximately $${fmtNZD(Math.abs(result.delta))} over the next ${result.window} months.`
                : `Breaking now may cost approximately $${fmtNZD(Math.abs(result.delta))} more over the next ${result.window} months.`}
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '1.5rem' }}>
              <div style={{ background: 'rgba(255,255,255,0.6)', borderRadius: '12px', padding: '1.25rem' }}>
                <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 0.5rem', fontWeight: '500' }}>Stay scenario</p>
                <p style={{ fontSize: '13px', color: '#4a4a68', margin: 0 }}>Interest: ${fmtNZD(result.stayInt)}</p>
                <p style={{ fontSize: '13px', color: '#4a4a68', margin: 0 }}>Balance: ${fmtNZD(result.stayBal)}</p>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.6)', borderRadius: '12px', padding: '1.25rem' }}>
                <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 0.5rem', fontWeight: '500' }}>Break scenario</p>
                <p style={{ fontSize: '13px', color: '#4a4a68', margin: 0 }}>Interest: ${fmtNZD(result.breakInt)}</p>
                <p style={{ fontSize: '13px', color: '#4a4a68', margin: 0 }}>Balance: ${fmtNZD(result.breakBal)}</p>
                <p style={{ fontSize: '13px', color: '#4a4a68', margin: 0 }}>Break fee: ${fmtNZD(breakFee)}</p>
              </div>
            </div>
          </div>
        </div>
      )}
      <Disclaimer />
    </div>
  );
}

// ─── 6. COST TO WAIT ─────────────────────────────────────────────────────────
function CostToWait() {
  const [loans, setLoans] = useState([{ id: '1', name: '', balance: 0, curRate: 0, newRate: 0 }]);
  const [compareDate, setCompareDate] = useState('');

  const addLoan = () => setLoans([...loans, { id: Date.now().toString(), name: '', balance: 0, curRate: 0, newRate: 0 }]);
  const removeLoan = (id) => loans.length > 1 && setLoans(loans.filter(l => l.id !== id));
  const updateLoan = (id, field, value) => setLoans(loans.map(l => l.id === id ? { ...l, [field]: value } : l));

  const parseCompareDate = () => {
    if (!compareDate) return null;
    const parts = compareDate.split('/');
    if (parts.length !== 3) return null;
    return new Date(parts[2], parts[1] - 1, parts[0]);
  };

  const getDays = () => {
    const d = parseCompareDate();
    if (!d) return 0;
    return Math.ceil((d - new Date()) / (1000 * 60 * 60 * 24));
  };

  const metrics = (l) => {
    const daily = (bal, r) => (bal * r) / 100 / 365;
    const dCur = daily(l.balance, l.curRate), dNew = daily(l.balance, l.newRate);
    return {
      daily: { cur: dCur, new: dNew, diff: dNew - dCur },
      monthly: { cur: dCur * 30.4167, new: dNew * 30.4167, diff: (dNew - dCur) * 30.4167 },
      annual: { cur: l.balance * l.curRate / 100, new: l.balance * l.newRate / 100, diff: l.balance * (l.newRate - l.curRate) / 100 },
    };
  };

  const days = getDays();
  const fmt = (v) => `$${Math.abs(v).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div>
      <div style={card}>
        <h3 style={{ fontSize: '16px', fontWeight: '500', margin: '0 0 1rem', color: C.textPrimary }}>Comparison date (optional)</h3>
        <div style={{ ...inputWrap, maxWidth: '280px' }}>
          <i className="ti ti-calendar" style={{ fontSize: '18px', color: C.textSecondary }} />
          <input type="text" value={compareDate} onChange={e => setCompareDate(e.target.value)} placeholder="DD/MM/YYYY" style={inputStyle} />
        </div>
        {days > 0 && <p style={{ fontSize: '14px', color: C.textSecondary, marginTop: '0.75rem' }}>{days} days until comparison date</p>}
      </div>

      {loans.map((loan, idx) => {
        const m = loan.balance > 0 && loan.curRate > 0 && loan.newRate > 0 ? metrics(loan) : null;
        return (
          <div key={loan.id} style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ fontSize: '16px', fontWeight: '500', margin: 0, color: C.textPrimary }}>Loan {idx + 1}</h3>
              {loans.length > 1 && <button onClick={() => removeLoan(loan.id)} style={{ background: '#FFF0F0', border: 'none', color: C.red, padding: '0.5rem 1rem', borderRadius: '8px', cursor: 'pointer', fontSize: '14px' }}>Remove</button>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: m ? '1.5rem' : 0 }}>
              <div>
                <label style={labelStyle}>Loan name (optional)</label>
                <div style={inputWrap}><input type="text" value={loan.name} onChange={e => updateLoan(loan.id, 'name', e.target.value)} placeholder="e.g. Fixed 1 year" style={inputStyle} /></div>
              </div>
              <MoneyField label="Loan balance" value={loan.balance} onChange={v => updateLoan(loan.id, 'balance', v)} />
              <RateField label="Current rate (%)" value={loan.curRate} onChange={v => updateLoan(loan.id, 'curRate', v)} />
              <RateField label="Proposed rate (%)" value={loan.newRate} onChange={v => updateLoan(loan.id, 'newRate', v)} />
            </div>
            {m && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                  <thead>
                    <tr style={{ background: C.inputBg }}>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'left', fontWeight: '500', color: C.textSecondary, borderBottom: `1px solid ${C.borderLight}` }}>Period</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: '500', color: C.textSecondary, borderBottom: `1px solid ${C.borderLight}` }}>Current Rate</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: '500', color: C.textSecondary, borderBottom: `1px solid ${C.borderLight}` }}>Proposed Rate</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: '500', color: C.textSecondary, borderBottom: `1px solid ${C.borderLight}` }}>Difference</th>
                      {days > 0 && <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: '500', color: C.textSecondary, borderBottom: `1px solid ${C.borderLight}` }}>Cost to Date</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { label: 'Daily', data: m.daily, costToDate: days > 0 ? m.daily.diff * days : null },
                      { label: 'Monthly', data: m.monthly, costToDate: null },
                      { label: 'Annual', data: m.annual, costToDate: null },
                    ].map((row, i) => (
                      <tr key={i} style={{ borderBottom: `1px solid ${C.borderLight}` }}>
                        <td style={{ padding: '0.75rem 1rem' }}>{row.label}</td>
                        <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>{fmt(row.data.cur)}</td>
                        <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>{fmt(row.data.new)}</td>
                        <td style={{ padding: '0.75rem 1rem', textAlign: 'right', color: row.data.diff > 0 ? C.red : C.green, fontWeight: '500' }}>{row.data.diff > 0 ? '+' : '-'}{fmt(row.data.diff)}</td>
                        {days > 0 && <td style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: '500', color: row.costToDate ? (row.costToDate > 0 ? C.red : C.green) : C.textSecondary }}>{row.costToDate != null ? (row.costToDate > 0 ? '+' : '-') + fmt(row.costToDate) : '—'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
      <button onClick={addLoan} style={{ ...secondaryBtn, width: '100%', marginBottom: '1.5rem' }}>+ Add Another Loan</button>
      <Disclaimer />
    </div>
  );
}

// ─── ROOT APP ─────────────────────────────────────────────────────────────────
// Page titles, descriptions and canonical links live in src/seo.js.
// LEGAL_PAGES is kept for the legal page components that read it.
const LEGAL_PAGES = { privacy: SEO_PAGES['/privacy'], terms: SEO_PAGES['/terms'] };

// prerender is passed by the build step (vite.config.js), which renders each
// public page to plain HTML. The app renders the same either way.
export default function App({ prerender = false }) { // eslint-disable-line no-unused-vars
  const [path, setPath] = useState(window.location.pathname);
  const activeTab = tabFromPath(path);
  const hero = heroFor(activeTab, path);

  // Navigate inside the app. Firing popstate lets the First Home Playbook's
  // own router (which listens for it) follow along too.
  const go = (to) => {
    const [pathname] = to.split('#');
    if (to !== window.location.pathname + window.location.hash) window.history.pushState({}, '', to);
    setPath(pathname || '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    if (!to.includes('#')) window.scrollTo(0, 0);
  };
  const { user, loading, signOut, refreshUser } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showSavedScenarios, setShowSavedScenarios] = useState(false);
  const [showSaveName, setShowSaveName] = useState(false);
  const [scenarioName, setScenarioName] = useState('');
  const [pendingSave, setPendingSave] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const handleSavePrompt = (inputs, results) => {
    if (!user) {
      setPendingSave({ inputs, results });
      setShowAuthModal(true);
    } else {
      setPendingSave({ inputs, results });
      setShowSaveName(true);
    }
  };

  const handleAuthSuccess = async () => {
    await refreshUser();
    setShowAuthModal(false);
    if (pendingSave) setShowSaveName(true);
  };

  const handleSaveConfirm = async () => {
    if (!pendingSave) return;
    const name = scenarioName.trim() || 'My Scenario';
    await supabase.saveScenario(name, pendingSave.results);
    setShowSaveName(false);
    setPendingSave(null);
    setScenarioName('');
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const renderTab = () => {
    switch (activeTab) {
      case 'borrow': return (
        <BorrowChecker
          onSavePrompt={!user ? () => { setShowAuthModal(true); } : null}
          onSave={user ? (inputs, results) => handleSavePrompt(inputs, results) : null}
          onTalk={() => go(BOOK_A_CALL_PATH)}
        />
      );
      case 'repayment': return <LoanRepayment />;
      case 'quickrepay': return <QuickRepay />;
      case 'comparison': return <MortgageComparison />;
      case 'breakeven': return <BreakEven />;
      case 'costtowait': return <CostToWait />;
      case 'first-home-playbook': return <FirstHomePlaybookRouter onExit={() => go('/')} />;
      case 'welcome': return <Welcome go={go} />;
      case 'articles': return <ArticlesPage path={path} go={go} />;
      case 'privacy': return <PrivacyPage onBack={() => go('/')} onNavigate={handleSetActiveTab} />;
      case 'terms': return <TermsPage onBack={() => go('/')} onNavigate={handleSetActiveTab} />;
      default: return <BorrowChecker />;
    }
  };

  const handleSetActiveTab = (id) => go(TAB_PATHS[id] || '/');

  useEffect(() => {
    const syncFromPath = () => setPath(window.location.pathname);
    window.addEventListener('popstate', syncFromPath);
    return () => window.removeEventListener('popstate', syncFromPath);
  }, []);

  // Page title, description and canonical link for the current page.
  useEffect(() => { applySeo(path); }, [path]);

  // No full-page "Loading..." screen: the page (already in the HTML from the
  // build step) stays on screen while the sign-in check runs in the background.


  return (
    <div style={{ minHeight: '100vh', background: C.bg, width: '100%', boxSizing: 'border-box' }}>
      <TopNav
        path={path}
        go={go}
        user={user}
        authLoading={loading}
        onSignIn={() => setShowAuthModal(true)}
        onSignOut={signOut}
        onSavedScenarios={() => setShowSavedScenarios(true)}
      />
      {activeTab === 'home' && <Home go={go} />}
      <PageHero hero={hero} go={go} />
      <div style={{ maxWidth: '1100px', margin: hero ? '-64px auto 0' : '0 auto', padding: hero ? '0 1rem 1.5rem' : activeTab === 'home' ? '0.5rem 1rem 1.5rem' : '1.5rem 1rem', boxSizing: 'border-box', position: 'relative' }}>
        {activeTab !== 'home' && renderTab()}
        {activeTab !== 'home' && activeTab !== 'articles' && <RelatedArticles path={path} go={go} />}
        <p style={{ textAlign: 'center', fontSize: '13px', color: C.textMuted, marginTop: '2rem' }}>
          First Home Playbook and Borrow Checker · parryfs.com · General information only · <a href="/privacy" onClick={e => { e.preventDefault(); handleSetActiveTab('privacy'); }} style={{ color: C.textMuted, fontSize: '13px', textDecoration: 'underline' }}>Privacy Policy</a> · <a href="/terms" onClick={e => { e.preventDefault(); handleSetActiveTab('terms'); }} style={{ color: C.textMuted, fontSize: '13px', textDecoration: 'underline' }}>Terms of Use</a>
        </p>
      </div>

      {/* Opens by itself after a password reset or expired email link */}
      <PasswordResetModal />

      {/* Auth Modal */}
      {showAuthModal && (
        <AuthModal
          onClose={() => { setShowAuthModal(false); setPendingSave(null); }}
          onSuccess={handleAuthSuccess}
        />
      )}

      {/* Saved Scenarios */}
      {showSavedScenarios && (
        <SavedScenarios
          onClose={() => setShowSavedScenarios(false)}
          onLoad={(scenario) => {
            go('/borrow-checker');
          }}
        />
      )}

      {/* Save Name Modal */}
      {showSaveName && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000, padding: '1rem' }} onClick={() => setShowSaveName(false)}>
          <div style={{ background: 'white', borderRadius: '24px', padding: '2rem', maxWidth: '400px', width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: '20px', fontWeight: '500', margin: '0 0 0.5rem', color: C.textPrimary }}>Name your scenario</h3>
            <p style={{ fontSize: '14px', color: C.textSecondary, margin: '0 0 1.5rem' }}>Give this scenario a name so you can find it easily later.</p>
            <div style={{ ...inputWrap, marginBottom: '1.5rem' }}>
              <input
                type="text"
                value={scenarioName}
                onChange={e => setScenarioName(e.target.value)}
                placeholder="e.g. Mount Eden 3-bed"
                style={{ ...inputStyle }}
                autoFocus
                onKeyDown={e => e.key === 'Enter' && handleSaveConfirm()}
              />
            </div>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button onClick={() => setShowSaveName(false)} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
              <button onClick={handleSaveConfirm} style={{ ...primaryBtn, flex: 1 }}>Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Save Success Toast */}
      {saveSuccess && (
        <div style={{ position: 'fixed', bottom: '2rem', left: '50%', transform: 'translateX(-50%)', background: C.accent, color: 'white', padding: '0.875rem 1.5rem', borderRadius: '12px', fontSize: '14px', fontWeight: '500', boxShadow: '0 4px 20px rgba(0,0,0,0.2)', zIndex: 3000, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <i className="ti ti-check" />
          Scenario saved!
        </div>
      )}
    </div>
  );
}

// ─── FIRST HOME PLAYBOOK EXPORTS ───────────────────────────────────────────
// Additive only, added for the /first-home-playbook section (src/first-home-playbook/).
// Nothing above this block is changed. BorrowChecker and the Kāinga Ora
// income-cap check are exported as-is so that section reuses this file's
// logic instead of duplicating it.
export { BorrowChecker, useAuth, AuthModal, supabase, C, card, Disclaimer, primaryBtn, secondaryBtn, inputWrap, inputStyle, fmtNZD, MoneyField, useWindowWidth, SegmentedToggle, StatCard };

// Rendered to static HTML at build time (see vite.config.js) so /privacy and
// /terms return the full text without JavaScript. Removing these breaks the build.
export { PrivacyPage, TermsPage, LEGAL_PAGES };

// Mirrors the income-cap thresholds computed inline in BorrowChecker's
// calculate() (search "Kainga Ora eligibility" above), including NZ Super
// counting toward gross income as of the gross/net toggle update. Kept as a
// separate pure export, rather than editing calculate() itself, per
// instruction not to alter existing Borrow Checker calculation logic. If
// Kāinga Ora revises these thresholds, or calculate()'s formula changes
// again, this needs updating to match.
// Kāinga Ora First Home Loan income caps: $95,000 for one buyer with no
// dependants, $150,000 for one buyer with dependants, $150,000 combined for
// two or more buyers.
export function checkKaingaOraIncomeCap({ applicationType, baseSalary, partnerBaseSalary = 0, nzSuper = 0, partnerNzSuper = 0, dependents = 0 }) {
  const primaryGrossWithSuper = baseSalary + nzSuper;
  if (applicationType !== 'joint') return primaryGrossWithSuper <= (dependents > 0 ? 150000 : 95000);
  return primaryGrossWithSuper + partnerBaseSalary + partnerNzSuper <= 150000;
}
