import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useScrollToTopOnChange } from '../useScrollToTopOnChange.js';
import { C, primaryBtn, secondaryBtn, useAuth, AuthModal, supabase, useWindowWidth, SegmentedToggle } from '../../ParryFSApp.jsx';
import { PlaybookHeader, PlaybookCard, PlaybookDisclaimer, linkifyGlossaryTerms, PLAYBOOK_ROOT, JOURNEY_PROGRESS_LS_KEY } from './shared.jsx';
import {
  JOURNEY_RELATED_ROUTES,
  journeyStagesForPath, normaliseJourneyProgress,
  JOURNEY_FULL_TEXT,
  JOURNEY_FULL_TEXT_AUCTION,
  JOURNEY_WHO_DOES_WHAT,
  JOURNEY_GLOSSARY_LINKS,
  FLOOD_VIEWER_URL,
  JOURNEY_TODO_LINKS,
  JOURNEY_STARTING_POINTS,
} from './content.js';
import { useKeyDates, KeyDatesPanel, KeyDatesPrompt, PreapprovalPrompt } from './KeyDates.jsx';
import { hasOfferDates } from './keyDatesLogic.js';

const LS_KEY = JOURNEY_PROGRESS_LS_KEY;

// The stage someone was last on, so they come back to the same place. Also
// cleared by deleteMyAccount in ParryFSApp.jsx.
const STAGE_LS_KEY = 'fhp_journey_stage_v1';
function savedStage() {
  try {
    const n = parseInt(localStorage.getItem(STAGE_LS_KEY), 10);
    return Number.isInteger(n) && n >= 0 ? n : null;
  } catch { return null; }
}

// Same names as the menu page and homepage
const RELATED_NAMES = {
  'Are You Ready?': 'Are you ready?',
  'Deposit Sources': 'Deposit sources',
  'Kāinga Ora Qualifying Quiz': 'Kāinga Ora quiz',
};

const PATH_OPTIONS = [
  { value: 'negotiation', label: 'Negotiation or deadline' },
  { value: 'auction', label: 'Auction' },
];

// Short chip labels (as used in JOURNEY_STAGES_*) don't always match the
// "Who" column wording in JOURNEY_WHO_DOES_WHAT (section 3.3) exactly.
const WHO_CHIP_ALIASES = {
  Bank: 'Bank (lender)',
  Agent: 'Real estate agent',
  Solicitor: 'Solicitor or conveyancer',
  Valuer: 'Registered valuer',
};

function findWhoInfo(chipLabel) {
  const lookupName = WHO_CHIP_ALIASES[chipLabel] || chipLabel;
  return JOURNEY_WHO_DOES_WHAT.find((row) => row.who === lookupName);
}


// One line under the stage name: the first sentence of its short description,
// or the first two if the first is only a few words.
const STAGE_SUMMARIES = {
  'Conditional period': 'The busiest stage. Each condition in your offer has a due date.',
};
function stageSummary(stage) {
  if (STAGE_SUMMARIES[stage.title]) return STAGE_SUMMARIES[stage.title];
  const [first, second] = stage.desc.split(/(?<=[.?])\s+/);
  return first.length < 30 && second ? `${first} ${second}` : first;
}

// Keeps the page short: the to-dos show first and the rest opens on a tap.
// Native <details>, so the text stays in the page for search engines.
function More({ title, open, children }) {
  return (
    <details className="journey-more" open={open} style={{ borderTop: `1px solid ${C.borderLight}` }}>
      <summary style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', minHeight: '56px', cursor: 'pointer', fontSize: '17px', fontWeight: 600, color: C.navy, listStyle: 'none' }}>
        {title}
        <i className="ti ti-chevron-down" aria-hidden="true" style={{ fontSize: '22px', color: C.sky, flexShrink: 0 }} />
      </summary>
      <div style={{ padding: '0.25rem 0 1.25rem' }}>{children}</div>
    </details>
  );
}

