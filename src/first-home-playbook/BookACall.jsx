import React, { useState, useEffect, useRef } from 'react';
import { C, card, primaryBtn, inputWrap, inputStyle, useWindowWidth } from '../../ParryFSApp.jsx';
import { PlaybookHeader, PlaybookDisclaimer, BOOKINGS_URL } from './shared.jsx';
import Reviews from '../Reviews.jsx';

// Posts to the /api/notify-enquiry serverless function (api/notify-enquiry.js),
// which emails Dan via Resend. Plain notification only, no automation beyond
// that — Dan follows up manually, per the build brief.
async function submitEnquiry(payload) {
  const res = await fetch('/api/notify-enquiry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

// What's missing or wrong, in the words shown under each box.
function checkForm(form) {
  const errors = {};
  if (!form.name.trim()) errors.name = 'Enter your name';
  if (form.phone.replace(/\D/g, '').length < 7) errors.phone = form.phone.trim() ? 'Check your phone number' : 'Enter your phone number';
  if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) errors.email = form.email.trim() ? 'Check your email address' : 'Enter your email address';
  return errors;
}

const TURNSTILE_SITE_KEY = '0x4AAAAAAEMcplqQ59H92Bmy';

export default function BookACall({ onExit, onBackToHub, onNavigate }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', bestTime: '', comment: '', website: '' });
  const [status, setStatus] = useState('idle'); // idle | sending | sent | error
  const [errors, setErrors] = useState({});
  const [waitingForCheck, setWaitingForCheck] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const isMobile = useWindowWidth() < 860;
  const turnstileRef = useRef(null);
  const widgetId = useRef(null);
  const set = (k) => (e) => {
    const { value } = e.target;
    setForm((f) => ({ ...f, [k]: value }));
    setErrors((prev) => (prev[k] ? { ...prev, [k]: undefined } : prev));
  };

  // Cloudflare Turnstile bot check, same as the sign in form
  useEffect(() => {
    if (status === 'sent') return;
    const render = () => {
      if (!turnstileRef.current || !window.turnstile || widgetId.current !== null) return;
      widgetId.current = window.turnstile.render(turnstileRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };
    let timer;
    if (window.turnstile) render();
    else timer = setInterval(() => { if (window.turnstile) { clearInterval(timer); render(); } }, 100);
    return () => {
      if (timer) clearInterval(timer);
      if (widgetId.current !== null && window.turnstile) {
        try { window.turnstile.remove(widgetId.current); } catch (e) {}
      }
      widgetId.current = null;
    };
  }, [status === 'sent']);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (status === 'sending') return;
    const found = checkForm(form);
    setErrors(found);
    const first = ['name', 'phone', 'email'].find((k) => found[k]);
    if (first) { document.getElementById(`plan-${first}`)?.focus(); return; }
    // The bot check usually finishes before anyone gets this far
    if (!turnstileToken) { setWaitingForCheck(true); return; }
    setWaitingForCheck(false);
    setStatus('sending');
    const ok = await submitEnquiry({
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      bestTime: form.bestTime.trim(),
      comment: form.comment.trim(),
      website: form.website,
      turnstileToken,
    });
    setStatus(ok ? 'sent' : 'error');
    if (!ok && window.turnstile && widgetId.current !== null) {
      // tokens are single use, so get a fresh one for the retry
      setTurnstileToken('');
      try { window.turnstile.reset(widgetId.current); } catch (e) {}
    }
  };

  const box = { ...card, padding: isMobile ? '1.5rem' : '2rem', marginBottom: 0 };
  const h2 = { fontFamily: C.headingFont, fontSize: isMobile ? '24px' : '28px', fontWeight: 700, lineHeight: 1.15, margin: '0 0 0.6rem' };
  const text = { fontSize: '16px', lineHeight: 1.6, margin: '0 0 1.5rem' };
  const field = (key, label, props) => (
    <Field id={`plan-${key}`} label={label} error={errors[key]}>
      <input id={`plan-${key}`} name={key} value={form[key]} onChange={set(key)} aria-invalid={errors[key] ? true : undefined} aria-describedby={errors[key] ? `plan-${key}-error` : undefined} style={{ ...inputStyle, minWidth: 0 }} {...props} />
    </Field>
  );

  const booking = (
    <section style={{ ...box, background: C.navy, color: 'white' }}>
      <h2 style={h2}>Book a time</h2>
      <p style={{ ...text, color: '#DCE6F5' }}>Pick a slot that works for you, no need to wait for a reply.</p>
      <a href={BOOKINGS_URL} target="_blank" rel="noopener noreferrer" style={{ ...primaryBtn, boxShadow: 'none', display: 'block', fontSize: '18px', fontWeight: 600, padding: '1rem 1.5rem', textAlign: 'center', textDecoration: 'none' }}>
        Book a time
      </a>
    </section>
  );

  const enquiry = (
    <section style={box}>
      <style>{'.plan-input:focus-within { outline: 2px solid #1572D3; }'}</style>
      {status === 'sent' ? (
        <div role="status">
          <h2 style={{ ...h2, color: C.navy }}>Thanks, we've got your details.</h2>
          <p style={{ ...text, color: C.textSecondary, margin: 0 }}>We'll be in touch soon. If you'd rather lock in a time now, use the "Book a time" button.</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate data-clarity-mask="true">
          <h2 style={{ ...h2, color: C.navy }}>Or we'll call you</h2>
          <p style={{ ...text, color: C.textSecondary }}>Leave your details and we'll be in touch.</p>
          {field('name', 'Name', { autoComplete: 'name', maxLength: 100 })}
          {field('phone', 'Phone', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 40 })}
          {field('email', 'Email', { type: 'email', inputMode: 'email', autoComplete: 'email', maxLength: 200 })}
          {field('bestTime', 'Best time to contact you (optional)', { placeholder: 'e.g. weekday evenings', maxLength: 200 })}
          <Field id="plan-comment" label="Anything else you'd like to add? (optional)">
            <textarea id="plan-comment" name="comment" value={form.comment} onChange={set('comment')} rows={3} maxLength={2000} style={{ ...inputStyle, width: '100%', fontSize: '16px', resize: 'vertical', padding: 0 }} />
          </Field>
          {/* Honeypot: hidden from people, bots tend to fill it in */}
          <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: '1px', height: '1px', overflow: 'hidden' }}>
            <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></label>
          </div>
          <div ref={turnstileRef} style={{ marginBottom: '1rem' }} />
          <div role="alert">
            {waitingForCheck && (
              <p style={{ fontSize: '15px', color: C.textPrimary, margin: '0 0 1rem' }}>{turnstileToken ? 'Security check done. Press "Send my details" again.' : 'The security check is still running. Give it a moment, then try again.'}</p>
            )}
            {status === 'error' && (
              <p style={{ fontSize: '15px', color: C.red, margin: '0 0 1rem' }}>Your details didn't send. Try again, or use the "Book a time" button.</p>
            )}
          </div>
          <button type="submit" disabled={status === 'sending'} style={{ ...primaryBtn, background: C.navy, boxShadow: 'none', width: '100%', fontSize: '17px', fontWeight: 600, padding: '1rem 1.5rem' }}>
            {status === 'sending' ? 'Sending...' : 'Send my details'}
          </button>
        </form>
      )}
    </section>
  );

  const expect = <section style={box}><WhatToExpect h2={{ ...h2, color: C.navy, fontSize: '22px', margin: '0 0 1.25rem' }} /></section>;

  return (
    <div>
      <PlaybookHeader title="Get Your Plan" onExit={onExit} onBackToHub={onBackToHub} />
      {isMobile ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '1rem' }}>{booking}{enquiry}{expect}</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 5fr) minmax(0, 6fr)', gap: '1rem', alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: '1rem' }}>{booking}{expect}</div>
          {enquiry}
        </div>
      )}
      <section style={{ ...box, marginTop: '1rem' }}>
        <Reviews title="What first home buyers say" compact names={['Gin R.', 'Daniel W.']} />
      </section>
      <PlaybookDisclaimer />
    </div>
  );
}

