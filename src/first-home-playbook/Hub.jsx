import React from 'react';
import { C, card, primaryBtn, useWindowWidth } from '../../ParryFSApp.jsx';
import { PlaybookHeader, PlaybookDisclaimer, TILES, PLAYBOOK_ROOT, useJourneyProgress } from './shared.jsx';
import { journeyProgressFor, JOURNEY_STAGES_NEGOTIATION } from './content.js';

// Ticks are shared across both paths, so show whichever path has more done.
function bestJourneyProgress(checklist) {
  if (!checklist) return null;
  let best = null;
  for (const path of ['negotiation', 'auction']) {
    const { ticked, total, pct } = journeyProgressFor(checklist, path);
    if (ticked > 0 && (!best || pct > best.pct)) best = { doneTodos: ticked, totalTodos: total, pct };
  }
  return best;
}

const byId = (ids) => ids.map((id) => TILES.find((t) => t.id === id));

// The journey is the main item; everything else is one of two short lists.
const GROUPS = [
  { title: 'See where you stand', tiles: byId(['calculator', 'are-you-ready', 'kainga-ora-quiz']) },
  { title: 'Guides', tiles: byId(['deposit-sources', 'costs-of-buying', 'kainga-ora', 'glossary']) },
];

// A real link (not a button) so search engines can follow it too.
function TileLink({ path, onNavigate, style, children }) {
  return (
    <a
      href={`${PLAYBOOK_ROOT}${path}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onNavigate(path);
      }}
      style={{ textDecoration: 'none', ...style }}
    >
      {children}
    </a>
  );
}

export default function Hub({ onExit, onNavigate }) {
  const width = useWindowWidth();
  const isMobile = width < 768;
  const progress = bestJourneyProgress(useJourneyProgress());
  const pad = isMobile ? '1.5rem 1.25rem' : '2rem';
  const h2 = { fontFamily: C.headingFont, fontWeight: 700, lineHeight: 1.15, margin: 0 };
  const button = { ...primaryBtn, display: 'inline-block', boxSizing: 'border-box', boxShadow: 'none', borderRadius: '10px', padding: '1rem 1.75rem', fontSize: '17px', fontWeight: 600, textAlign: 'center', width: isMobile ? '100%' : 'auto', whiteSpace: 'nowrap' };

  return (
    <div>
      <PlaybookHeader onExit={onExit} onBackToHub={() => {}} />
      <div style={{ display: 'grid', gap: '1rem' }}>
        {/* The journey */}
        <section style={{ ...card, background: C.navy, color: 'white', padding: isMobile ? pad : '2.25rem 2.25rem 2.5rem', marginBottom: 0 }}>
          <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'stretch' : 'flex-end', justifyContent: 'space-between', gap: '1.5rem 2rem' }}>
            <div style={{ maxWidth: '36rem' }}>
              <h2 style={{ ...h2, fontSize: isMobile ? '28px' : '38px', marginBottom: '0.6rem' }}>Start with your journey</h2>
              <p style={{ fontSize: '17px', lineHeight: 1.55, color: '#DCE6F5', margin: 0 }}>Nine stages from getting ready to keys, with what to do and who to call at each one.</p>
            </div>
            {!isMobile && <TileLink path="/journey" onNavigate={onNavigate} style={button}>{progress ? 'Continue your journey' : 'See the journey'}</TileLink>}
          </div>
          <ol style={{ listStyle: 'none', margin: isMobile ? '1.5rem 0' : '2rem 0 0', padding: 0, display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : width < 1080 ? 'repeat(3, minmax(0, 1fr))' : 'repeat(9, minmax(0, 1fr))', gap: isMobile ? '0.6rem 1rem' : '18px 6px' }}>
            {JOURNEY_STAGES_NEGOTIATION.map((s, i) => (
              <li key={s.title} style={isMobile ? { display: 'flex', gap: '0.6rem', fontSize: '15px', lineHeight: 1.4 } : { fontSize: '15px', lineHeight: 1.35 }}>
                {isMobile
                  ? <span style={{ fontWeight: 700, color: '#9DC4F3', minWidth: '0.7rem' }}>{i + 1}</span>
                  : <span style={{ display: 'flex', alignItems: 'center', height: '40px', borderRadius: '4px', background: C.sky, paddingLeft: '12px', marginBottom: '10px', fontFamily: C.headingFont, fontWeight: 700, fontSize: '18px' }}>{i + 1}</span>}
                <span>{s.title}</span>
              </li>
            ))}
          </ol>
          {progress && (
            <div style={{ margin: isMobile ? '0 0 1.5rem' : '1.75rem 0 0' }}>
              <p style={{ fontSize: '15px', margin: '0 0 0.5rem' }}>{progress.doneTodos} to-do{progress.doneTodos === 1 ? '' : 's'} done so far</p>
              <div style={{ height: '8px', borderRadius: '4px', background: '#2A3B5E', overflow: 'hidden' }}>
                <div style={{ width: `${progress.pct}%`, height: '100%', background: '#9DC4F3' }} />
              </div>
            </div>
          )}
          {isMobile && <TileLink path="/journey" onNavigate={onNavigate} style={button}>{progress ? 'Continue your journey' : 'See the journey'}</TileLink>}
        </section>

        {/* Tools and guides */}
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: '1rem', alignItems: 'stretch' }}>
          {GROUPS.map((group) => (
            <section key={group.title} style={{ ...card, padding: isMobile ? '1.5rem 1.25rem 0.5rem' : '2rem 2rem 1rem', marginBottom: 0 }}>
              <h2 style={{ ...h2, fontSize: isMobile ? '24px' : '28px', color: C.navy, marginBottom: '0.5rem' }}>{group.title}</h2>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {group.tiles.map((t, i) => (
                  <li key={t.id} style={{ borderTop: i ? `1px solid ${C.borderLight}` : 'none' }}>
                    <TileLink path={t.path} onNavigate={onNavigate} style={{ display: 'flex', gap: '1rem', alignItems: 'center', padding: '1rem 0' }}>
                      <i className={`ti ${t.icon}`} aria-hidden="true" style={{ fontSize: '26px', color: C.sky, flexShrink: 0 }} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: '18px', fontWeight: 600, color: '#0F5DB0', lineHeight: 1.35 }}>{t.title}</span>
                        <span style={{ display: 'block', fontSize: '16px', color: C.textSecondary, lineHeight: 1.45, marginTop: '0.1rem' }}>{t.blurb}</span>
                      </span>
                      <i className="ti ti-chevron-right" aria-hidden="true" style={{ fontSize: '20px', color: '#8494AC', flexShrink: 0 }} />
                    </TileLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {/* Get your plan */}
        <section style={{ ...card, background: C.sky, color: 'white', padding: pad, marginBottom: 0, display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'stretch' : 'center', justifyContent: 'space-between', gap: '1.25rem 2rem' }}>
          <div>
            <h2 style={{ ...h2, fontSize: isMobile ? '24px' : '28px', marginBottom: '0.4rem' }}>Rather talk it through?</h2>
            <p style={{ fontSize: '17px', lineHeight: 1.55, margin: 0 }}>Book a time or leave your details. No pressure, no credit check.</p>
          </div>
          <TileLink path="/book-a-call" onNavigate={onNavigate} style={{ ...button, background: 'white', color: C.navy }}>Get your plan</TileLink>
        </section>
      </div>

      <PlaybookDisclaimer />
    </div>
  );
}