// A small picture for each person in "Who's involved"
const WHO_ICONS = {
  'Mortgage adviser': <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" /><path d="M15.5 4.5h4v3h-2l-1.5 1.3V7.5" /></>,
  'Solicitor or conveyancer': <><path d="M12 4v16" /><path d="M8 20h8" /><path d="M5 7h14" /><path d="M7 7l-3 6a3 3 0 0 0 6 0z" /><path d="M17 7l-3 6a3 3 0 0 0 6 0z" /></>,
  'Real estate agent': <><path d="M5 21V4" /><path d="M5 5h13v7H5" /><path d="M9.5 10.5 11.5 8l2 2.5" /><path d="M10 10.5v-.5h3v.5" /></>,
  'Bank (lender)': <><path d="M3 10 12 4l9 6" /><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8" /><path d="M3 20h18" /></>,
  'Building inspector': <><rect x="5" y="4" width="11" height="16" rx="2" /><path d="M8 9h5M8 12.5h3" /><circle cx="16" cy="15" r="3" /><path d="m18.2 17.2 2.3 2.3" /></>,
  'Registered valuer': <><path d="M3.5 12.5 12 4h7.5v7.5L11 20z" /><circle cx="15.5" cy="8" r="1.4" /></>,
  'Insurer': <><path d="M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6z" /><path d="M9 12l2 2 4-4" /></>,
  'Council': <><rect x="4" y="8" width="16" height="12" rx="1" /><path d="M8 8V5h8v3" /><path d="M8 12h2M14 12h2M8 16h2M14 16h2" /></>,
};