function Field({ id, label, error, children }) {
  return (
    <div style={{ marginBottom: '1.25rem' }}>
      <label htmlFor={id} style={{ display: 'block', fontSize: '16px', fontWeight: 600, marginBottom: '0.5rem', color: C.textPrimary }}>{label}</label>
      <div className="plan-input" style={{ ...inputWrap, padding: '0.9rem 1.1rem', boxShadow: error ? `inset 0 0 0 2px ${C.red}` : 'none' }}>{children}</div>
      {error && <p id={`${id}-error`} style={{ fontSize: '15px', color: C.red, margin: '0.4rem 0 0' }}>{error}</p>}
    </div>
  );
}

// Sets expectations before someone commits to a call. Removing the unknowns
// is one of the easiest ways to lift enquiries.
function WhatToExpect({ h2 }) {
  const items = [
    ['ti-mood-smile', 'No pressure, no obligation', "It's a conversation, not a sales pitch. You decide if and when to take the next step."],
    ['ti-shield-check', 'No credit check', "A first chat doesn't involve a credit check, so it won't affect your credit score."],
    ['ti-file-off', "No paperwork needed yet", "Come as you are. Rough numbers are fine, we'll tell you what's needed later."],
  ];
  return (
    <>
      <h2 style={h2}>What to expect from a first chat</h2>
      <div style={{ display: 'grid', gap: '1.1rem' }}>
        {items.map(([icon, title, body]) => (
          <div key={title} style={{ display: 'flex', gap: '0.85rem', alignItems: 'flex-start' }}>
            <i className={`ti ${icon}`} aria-hidden="true" style={{ fontSize: '24px', color: C.sky, flexShrink: 0 }} />
            <div>
              <p style={{ fontSize: '16px', fontWeight: 600, color: C.textPrimary, margin: '0 0 0.15rem' }}>{title}</p>
              <p style={{ fontSize: '15px', color: C.textSecondary, lineHeight: 1.55, margin: 0 }}>{body}</p>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
