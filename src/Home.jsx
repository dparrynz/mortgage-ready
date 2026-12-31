import React, { useState } from 'react';
import { C, useWindowWidth } from '../ParryFSApp.jsx';
import { REVIEWS } from './Reviews.jsx';
import { ARTICLES } from './articles/index.js';

// Homepage: answers the three questions first home buyers ask most (how much
// deposit, how long, how much can I borrow), then points to everything else.
// Blue and white throughout. Red is kept for the two main actions only:
// "Check what I could borrow" and "Book a time".
// Approved design: "First Home Playbook homepage" on the design canvas.

const HEADING = "'Space Grotesk', Inter, system-ui, sans-serif";
const BODY = '#33415C';
const LINK = '#0F5DB0';
const LINE = '#C9D8F0';

const PLAYBOOK = '/first-home-playbook';
const PLAN_PATH = `${PLAYBOOK}/book-a-call`;

// 10% matches the Borrow Checker's minimum for people who aren't eligible for
// a Kāinga Ora First Home Loan.
const DEPOSITS = [
  { pct: 5, note: 'With a First Home Loan, if you meet the criteria' },
  { pct: 10 },
  { pct: 20 },
];

// Timeframes come from the journey page (first-home-playbook/content.js).
// grow: share of the desktop bar. tall: height on a phone.
const STAGES = [
  { name: 'Pre-approval', time: '1 to 3 weeks', grow: 1.3, tall: 60 },
  { name: 'House hunting', time: 'Weeks to months', grow: 3, tall: 128, varies: true },
  { name: 'Checks and offer', time: '1 to 2 weeks', grow: 1.4, tall: 60 },
  { name: 'Meeting conditions', time: 'Usually 10 working days', grow: 1.6, tall: 60 },
  { name: 'Settlement and keys', time: 'Usually 2 to 8 weeks later', grow: 2.2, tall: 92 },
];

// A real Borrow Checker result: single, no children or debts, $95,000 salary,
// 3.5% KiwiSaver, $100,000 deposit, living expenses left blank. If the
// calculator changes, run it again and update these.
const EXAMPLE = { salary: '$95,000', deposit: '$100,000', loan: '$536,460', price: '$636,460' };

const GUIDES = [
  { title: 'Are you ready?', blurb: 'A quick self check on where you stand', path: `${PLAYBOOK}/are-you-ready` },
  { title: 'Deposit sources', blurb: 'KiwiSaver, savings, family help or a mix', path: `${PLAYBOOK}/deposit-sources` },
  { title: 'Hidden costs', blurb: 'What buying really costs, beyond the deposit', path: `${PLAYBOOK}/costs-of-buying` },
  { title: 'Kāinga Ora explained', blurb: 'The First Home Loan, in plain English', path: `${PLAYBOOK}/kainga-ora` },
  { title: 'Kāinga Ora quiz', blurb: 'See if you might qualify', path: `${PLAYBOOK}/kainga-ora-quiz` },
  { title: 'Jargon glossary', blurb: 'First home buyer terms, made simple', path: `${PLAYBOOK}/glossary` },
];

const REVIEW = REVIEWS.find((r) => r.name === 'Gin R.') || REVIEWS[0];

const money = (n) => `$${Math.round(n).toLocaleString('en-NZ')}`;

// Real links (so they work with a middle click or when shared), handled in
// the app on a normal click.
function Link({ to, go, style, children }) {
  return (
    <a
      href={to}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(to);
      }}
      style={style}
    >
      {children}
    </a>
  );
}

// A house of 20 bricks, so each brick is 5% of the price.
function BrickHouse({ pct, size }) {
  return (
    <svg viewBox="0 0 240 226" role="img" aria-label={`House with ${pct}% of its bricks coloured as the deposit`} style={{ display: 'block', width: size, maxWidth: '100%', height: 'auto', flexShrink: 0 }}>
      <path d="M120 4 L236 70 H4 Z" fill={C.navy} />
      {Array.from({ length: 20 }, (_, i) => {
        const row = Math.floor(i / 4);
        const col = i % 4;
        const filled = row === 4 && col < pct / 5;
        return <rect key={i} x={14 + col * 54} y={76 + row * 30} width="50" height="26" rx="2" fill={filled ? C.sky : '#CBDDF4'} style={{ transition: 'fill 0.15s' }} />;
      })}
    </svg>
  );
}