function WhoIcon({ name }) {
  const paths = WHO_ICONS[name];
  if (!paths) return null;
  return (
    <span style={{ width: '46px', height: '46px', borderRadius: '14px', background: '#EAF1FE', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.sky} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>
    </span>
  );
}

// One simple line icon per stage, picked from the stage title
const STAGE_ICON_PATHS = [
  ['getting ready', <><path d="M4 6.5 5.5 8 8 5M4 12.5 5.5 14 8 11M4 18.5 5.5 20 8 17" /><path d="M11.5 6.5H20M11.5 12.5H20M11.5 18.5H20" /></>],
  ['pre-approval', <><circle cx="12" cy="12" r="9" /><path d="M8.5 12.2l2.4 2.4 4.6-4.8" /></>],
  ['hunting', <><path d="M3 11 12 4l9 7" /><path d="M5 10v10h8" /><circle cx="17" cy="17" r="3" /><path d="m19.2 19.2 2 2" /></>],
  ['homework', <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 3h6v3H9zM9 11h6M9 15h4" /></>],
  ['offer', <><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z" /><path d="M13.5 8.5l2 2" /></>],
  ['unconditional', <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>],
  ['conditional', <><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M10 2h4" /></>],
  ['auction day', <><path d="m14 5 5 5M9.5 9.5l5 5M12 7l5 5-2.5 2.5-5-5z" /><path d="M10.5 13.5 4 20" /></>],
  ['finalise', <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 14l2 2 4-4" /></>],
  ['settlement', <><path d="M3 10l9-6 9 6" /><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" /></>],
  ['keys', <><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l2.5 2.5M14.5 8.5l2 2" /></>],
];

function StageIcon({ title, size = 20, colour }) {
  const t = title.toLowerCase();
  const found = STAGE_ICON_PATHS.find(([k]) => t.includes(k));
  if (!found) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={colour || C.sky} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      {found[1]}
    </svg>
  );
}

export default function Journey({ onExit, onBackToHub, onNavigate }) {
  const { user } = useAuth();
  const windowWidth = useWindowWidth();
  const isMobile = windowWidth < 768;

  const [path, setPath] = useState('negotiation');
  const [selectedStage, setSelectedStageOnly] = useState(0);
  const [askWhere, setAskWhere] = useState(false);
  // Remember the stage whenever someone moves
  const setSelectedStage = (next) => {
    const n = typeof next === 'function' ? next(selectedStage) : next;
    setSelectedStageOnly(n);
    setAskWhere(false);
    try { localStorage.setItem(STAGE_LS_KEY, String(n)); } catch {}
  };
  const stageTopRef = useRef(null);
  useScrollToTopOnChange(stageTopRef, selectedStage);
  const [checklist, setChecklist] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const kd = useKeyDates(user);

  const stages = useMemo(() => journeyStagesForPath(path), [path]);
  const usedAnchors = useMemo(() => new Set(), [path, selectedStage]);

  // Load saved progress: localStorage first (instant, works logged out),
  // then Supabase if signed in (overrides, since that's the source of truth
  // for a logged in user across devices).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let merged = {};
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) merged = JSON.parse(raw) || {};
      } catch {}
      if (user) {
        const { data } = await supabase.getJourneyProgress();
        if (data) merged = data;
      }
      if (cancelled) return;
      const progress = normaliseJourneyProgress(merged);
      setChecklist(progress);
      setLoaded(true);
      // Back where they left off, or ask new people where they're up to
      const last = savedStage();
      if (last !== null) setSelectedStageOnly(Math.min(last, journeyStagesForPath('negotiation').length - 1));
      else if (Object.keys(progress.done).length) {
        const next = journeyStagesForPath('negotiation').findIndex((st) => !st.todos.every((t) => progress.done[t]));
        if (next > 0) setSelectedStageOnly(next);
      } else setAskWhere(true);
    })();
    return () => { cancelled = true; };
  }, [user]);

  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(LS_KEY, JSON.stringify(checklist)); } catch {}
    if (user) supabase.saveJourneyProgress(checklist);
  }, [checklist, loaded, user]);

  // Ticks are keyed by the to-do wording so they carry across both paths
  const toggleTodo = (stageIdx, todoIdx) => {
    const key = stages[stageIdx].todos[todoIdx];
    setChecklist((prev) => {
      const done = { ...(prev.done || {}) };
      if (done[key]) delete done[key]; else done[key] = true;
      return { done };
    });
  };

  const isTodoDone = (stageIdx, todoIdx) => !!checklist.done?.[stages[stageIdx].todos[todoIdx]];
  const doneIn = (stageIdx) => stages[stageIdx].todos.filter((_, ti) => isTodoDone(stageIdx, ti)).length;
  const isStageComplete = (stageIdx) => stages[stageIdx].todos.every((_, ti) => isTodoDone(stageIdx, ti));

  const stagesDone = stages.filter((_, i) => isStageComplete(i)).length;

  const stage = stages[selectedStage];
  const fullText = (path === 'auction' && JOURNEY_FULL_TEXT_AUCTION[selectedStage]) || JOURNEY_FULL_TEXT[selectedStage];

  // Key dates come into play once there's an offer (or on auction day)
  const offerStage = stages.findIndex((s) => /offer|auction day/i.test(s.title));
  const showKeyDatesPrompt = kd.loaded && !hasOfferDates(kd.dates) && !kd.editing && offerStage !== -1 && selectedStage >= offerStage;
  // Before the offer: a quick way to track when a pre-approval runs out
  const showPreapprovalPrompt = kd.loaded && !kd.dates.preapproval && !hasOfferDates(kd.dates) && !kd.editing && offerStage !== -1 && selectedStage > 0 && selectedStage < offerStage;
  const keyDatesPanel = (
    <KeyDatesPanel kd={kd} user={user} path={path} isMobile={isMobile} onSignIn={() => setShowAuthModal(true)} onNavigate={onNavigate} />
  );
  // Adding dates for the first time happens in place, inside the stage. Once
  // saved, they sit at the top of the page whatever stage is open.
  const keyDatesAtTop = kd.has;

  const goRelated = (label) => {
    const route = JOURNEY_RELATED_ROUTES[label];
    if (route) onNavigate(route);
  };

  const pathToggle = (
    <SegmentedToggle options={PATH_OPTIONS} value={path} onChange={setPath} />
  );

  const navBtn = { minHeight: '52px', padding: '0.6rem 1.4rem', borderRadius: '10px', fontSize: '17px', fontWeight: 600, cursor: 'pointer' };

  // Everything about the selected stage. Shown on the right on desktop, and
  // opened in place under the stage name on phones.
  const stageDetail = (
    <div ref={isMobile ? undefined : stageTopRef} key={`${path}-${selectedStage}`}>
      {!isMobile && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.25rem 1rem', marginBottom: '0.4rem' }}>
          <h2 style={{ fontFamily: C.headingFont, fontSize: '32px', fontWeight: 700, lineHeight: 1.15, color: C.navy, margin: 0 }}>{stage.title}</h2>
          <span style={{ fontSize: '16px', color: C.textSecondary }}>{stage.time}</span>
        </div>
      )}
      <p style={{ fontSize: '17px', lineHeight: 1.55, color: C.textSecondary, margin: '0 0 1.25rem' }}>{stageSummary(stage)}</p>

      {/* To-dos */}
      <div style={{ background: C.inputBg, borderRadius: '16px', padding: isMobile ? '1rem' : '1.25rem 1.4rem', marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '1rem', marginBottom: '0.35rem' }}>
          <h3 style={{ fontSize: '17px', fontWeight: 600, color: C.navy, margin: 0 }}>Your to-dos</h3>
          <span aria-live="polite" style={{ fontSize: '15px', color: C.textSecondary }}>{doneIn(selectedStage)} of {stage.todos.length} done</span>
        </div>
        {stage.todos.map((todo, ti) => {
          const checkboxId = `journey-todo-${path}-${selectedStage}-${ti}`;
          const done = isTodoDone(selectedStage, ti);
          const link = JOURNEY_TODO_LINKS[todo];
          return (
            <div key={todo} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.8rem', padding: '0.6rem 0' }}>
              <input id={checkboxId} type="checkbox" checked={done} onChange={() => toggleTodo(selectedStage, ti)} style={{ margin: '1px 0 0', width: '22px', height: '22px', flexShrink: 0, cursor: 'pointer', accentColor: C.sky }} />
              <div style={{ minWidth: 0 }}>
                <label htmlFor={checkboxId} style={{ display: 'block', fontSize: '17px', color: done ? C.textSecondary : C.navy, textDecoration: done ? 'line-through' : 'none', lineHeight: 1.5, cursor: 'pointer' }}>{todo}</label>
                {link && !done && (
                  <a
                    href={link.href || `${PLAYBOOK_ROOT}${link.path}`}
                    onClick={(e) => { if (link.href || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); onNavigate(link.path); }}
                    style={{ display: 'inline-block', padding: '0.15rem 0 0.25rem', fontSize: '16px', fontWeight: 600, color: '#0F5DB0', textUnderlineOffset: '3px' }}
                  >
                    {link.label}
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {isStageComplete(selectedStage) && (
        <p role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '17px', fontWeight: 600, color: C.navy, margin: '0 0 1.25rem' }}>
          <i className="ti ti-circle-check-filled" aria-hidden="true" style={{ fontSize: '26px', color: C.sky }} />
          {selectedStage < stages.length - 1 ? 'Stage done. On to the next one when you’re ready.' : 'All done. Congratulations on your new home!'}
        </p>
      )}

      {showKeyDatesPrompt && <KeyDatesPrompt onStart={kd.startEditing} auction={path === 'auction'} />}
      {!keyDatesAtTop && kd.editing && keyDatesPanel}

      {/* The detail, in bullet points */}
          {fullText && (
            <More title="What happens" open={!isMobile}>
                <div>
                  {fullText.paragraphs.map((p, i) => (
                    <p key={`p-${i}`} style={{ fontSize: '16px', color: C.textSecondary, lineHeight: 1.6, margin: '0 0 0.75rem' }}>
                      {linkifyGlossaryTerms(p, JOURNEY_GLOSSARY_LINKS, usedAnchors, onNavigate)}
                    </p>
                  ))}
                  {fullText.list && (
                    <ul style={{ margin: '0 0 0.75rem', paddingLeft: '1.25rem' }}>
                      {fullText.list.map((item, i) => (
                        <li key={i} style={{ fontSize: '16px', color: C.textSecondary, lineHeight: 1.6, marginBottom: '0.35rem' }}>
                          {linkifyGlossaryTerms(item, JOURNEY_GLOSSARY_LINKS, usedAnchors, onNavigate)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {fullText.paragraphs2 && fullText.paragraphs2.map((p, i) => (
                    <p key={`p2-${i}`} style={{ fontSize: '16px', color: C.textSecondary, lineHeight: 1.6, margin: '0 0 0.75rem' }}>{p}</p>
                  ))}
                  {fullText.list2 && (
                    <ul style={{ margin: '0 0 0.75rem', paddingLeft: '1.25rem' }}>
                      {fullText.list2.map((item, i) => (
                        <li key={i} style={{ fontSize: '16px', color: C.textSecondary, lineHeight: 1.6, marginBottom: '0.35rem' }}>
                          {linkifyGlossaryTerms(item, JOURNEY_GLOSSARY_LINKS, usedAnchors, onNavigate)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {fullText.floodViewerLink && (
                    <p style={{ fontSize: '16px', color: C.textSecondary, lineHeight: 1.6, margin: '0 0 0.75rem' }}>
                      In Auckland, the{' '}
                      <a href={FLOOD_VIEWER_URL} target="_blank" rel="noopener noreferrer" style={{ color: C.accent, textDecoration: 'underline' }}>
                        Auckland Flood Viewer
                      </a>{' '}
                      shows flood plains and overland flow paths for any address.
                    </p>
                  )}
                  {fullText.depositSourcesLink && (
                    <p style={{ fontSize: '16px', color: C.textSecondary, lineHeight: 1.6, margin: '0 0 0.75rem' }}>
                      See the{' '}
                      <a
                        href={`${PLAYBOOK_ROOT}/deposit-sources#bank-vs-seller-deposit`}
                        onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); onNavigate('/deposit-sources#bank-vs-seller-deposit'); }}
                        style={{ color: C.accent, textDecoration: 'underline' }}
                      >
                        Deposit Sources guide
                      </a>{' '}
                      for how the two deposits differ.
                    </p>
                  )}
                  {fullText.trailing && fullText.trailing.map((p, i) => (
                    <p key={`t-${i}`} style={{ fontSize: '16px', color: C.textSecondary, lineHeight: 1.6, margin: 0 }}>
                      {linkifyGlossaryTerms(p, JOURNEY_GLOSSARY_LINKS, usedAnchors, onNavigate)}
                    </p>
                  ))}
                </div>
            </More>
          )}

      {/* Who's involved */}
      <More title="Who's involved">
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
        {stage.who.map((w) => {
          const info = findWhoInfo(w);
          return (
            <div key={w} style={{ border: `1px solid ${C.borderLight}`, borderRadius: '16px', padding: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.6rem' }}>
                {info && <WhoIcon name={info.who} />}
                <div style={{ minWidth: 0 }}>
                  <p style={{ fontSize: '16px', fontWeight: 600, color: C.navy, margin: 0 }}>{info ? info.who : w}</p>
                  {info && <span style={{ fontSize: '14px', color: C.textSecondary }}>Works for {info.worksFor.charAt(0).toLowerCase() + info.worksFor.slice(1)}</span>}
                </div>
              </div>
              {info && <p style={{ fontSize: '15px', color: C.textSecondary, lineHeight: 1.55, margin: '0 0 0.5rem' }}>{info.does}</p>}
              {info && <p style={{ fontSize: '15px', lineHeight: 1.5, color: C.navy, margin: 0 }}><strong>Rough cost:</strong> {info.cost}</p>}
            </div>
          );
        })}
      </div>
        <p style={{ fontSize: '14px', color: C.textSecondary, margin: 0 }}>Costs are a rough guide only.</p>
      </More>

      {/* Related */}
      {stage.related && stage.related.length > 0 && (
        <More title="Helpful tools and guides">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            {stage.related.map((name) => (
              <button key={name} type="button" onClick={() => goRelated(name)} style={{ minHeight: '46px', fontSize: '16px', fontWeight: 600, color: '#0F5DB0', background: C.inputBg, border: 'none', borderRadius: '10px', padding: '0.5rem 1rem', cursor: 'pointer' }}>
                {RELATED_NAMES[name] || name}
              </button>
            ))}
          </div>
        </More>
      )}

      {showPreapprovalPrompt && <More title="Pre-approved? Get a reminder before it runs out"><PreapprovalPrompt kd={kd} /></More>}

      <div style={{ borderTop: `1px solid ${C.borderLight}`, display: 'flex', justifyContent: 'space-between', gap: '0.75rem', paddingTop: '1.25rem' }}>
        {selectedStage > 0
          ? <button type="button" onClick={() => setSelectedStage((s) => s - 1)} style={{ ...navBtn, background: 'white', color: C.navy, border: `1px solid ${C.navy}` }}>Back</button>
          : <span />}
        {selectedStage < stages.length - 1 && (
          <button type="button" onClick={() => setSelectedStage((s) => s + 1)} style={{ ...navBtn, background: C.red, color: 'white', border: 'none' }}>{isMobile ? 'Next stage' : `Next: ${stages[selectedStage + 1].title}`}</button>
        )}
      </div>
    </div>
  );

  // The list of stages down the left, joined by a line
  const stageList = (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {stages.map((s, i) => {
        const selected = i === selectedStage;
        const complete = isStageComplete(i);
        const last = i === stages.length - 1;
        return (
          <li key={i} ref={isMobile && selected ? stageTopRef : undefined} style={{ position: 'relative' }}>
            {!last && !(isMobile && selected) && <span aria-hidden="true" style={{ position: 'absolute', left: '27px', top: '50px', bottom: '-6px', width: '2px', background: complete ? C.sky : '#D5E0F2' }} />}
            <button
              type="button"
              onClick={() => setSelectedStage(i)}
              aria-current={selected ? 'step' : undefined}
              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.5rem 0.6rem', margin: '0 0 6px', borderRadius: '14px', border: 'none', background: selected ? '#EAF1FE' : 'transparent', cursor: 'pointer', textAlign: 'left', position: 'relative' }}
            >
              <span style={{ width: '40px', height: '40px', borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: complete ? C.sky : selected ? C.navy : 'white', border: complete || selected ? 'none' : `2px solid #D5E0F2` }}>
                {complete
                  ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
                  : <StageIcon title={s.title} size={19} colour={selected ? 'white' : C.sky} />}
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                <span style={{ fontSize: '17px', fontWeight: 600, color: C.navy, lineHeight: 1.3 }}>{i + 1}. {s.title}</span>
                <span style={{ fontSize: '14px', color: C.textSecondary }}>{complete ? 'Done' : doneIn(i) > 0 ? `${doneIn(i)} of ${s.todos.length} done` : s.time}</span>
              </span>
              {isMobile && !selected && <i className="ti ti-chevron-down" aria-hidden="true" style={{ fontSize: '22px', color: C.sky }} />}
            </button>
            {isMobile && selected && (
              <div style={{ margin: '0.25rem 0 1.5rem', padding: '0.25rem 0 0', background: 'white', position: 'relative', zIndex: 1 }}>{stageDetail}</div>
            )}
          </li>
        );
      })}
    </ol>
  );

  // Progress in stages, not to-dos, and only once there's something to show:
  // "0 of 40" on a first visit looks like homework.
  const progressBar = stagesDone > 0 && (
    <div style={{ marginBottom: '1.5rem' }}>
      <p style={{ margin: '0 0 0.5rem', fontSize: '16px', color: C.navy }}><strong>{stagesDone} of {stages.length}</strong> stages done</p>
      <div role="progressbar" aria-valuenow={stagesDone} aria-valuemin={0} aria-valuemax={stages.length} aria-label="Stages done" style={{ height: '10px', borderRadius: '5px', background: '#DCE6F5', overflow: 'hidden' }}>
        <div style={{ width: `${(stagesDone / stages.length) * 100}%`, height: '100%', background: C.sky, transition: 'width 0.3s' }} />
      </div>
    </div>
  );

  // Asked once, so people start at the right stage instead of at the top
  const whereCard = (
    <section aria-labelledby="where-title" style={{ background: C.navy, color: 'white', borderRadius: '16px', padding: isMobile ? '1.25rem' : '1.75rem', marginBottom: '1.5rem' }}>
      <h2 id="where-title" style={{ fontFamily: C.headingFont, fontSize: isMobile ? '24px' : '28px', fontWeight: 700, lineHeight: 1.15, margin: '0 0 0.4rem' }}>Where are you up to?</h2>
      <p style={{ fontSize: '16px', lineHeight: 1.5, color: '#DCE6F5', margin: '0 0 1.1rem' }}>Pick one and we'll open the right stage.</p>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))', gap: '0.6rem' }}>
        {JOURNEY_STARTING_POINTS.map((p) => (
          <button key={p.label} type="button" onClick={() => setSelectedStage(p.stage)} style={{ minHeight: '52px', padding: '0.6rem 1rem', borderRadius: '10px', border: 'none', background: 'white', color: C.navy, fontSize: '16px', fontWeight: 600, lineHeight: 1.3, textAlign: 'left', cursor: 'pointer' }}>{p.label}</button>
        ))}
      </div>
    </section>
  );

  const savePrompt = !user && (
    <div style={{ marginTop: '1.25rem', background: C.navy, color: 'white', borderRadius: '16px', padding: '1.25rem' }}>
      <p style={{ margin: '0 0 0.3rem', fontSize: '17px', fontWeight: 600 }}>Save your progress</p>
      <p style={{ margin: '0 0 1rem', fontSize: '15px', color: '#DCE6F5', lineHeight: 1.5 }}>Your ticks are saved on this device for now. Create a free account to pick up on any device.</p>
      <button type="button" onClick={() => setShowAuthModal(true)} style={{ ...navBtn, width: '100%', background: 'white', color: C.navy, border: 'none', fontSize: '16px' }}>Save my progress</button>
    </div>
  );

  return (
    <div>
      <PlaybookHeader title="Your journey" onExit={onExit} onBackToHub={onBackToHub} />
      <PlaybookCard style={{ padding: isMobile ? '1.25rem' : '2rem' }}>
        <style>{'.journey-more summary::-webkit-details-marker{display:none}.journey-more[open] summary i{transform:rotate(180deg)}'}</style>
        {askWhere && whereCard}

        {/* Top: how it's being sold */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem 1.25rem', marginBottom: '1.5rem' }}>
          {pathToggle}
          <p style={{ margin: 0, fontSize: '16px', color: C.textSecondary, lineHeight: 1.5, flex: '1 1 260px' }}>
            How is the home being sold? You can switch any time and keep your ticks.
          </p>
          {!askWhere && loaded && (
            <button type="button" onClick={() => setAskWhere(true)} style={{ border: 'none', background: 'none', padding: '0.5rem 0', color: '#0F5DB0', fontSize: '16px', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: '3px', cursor: 'pointer' }}>Find my stage</button>
          )}
        </div>

        {keyDatesAtTop && keyDatesPanel}

        {isMobile ? (
          <>
            {progressBar}
            {stageList}
            {savePrompt}
          </>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: windowWidth < 960 ? '240px minmax(0, 1fr)' : '290px minmax(0, 1fr)', gap: '2rem', alignItems: 'start' }}>
            <div>
              {progressBar}
              {stageList}
              {savePrompt}
            </div>
            <div style={{ borderLeft: `1px solid ${C.borderLight}`, paddingLeft: '2rem' }}>{stageDetail}</div>
          </div>
        )}

        <PlaybookDisclaimer />
      </PlaybookCard>

      {showAuthModal && (
        <AuthModal onClose={() => setShowAuthModal(false)} onSuccess={() => setShowAuthModal(false)} />
      )}
    </div>
  );
}

