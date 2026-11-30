// Extra invitation features: scroll hint + progress, countdown, add-to-calendar, RSVP, gift/KHQR, guest wishes,
// and the owner-side RSVP summary.
import { useEffect, useRef, useState } from 'react';
import { khDigits, useT } from '../i18n.js';
import { deleteWish, getPublic, listPublic, putPublic } from '../backend.js';
import { copyText } from '../store.js';
import { uid } from '../data.js';
import '../extras.css';

/* ---------- scrolling ---------- */
function scrollEl(root) {
  return (root && root.current) || null;
}

/** "Scroll" pill at the bottom of the cover; disappears as soon as the guest scrolls. */
export function ScrollHint({ root, L }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const el = scrollEl(root) || window;
    const on = () => setGone((el.scrollTop ?? window.scrollY) > 40);
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, [root]);
  return (
    <div className={`scroll-hint ${gone ? 'is-gone' : ''}`} aria-hidden="true">
      <span>{L('scrollHint')}</span>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </div>
  );
}

/** Thin line at the top showing how far through the invitation the guest is. */
export function ScrollProgress({ root }) {
  const bar = useRef(null);
  useEffect(() => {
    const el = scrollEl(root) || document.documentElement;
    const target = scrollEl(root) || window;
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = el.scrollHeight - el.clientHeight;
      const x = max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0;
      if (bar.current) bar.current.style.transform = `scaleX(${x})`;
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    target.addEventListener('scroll', on, { passive: true });
    update();
    return () => {
      target.removeEventListener('scroll', on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [root]);
  return (
    <div className="scroll-progress" aria-hidden="true">
      <i ref={bar} />
    </div>
  );
}

/* ---------- dates ---------- */
const pad = (n) => String(n).padStart(2, '0');

function startOf(c) {
  if (!c.date) return null;
  const [y, m, d] = c.date.split('-').map(Number);
  const [hh, mm] = (c.time || '00:00').split(':').map(Number);
  const t = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0);
  return Number.isNaN(t.getTime()) ? null : t;
}

/** Shown from now until a day after the wedding. */
export function countdownVisible(c) {
  const t = startOf(c);
  return Boolean(t) && Date.now() < t.getTime() + 24 * 3600 * 1000;
}

/* ---------- countdown ---------- */
export function CountdownSection({ p, L, lang, common, head }) {
  const target = startOf(p.content);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!target) return null;
  let diff = Math.max(0, target.getTime() - now);
  const num = (n) => (lang === 'km' ? khDigits(pad(n)) : pad(n));
  const days = Math.floor(diff / 86400000);
  diff -= days * 86400000;
  const hours = Math.floor(diff / 3600000);
  diff -= hours * 3600000;
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff - mins * 60000) / 1000);
  const done = target.getTime() <= now;
  return (
    <section {...common}>
      {head}
      {done ? (
        <p className="cd-today">{L('cdToday')}</p>
      ) : (
        <div className="cd-grid" role="timer" aria-live="off">
          {[
            [days, 'cdDays'],
            [hours, 'cdHours'],
            [mins, 'cdMinutes'],
            [secs, 'cdSeconds'],
          ].map(([v, k]) => (
            <div className="cd-box" key={k}>
              <span className="cd-num">{k === 'cdDays' ? (lang === 'km' ? khDigits(String(v)) : String(v)) : num(v)}</span>
              <span className="cd-label">{L(k)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ---------- add to calendar ---------- */
function icsEscape(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function CalendarButtons({ p, L }) {
  const c = p.content;
  const s = startOf(c);
  if (!s) return null;
  const timed = Boolean(c.time);
  const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const fmtDay = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const e = timed ? new Date(s.getTime() + 4 * 3600 * 1000) : new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1);
  const start = timed ? fmt(s) : fmtDay(s);
  const end = timed ? fmt(e) : fmtDay(e);
  const title = [c.partner1, c.partner2].filter(Boolean).join(' & ') || 'Wedding';
  const where = [c.venueName, c.venueAddress].filter(Boolean).join(', ');
  const details = c.mapUrl || '';
  const google = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${start}/${end}&location=${encodeURIComponent(where)}&details=${encodeURIComponent(details)}`;
  const now = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Everafter Studio//Invitation//EN',
    'BEGIN:VEVENT',
    `UID:${p.id}@everafter`,
    `DTSTAMP:${now}`,
    timed ? `DTSTART:${start}` : `DTSTART;VALUE=DATE:${start}`,
    timed ? `DTEND:${end}` : `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${icsEscape(title)}`,
    `LOCATION:${icsEscape(where)}`,
    `DESCRIPTION:${icsEscape(details)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  return (
    <div className="cal-btns">
      <a className="inv-btn" href={google} target="_blank" rel="noopener noreferrer">
        {L('addGoogleCal')}
      </a>
      <a className="inv-btn" href={`data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`} download="wedding.ics">
        {L('addIcsCal')}
      </a>
    </div>
  );
}

/* ---------- RSVP ---------- */
function guestKey(projectId, guestId) {
  if (guestId) return guestId;
  try {
    let k = localStorage.getItem(`everafter.rsvpkey.${projectId}`);
    if (!k) {
      k = uid(10);
      localStorage.setItem(`everafter.rsvpkey.${projectId}`, k);
    }
    return k;
  } catch {
    return uid(10);
  }
}

export function RsvpSection({ p, L, common, head, live, guestId, guestName }) {
  const docId = `${p.id}_${guestKey(p.id, guestId)}`;
  const [name, setName] = useState(guestName || '');
  const [status, setStatus] = useState('');
  const [count, setCount] = useState(1);
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!live) return undefined;
    let dead = false;
    getPublic('rsvps', docId)
      .then((d) => {
        if (dead || !d) return;
        setName(d.name || '');
        setStatus(d.status || '');
        setCount(d.count || 1);
        setMessage(d.message || '');
        setSent(true);
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [docId, live]);

  const submit = async (e) => {
    e.preventDefault();
    if (!live) return;
    if (!name.trim()) return setError(L('rsvpNeedName'));
    if (!status) return setError(L('rsvpNeedChoice'));
    setError('');
    setBusy(true);
    try {
      await putPublic('rsvps', docId, {
        projectId: p.id,
        guestId: guestId || '',
        name: name.trim().slice(0, 80),
        status,
        count: status === 'yes' ? Number(count) || 1 : 0,
        message: message.trim().slice(0, 500),
        at: Date.now(),
      });
      setSent(true);
    } catch {
      setError(L('rsvpErr'));
    }
    setBusy(false);
  };

  return (
    <section {...common}>
      {head}
      {sent ? (
        <div className="xf xf-done" role="status">
          <p>{status === 'yes' ? L('rsvpThanksYes') : L('rsvpThanksNo')}</p>
          <button type="button" className="inv-btn" onClick={() => setSent(false)}>
            {L('rsvpChange')}
          </button>
        </div>
      ) : (
        <form className="xf" onSubmit={submit} noValidate>
          <label className="xf-field">
            <span>{L('rsvpName')}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
          </label>
          <div className="xf-choice" role="group" aria-label={L('rsvpTitle')}>
            <button type="button" aria-pressed={status === 'yes'} onClick={() => setStatus('yes')}>
              {L('rsvpYes')}
            </button>
            <button type="button" aria-pressed={status === 'no'} onClick={() => setStatus('no')}>
              {L('rsvpNo')}
            </button>
          </div>
          {status === 'yes' ? (
            <label className="xf-field">
              <span>{L('rsvpCount')}</span>
              <select value={count} onChange={(e) => setCount(e.target.value)}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="xf-field">
            <span>{L('rsvpMessage')}</span>
            <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} />
          </label>
          {error ? (
            <p className="xf-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className="inv-btn xf-send" disabled={busy || !live}>
            {busy ? L('rsvpSending') : L('rsvpSend')}
          </button>
          {!live ? <p className="xf-note">{L('rsvpPreview')}</p> : null}
        </form>
      )}
    </section>
  );
}

/* ---------- gift / KHQR ---------- */
export function GiftSection({ p, L, common, head }) {
  const g = p.content.gift || {};
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(g.accountNumber)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };
  return (
    <section {...common}>
      {head}
      <div className="gift">
        <p className="gift-note">{g.note || L('giftDefault')}</p>
        {g.qr ? <img className="gift-qr" src={g.qr} alt="QR" /> : null}
        {g.bank || g.accountName || g.accountNumber ? (
          <dl className="gift-info">
            {g.bank ? (
              <div>
                <dt>{L('giftBank')}</dt>
                <dd>{g.bank}</dd>
              </div>
            ) : null}
            {g.accountName ? (
              <div>
                <dt>{L('giftAccount')}</dt>
                <dd>{g.accountName}</dd>
              </div>
            ) : null}
            {g.accountNumber ? (
              <div>
                <dt>{L('giftNumber')}</dt>
                <dd className="gift-number">{g.accountNumber}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {g.accountNumber ? (
          <button type="button" className="inv-btn" onClick={copy}>
            {copied ? L('giftCopied') : L('giftCopy')}
          </button>
        ) : null}
      </div>
    </section>
  );
}

/* ---------- guest wishes ---------- */
export function WishesSection({ p, L, common, head, live }) {
  const [wishes, setWishes] = useState([]);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [thanks, setThanks] = useState(false);
  const sentKey = `everafter.wished.${p.id}`;
  const [sent, setSent] = useState(() => {
    try {
      return live && Boolean(localStorage.getItem(sentKey));
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let dead = false;
    listPublic('wishes', p.id)
      .then((rows) => !dead && setWishes(rows.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 50)))
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [p.id]);

  const submit = async (e) => {
    e.preventDefault();
    if (!live) return;
    if (!name.trim() || !text.trim()) return setError(L('wishNeed'));
    setError('');
    setBusy(true);
    const w = { projectId: p.id, name: name.trim().slice(0, 80), message: text.trim().slice(0, 500), at: Date.now() };
    try {
      await putPublic('wishes', `${p.id}_${uid(12)}`, w);
      setWishes((prev) => [w, ...prev]);
      setText('');
      setThanks(true);
      setSent(true);
      try {
        localStorage.setItem(sentKey, '1');
      } catch {
        /* ignore */
      }
    } catch {
      setError(L('wishErr'));
    }
    setBusy(false);
  };

  return (
    <section {...common}>
      {head}
      {sent ? (
        <div className="xf xf-done" role="status">
          <p>{L('wishThanks')}</p>
          <button type="button" className="inv-btn" onClick={() => { setSent(false); setThanks(false); }}>
            {L('wishAnother')}
          </button>
        </div>
      ) : (
      <form className="xf" onSubmit={submit} noValidate>
        <label className="xf-field">
          <span>{L('wishName')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
        </label>
        <label className="xf-field">
          <span>{L('wishMessage')}</span>
          <textarea rows={3} value={text} onChange={(e) => { setText(e.target.value); setThanks(false); }} maxLength={500} />
        </label>
        {error ? (
          <p className="xf-error" role="alert">
            {error}
          </p>
        ) : null}
        {thanks ? (
          <p className="xf-ok" role="status">
            {L('wishThanks')}
          </p>
        ) : null}
        <button type="submit" className="inv-btn xf-send" disabled={busy || !live}>
          {busy ? L('wishSending') : L('wishSend')}
        </button>
        {!live ? <p className="xf-note">{L('wishPreview')}</p> : null}
      </form>
      )}
      <ul className="wish-list">
        {wishes.length ? (
          wishes.map((w, i) => (
            <li key={`${w.at}-${i}`}>
              <p className="wish-msg">{w.message}</p>
              <p className="wish-by">— {w.name}</p>
            </li>
          ))
        ) : (
          <li className="wish-none">{L('wishNone')}</li>
        )}
      </ul>
    </section>
  );
}

/* ---------- owner side: RSVP summary ---------- */
export function RsvpSummary({ p }) {
  const t = useT();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  const load = () => {
    setError(false);
    listPublic('rsvps', p.id)
      .then((r) => setRows(r.sort((a, b) => (b.at || 0) - (a.at || 0))))
      .catch(() => setError(true));
  };
  useEffect(load, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const yes = (rows || []).filter((r) => r.status === 'yes');
  const no = (rows || []).filter((r) => r.status === 'no');
  const people = yes.reduce((n, r) => n + (r.count || 1), 0);
  return (
    <section className="rsvp-sum form-card" aria-labelledby="rsvp-sum-h">
      <div className="section-head">
        <h2 id="rsvp-sum-h">{t('Guest replies')}</h2>
        <button type="button" className="btn btn-sm btn-ghost" onClick={load}>
          {t('Refresh')}
        </button>
      </div>
      {error ? <p className="field-error">{t('Replies could not be loaded.')}</p> : null}
      {rows ? (
        <>
          <p className="rsvp-totals">
            <strong>{people}</strong> {t('guests attending')} · <strong>{no.length}</strong> {t('declined')}
          </p>
          {rows.length ? (
            <ul className="rsvp-rows">
              {rows.map((r, i) => (
                <li key={`${r.at}-${i}`}>
                  <span className={`rsvp-dot ${r.status}`} aria-hidden="true" />
                  <span className="rsvp-name">
                    {r.name}
                    {r.status === 'yes' ? <em> · {r.count || 1}</em> : null}
                  </span>
                  {r.message ? <span className="rsvp-msg">“{r.message}”</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">{t('No replies yet.')}</p>
          )}
        </>
      ) : null}
    </section>
  );
}

/* ---------- owner side: read and delete guest wishes ---------- */
export function WishesManager({ p, token }) {
  const t = useT();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [armed, setArmed] = useState('');
  const load = () => {
    setError('');
    listPublic('wishes', p.id)
      .then((r) => setRows(r.sort((a, b) => (b.at || 0) - (a.at || 0))))
      .catch(() => setError(t('Wishes could not be loaded.')));
  };
  useEffect(load, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = async (w) => {
    if (armed !== w._id) {
      setArmed(w._id);
      setTimeout(() => setArmed((a) => (a === w._id ? '' : a)), 3500);
      return;
    }
    setArmed('');
    try {
      await deleteWish(p.id, w._id, token);
      setRows((prev) => prev.filter((x) => x._id !== w._id));
    } catch {
      setError(t('That wish could not be deleted. Please try again.'));
    }
  };

  return (
    <section className="rsvp-sum form-card" aria-labelledby="wish-sum-h">
      <div className="section-head">
        <h2 id="wish-sum-h">{t('Wishes from guests')}</h2>
        <button type="button" className="btn btn-sm btn-ghost" onClick={load}>
          {t('Refresh')}
        </button>
      </div>
      {error ? <p className="field-error">{error}</p> : null}
      {rows ? (
        rows.length ? (
          <ul className="rsvp-rows wish-owner">
            {rows.map((w) => (
              <li key={w._id}>
                <span className="rsvp-name">{w.name}</span>
                <button type="button" className={`btn btn-sm ${armed === w._id ? 'btn-danger' : 'btn-ghost'}`} onClick={() => remove(w)}>
                  {armed === w._id ? t('Tap again to delete') : t('Delete')}
                </button>
                <span className="rsvp-msg">{w.message}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field-hint">{t('No wishes yet.')}</p>
        )
      ) : null}
    </section>
  );
}