function DepositPicker({ go, isMobile, stacked, wide, h2 }) {
  // The house is sized to match the height of the buttons plus the number.
  const big = wide ? 80 : 70;
  const [price, setPrice] = useState(750000);
  const [pct, setPct] = useState(20);
  const current = DEPOSITS.find((d) => d.pct === pct);
  // Only 5% has a note. Beside the house it hangs below the number without
  // adding to the height, so the house stays lined up.
  const note = { margin: 0, paddingTop: '18px', fontSize: isMobile ? '17px' : '18px', lineHeight: 1.4 };
  const picker = (
    <div role="group" aria-label="Deposit size" style={{ display: 'flex', gap: '8px', marginBottom: isMobile ? '28px' : '42px' }}>
      {DEPOSITS.map((d) => {
        const on = d.pct === pct;
        return (
          <button key={d.pct} type="button" onClick={() => setPct(d.pct)} aria-pressed={on} style={{ flex: isMobile ? 1 : 'none', minWidth: '84px', height: '54px', borderRadius: '8px', border: `2px solid ${C.sky}`, background: on ? C.sky : '#FFFFFF', color: on ? '#FFFFFF' : LINK, fontSize: '19px', fontWeight: 600, cursor: 'pointer' }}>
            {d.pct}%
          </button>
        );
      })}
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'stretch' : 'center', gap: stacked ? '44px' : '56px' }}>
      <div style={{ flex: '1 1 0', minWidth: 0 }}>
        <h2 style={h2}>How much deposit do I need?</h2>
        <p style={{ margin: '0 0 30px', fontSize: '18px', lineHeight: 1.6, maxWidth: '34em' }}>
          The usual bank deposit is 20%. Some banks will lend with 10%, and with a First Home Loan it can be as little as 5%, if you meet the criteria.
        </p>
        <label htmlFor="home-price" style={{ display: 'block', fontSize: '17px', fontWeight: 600 }}>Price of the home</label>
        <output htmlFor="home-price" style={{ display: 'block', fontFamily: HEADING, fontWeight: 700, fontSize: '34px', lineHeight: 1.3 }}>{money(price)}</output>
        <input
          id="home-price" type="range" min="400000" max="1200000" step="10000" value={price}
          onChange={(e) => setPrice(Number(e.target.value))} aria-valuetext={money(price)}
          style={{ display: 'block', width: '100%', maxWidth: '420px', height: '44px', margin: 0, accentColor: C.sky, cursor: 'pointer' }}
        />
        <p style={{ margin: '14px 0 0', fontSize: '17px' }}>
          <Link to={`${PLAYBOOK}/deposit-sources`} go={go} style={{ color: LINK, fontWeight: 600, textUnderlineOffset: '4px' }}>See deposit sources</Link>
        </p>
      </div>

      <div style={{ flex: '1.22 1 0', minWidth: 0 }}>
        {isMobile && picker}
        {/* On a phone the house sits beside the number, so both change in view.
            On bigger screens it lines up with the buttons and the number. */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: isMobile ? '16px' : '28px' }}>
          <div>
            {!isMobile && picker}
            <div aria-live="polite" style={{ position: 'relative' }}>
              <p style={{ margin: 0, fontFamily: HEADING, fontWeight: 700, fontSize: isMobile ? 'clamp(42px, 12.6vw, 60px)' : `${big}px`, lineHeight: 1, letterSpacing: '-0.02em', color: C.sky, whiteSpace: 'nowrap' }}>{money(price * pct / 100)}</p>
              {!isMobile && <p style={{ ...note, position: 'absolute', top: '100%', left: 0, width: '212px' }}>{current.note}</p>}
            </div>
          </div>
          <BrickHouse pct={pct} size={isMobile ? 'clamp(84px, 26vw, 150px)' : `${Math.round((big + 90) / 0.85)}px`} />
        </div>
        {isMobile && current.note && <p style={{ ...note, maxWidth: '220px' }}>{current.note}</p>}
      </div>
    </div>
  );
}

