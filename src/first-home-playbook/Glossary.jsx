import React, { useState, useEffect } from 'react';
import { C } from '../../ParryFSApp.jsx';
import { PlaybookHeader, PlaybookCard, PlaybookDisclaimer, PLAYBOOK_ROOT } from './shared.jsx';
import { GLOSSARY_GROUPS } from './content.js';

export default function Glossary({ onExit, onBackToHub, onNavigate, hash }) {
  const [query, setQuery] = useState('');

  // Deep-link support: /first-home-playbook/glossary#some-anchor scrolls to
  // that term, whether arriving via a fresh load or an in-app navigate()
  // that only changed the hash while staying on this page.
  useEffect(() => {
    if (!hash) return;
    const raf = requestAnimationFrame(() => {
      const el = document.getElementById(hash);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(raf);
  }, [hash]);

  const q = query.trim().toLowerCase();
  const groups = GLOSSARY_GROUPS.map((g) => ({
    ...g,
    terms: q ? g.terms.filter((t) => t.term.toLowerCase().includes(q) || t.body.toLowerCase().includes(q)) : g.terms,
  })).filter((g) => g.terms.length > 0);

  return (
    <div>
      <PlaybookHeader title="Jargon Glossary" onExit={onExit} onBackToHub={onBackToHub} />
      <PlaybookCard>

        <label htmlFor="glossary-search" style={{ display: 'block', fontSize: '17px', fontWeight: 600, color: C.navy, marginBottom: '0.5rem' }}>Search for a term</label>
        <input
          id="glossary-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. LIM"
          style={{ width: '100%', boxSizing: 'border-box', background: C.inputBg, border: '1px solid #C9D6EA', borderRadius: '10px', padding: '0.9rem 1.1rem', fontSize: '17px', color: C.textPrimary, marginBottom: '2rem' }}
        />

        {groups.length === 0 && <p style={{ fontSize: '17px', color: C.textSecondary }}>No terms match "{query}". Try a shorter word.</p>}

        {groups.map((g) => (
          <div key={g.heading} style={{ marginBottom: '2.5rem' }}>
            <h2 style={{ fontFamily: C.headingFont, fontSize: '28px', lineHeight: 1.15, fontWeight: 700, color: C.navy, margin: '0 0 0.5rem' }}>{g.heading}</h2>
            {g.terms.map((t) => (
              <div key={t.anchor} id={t.anchor} style={{ borderBottom: `1px solid ${C.borderLight}`, padding: '0.9rem 0', scrollMarginTop: '90px' }}>
                <p style={{ fontSize: '18px', fontWeight: '600', color: C.navy, margin: '0 0 0.3rem' }}>{t.term}</p>
                <p style={{ fontSize: '16px', color: C.textSecondary, lineHeight: 1.6, maxWidth: '44rem', margin: 0 }}>
                  {t.body}
                  {t.readMore && (
                    <>
                      {' '}
                      <a
                        href={`${PLAYBOOK_ROOT}/deposit-sources#bank-vs-seller-deposit`}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                          e.preventDefault();
                          onNavigate('/deposit-sources#bank-vs-seller-deposit');
                        }}
                        style={{ color: C.accent, textDecoration: 'underline', textUnderlineOffset: '3px' }}
                      >
                        Read more in deposit sources
                      </a>
                    </>
                  )}
                </p>
              </div>
            ))}
          </div>
        ))}

        <PlaybookDisclaimer />
      </PlaybookCard>
    </div>
  );
}