function Timeline({ isMobile }) {
  const block = (s) => ({ boxSizing: 'border-box', borderRadius: '4px', border: `2px ${s.varies ? 'dashed' : 'solid'} ${C.sky}`, background: s.varies ? 'transparent' : C.sky });
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '6px' }}>
      {STAGES.map((s) => (
        <li key={s.name} style={isMobile ? { display: 'flex', gap: '18px', alignItems: 'center', minHeight: `${s.tall}px` } : { flex: `${s.grow} 1 0`, minWidth: 0 }}>
          <div aria-hidden="true" style={{ ...block(s), ...(isMobile ? { width: '36px', alignSelf: 'stretch', flexShrink: 0 } : { height: '56px' }) }} />
          <div>
            <p style={{ margin: isMobile ? 0 : '16px 8px 0 0', fontSize: '18px', fontWeight: 600, lineHeight: 1.3 }}>{s.name}</p>
            <p style={{ margin: isMobile ? '2px 0 0' : '4px 12px 0 0', fontSize: '16px', lineHeight: 1.45, color: BODY }}>{s.time}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function Home({ go }) {
  const width = useWindowWidth();
  const isMobile = width < 768;
  const stacked = width < 1080; // tablets: question above its picture

  const wrap = { maxWidth: '1152px', margin: '0 auto' };
  const pad = isMobile ? '56px 20px' : '100px 24px';
  const h2 = { margin: '0 0 18px', fontFamily: HEADING, fontWeight: 700, fontSize: isMobile ? '34px' : stacked ? '42px' : '54px', lineHeight: 1.06, letterSpacing: '-0.015em', textWrap: 'balance' };
  const h2Small = { ...h2, margin: '0 0 12px', fontSize: isMobile ? '28px' : '38px', lineHeight: 1.12 };
  const button = { display: 'inline-block', boxSizing: 'border-box', padding: '17px 30px', borderRadius: '10px', fontSize: '18px', fontWeight: 600, lineHeight: 1.3, textDecoration: 'none', textAlign: 'center' };
  const redButton = { ...button, background: C.red, color: '#FFFFFF' };
  const list = { listStyle: 'none', margin: 0, padding: 0 };

  return (
    <div style={{ background: '#FFFFFF', color: C.navy }}>
      {/* Hero */}
      <section style={{ background: C.sky, color: '#FFFFFF', padding: isMobile ? '40px 20px 52px' : '76px 24px 92px' }}>
        <div style={{ maxWidth: '980px', margin: '0 auto', textAlign: isMobile ? 'left' : 'center' }}>
          <h1 style={{ margin: 0, fontFamily: HEADING, fontWeight: 700, fontSize: isMobile ? '44px' : stacked ? '72px' : '88px', lineHeight: 1.02, letterSpacing: '-0.02em', textWrap: isMobile ? 'balance' : 'wrap' }}>
            Buying your first home, made simple.
          </h1>
          <p style={{ margin: '24px 0 30px', fontSize: isMobile ? '18px' : '21px', lineHeight: 1.55 }}>
            How much deposit, how long, and how much can I borrow? Start with the answers here.
          </p>
          <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '12px', justifyContent: 'center' }}>
            <Link to="/borrow-checker" go={go} style={redButton}>Check what I could borrow</Link>
            <Link to={PLAYBOOK} go={go} style={{ ...button, padding: '16px 29px', border: '1px solid #FFFFFF', color: '#FFFFFF' }}>Start the Playbook</Link>
          </div>
        </div>
      </section>

      {/* 1. Deposit */}
      <section style={{ padding: pad }}>
        <div style={wrap}><DepositPicker go={go} isMobile={isMobile} stacked={stacked} wide={width >= 1200} h2={h2} /></div>
      </section>

      {/* 2. How long */}
      <section style={{ background: '#E6F0FC', padding: pad }}>
        <div style={wrap}>
          <h2 style={h2}>How long will it take?</h2>
          <p style={{ margin: '0 0 40px', fontSize: '18px', lineHeight: 1.6, maxWidth: '36em' }}>
            Usually a few months. Finding the right home is the part that varies most, and the rest follows a fairly set path.
          </p>
          <Timeline isMobile={isMobile} />
          <p style={{ margin: '34px 0 0', fontSize: '17px' }}>
            <Link to={`${PLAYBOOK}/journey`} go={go} style={{ color: '#0B4F98', fontWeight: 600, textUnderlineOffset: '4px' }}>See the journey</Link>
          </p>
        </div>
      </section>

      {/* 3. Borrowing */}
      <section style={{ background: C.navy, color: '#FFFFFF', padding: pad }}>
        <div style={{ ...wrap, display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'stretch' : 'center', gap: isMobile ? '44px' : stacked ? '40px' : '72px' }}>
          <div style={{ flex: '1 1 0', minWidth: 0 }}>
            <h2 style={h2}>How much can I borrow?</h2>
            <p style={{ margin: '0 0 30px', fontSize: '18px', lineHeight: 1.6, maxWidth: '32em', color: '#DCE6F5' }}>
              It comes down to your income, your deposit, your living costs and any debts. The Borrow Checker puts them together using typical bank lending criteria.
            </p>
            <Link to="/borrow-checker" go={go} style={{ ...redButton, width: isMobile ? '100%' : 'auto' }}>Check what I could borrow</Link>
            <p style={{ margin: '14px 0 0', fontSize: '16px', lineHeight: 1.6, color: '#DCE6F5' }}>Four short steps. Rough numbers are fine, and you don't need an account.</p>
          </div>
          <div style={{ flex: '1 1 0', minWidth: 0, boxSizing: 'border-box', background: '#FFFFFF', color: C.navy, borderRadius: '10px', padding: isMobile ? '24px' : '36px' }}>
            <p style={{ margin: '0 0 18px', fontSize: '17px', lineHeight: 1.5 }}>
              For example, one person earning <strong>{EXAMPLE.salary}</strong> a year with a <strong>{EXAMPLE.deposit}</strong> deposit and no debts or children:
            </p>
            <p style={{ margin: 0, fontSize: '16px', color: BODY }}>Could borrow up to</p>
            <p style={{ margin: '0 0 14px', fontFamily: HEADING, fontWeight: 700, fontSize: isMobile ? '42px' : '60px', lineHeight: 1.1, color: C.sky }}>{EXAMPLE.loan}*</p>
            <p style={{ margin: 0, paddingTop: '14px', borderTop: `1px solid ${LINE}`, fontSize: '17px' }}>Home price up to <strong>{EXAMPLE.price}*</strong></p>
            <p style={{ margin: '14px 0 0', fontSize: '14px', lineHeight: 1.5, color: '#4A5872' }}>
              *Estimate only, using minimum living costs and tested at 7% over 30 years. Results vary with your situation and each bank's criteria. This is not an offer of finance.
            </p>
          </div>
        </div>
      </section>

      {/* Guides and articles */}
      <section style={{ padding: isMobile ? '56px 20px 40px' : '100px 24px 64px' }}>
        <div style={{ ...wrap, display: 'flex', flexDirection: stacked ? 'column' : 'row', gap: stacked ? '48px' : '72px' }}>
          <div style={{ flex: '1.4 1 0', minWidth: 0 }}>
            <h2 style={h2Small}>More in the Playbook</h2>
            <ul style={list}>
              {GUIDES.map((g) => (
                <li key={g.path} style={{ borderBottom: `1px solid ${LINE}` }}>
                  <Link to={g.path} go={go} style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 0 : '20px', padding: '15px 0', textDecoration: 'none', lineHeight: 1.6 }}>
                    <span style={{ flex: isMobile ? 'none' : '0 0 210px', fontSize: '18px', fontWeight: 600, color: LINK }}>{g.title}</span>
                    <span style={{ fontSize: '17px', color: BODY }}>{g.blurb}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          {ARTICLES.length > 0 && (
            <div style={{ flex: '1 1 0', minWidth: 0 }}>
              <h2 style={h2Small}>Latest articles</h2>
              <ul style={list}>
                {ARTICLES.slice(0, 3).map((a) => (
                  <li key={a.path} style={{ borderBottom: `1px solid ${LINE}` }}>
                    <Link to={a.path} go={go} style={{ display: 'block', padding: '15px 0', fontSize: '18px', fontWeight: 600, lineHeight: 1.4, color: LINK, textDecoration: 'none' }}>{a.title}</Link>
                  </li>
                ))}
              </ul>
              <p style={{ margin: '18px 0 0', fontSize: '17px' }}>
                <Link to="/articles" go={go} style={{ color: LINK, fontWeight: 600, textUnderlineOffset: '4px' }}>All articles</Link>
              </p>
            </div>
          )}
        </div>
      </section>

      {/* One review */}
      <section style={{ padding: isMobile ? '24px 20px 56px' : '56px 24px 100px' }}>
        <figure style={{ ...wrap }}>
          <blockquote style={{ margin: 0, maxWidth: '24em', fontFamily: HEADING, fontWeight: 500, fontSize: isMobile ? '26px' : '42px', lineHeight: 1.25, letterSpacing: '-0.01em' }}>“{REVIEW.text}”</blockquote>
          <figcaption style={{ marginTop: '20px', fontSize: '17px', color: BODY }}>{REVIEW.name}, five star Google review</figcaption>
        </figure>
      </section>

      {/* Get your plan */}
      <section style={{ background: C.sky, color: '#FFFFFF', padding: isMobile ? '48px 20px' : '76px 24px' }}>
        <div style={{ ...wrap, display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? '28px' : '48px', justifyContent: 'space-between', alignItems: isMobile ? 'stretch' : 'center' }}>
          <div>
            <h2 style={{ ...h2, margin: '0 0 10px' }}>Get your plan</h2>
            <p style={{ margin: 0, fontSize: '18px', lineHeight: 1.6, maxWidth: '32em' }}>Free, no pressure, no credit check. Just a conversation about what's possible for you.</p>
          </div>
          <Link to={PLAN_PATH} go={go} style={{ ...redButton, whiteSpace: 'nowrap' }}>Book a time</Link>
        </div>
      </section>
    </div>
  );
}
