/**
 * @file Public page script: keeps the line counter, the urgent notice and
 * the "Information to Know" box live, and shows the GroupMe / Instagram
 * links and the rules.
 *
 * Talks to four read-only endpoints:
 *   GET /api/line     { active, mode, count, banded, afterBand, label,
 *                       bandsOut, capacityReached, updatedAt,
 *                       announcement: { message, postedAt, updatedAt } | null,
 *                       info:         { message, postedAt, updatedAt } | null }
 *   GET /api/links    { groupme, instagram, email }  ('' = not set)
 *   GET /api/subtext  { subtext }  the note under the counter ('' = hide)
 *   GET /api/rules    { rules: { type: 'heading'|'text'|'rule', text }[] }
 *
 * In line mode the count is two numbers officers type in: people banded
 * plus people counted after the last banded person. Both are shown under
 * the big number, with a note that the total is only an estimate.
 *
 * The notices ride along with the line count on purpose: one
 * request per visitor per poll instead of two, which matters at
 * game-day scale (thousands of phones polling every 10s).
 *
 * Polling pauses while the tab is hidden and catches up the moment it's
 * visible again. On game day thousands of phones have this page open in
 * background tabs, so this saves the server (and their batteries) a lot.
 */
(function () {
  'use strict';

  /** How often a visible page re-checks the line count. */
  const POLL_MS = 10000;

  const els = {
    scoreboard: document.getElementById('scoreboard'),
    badge: document.getElementById('lineStatusBadge'),
    count: document.getElementById('lineCount'),
    caption: document.getElementById('lineCaption'),
    label: document.getElementById('lineLabel'),
    updated: document.getElementById('lineUpdated'),
    bandNotice: document.getElementById('lineBandNotice'),
    capacityNotice: document.getElementById('lineCapacityNotice'),
    breakdown: document.getElementById('lineBreakdown'),
    bandedCount: document.getElementById('lineBandedCount'),
    afterBandCount: document.getElementById('lineAfterBandCount'),
    estimate: document.getElementById('lineEstimate'),
    note: document.getElementById('lineCounterNote'),
    rules: document.getElementById('rulesList'),
    subtext: document.getElementById('lineSubtext'),
    socials: document.getElementById('socials'),
    groupme: document.getElementById('groupmeLink'),
    instagram: document.getElementById('instagramLink'),
    instagramHandle: document.getElementById('instagramHandle'),
    groupmeAddress: document.getElementById('groupmeAddress'),
    footerContact: document.getElementById('footerContact'),
  };

  /**
   * Wording for each mode. 'line': people waiting outside. 'admitted':
   * doors are open and the count is students let into the arena (the
   * scoreboard also turns orange via the .admitted class).
   */
  const MODE_TEXT = {
    line: {
      caption: 'in line',
      note: 'Updates automatically while this page is open.',
    },
    admitted: {
      caption: 'inside the arena',
      note: 'The counter above now shows how many students have been admitted into the arena. Updates automatically while this page is open.',
    },
  };

  /**
   * GETs a JSON endpoint.
   * @param {string} path
   * @returns {Promise<any>}
   * @throws {Error} On network failure or a non-2xx response.
   */
  async function getJson(path) {
    const res = await fetch(path, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res.json();
  }

  // ---------- Line counter ----------

  /**
   * "updated just now" / "updated 5 mins ago" / "updated 2 hrs ago".
   * @param {string|null} iso
   */
  function formatUpdated(iso) {
    if (!iso) return '';
    const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (seconds < 60) return 'updated just now';
    const mins = Math.round(seconds / 60);
    if (mins < 60) return `updated ${mins} min${mins === 1 ? '' : 's'} ago`;
    const hrs = Math.round(mins / 60);
    return `updated ${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  }

  /** Last count drawn, so the number only flashes when it actually changes. */
  let lastCount = null;

  function renderLine(line) {
    els.badge.textContent = line.active ? 'Live' : 'No active line';
    els.badge.classList.toggle('active', line.active);
    els.count.textContent = line.active ? line.count : '—';
    if (line.active && lastCount !== null && lastCount !== line.count) {
      // Restart the flash animation even if it's mid-flash (reading
      // offsetWidth forces the browser to apply the class removal first).
      els.count.classList.remove('flash');
      void els.count.offsetWidth;
      els.count.classList.add('flash');
    }
    lastCount = line.active ? line.count : null;
    urgentNotice.render(line.announcement || null);
    infoNotice.render(line.info || null);
    els.label.textContent = line.active ? line.label : '';
    els.updated.textContent = line.active ? formatUpdated(line.updatedAt) : '';

    const admitted = line.active && line.mode === 'admitted';
    const text = MODE_TEXT[admitted ? 'admitted' : 'line'];
    els.scoreboard.classList.toggle('admitted', admitted);
    els.caption.textContent = text.caption;
    els.note.textContent = text.note;
    // Wristbands only matter while people are lining up; seats once they're inside.
    els.bandNotice.classList.toggle('hidden', !(line.active && !admitted && line.bandsOut));
    els.capacityNotice.classList.toggle('hidden', !(admitted && line.capacityReached));
    // Banded + counted after the last band, and the "only an estimate" note:
    // line count only (the arena count is a single official number).
    const counting = line.active && !admitted;
    els.breakdown.classList.toggle('hidden', !counting);
    els.estimate.classList.toggle('hidden', !counting);
    if (counting) {
      els.bandedCount.textContent = line.banded;
      els.afterBandCount.textContent = line.afterBand;
    }
  }

  async function loadLine() {
    try {
      renderLine(await getJson('/api/line'));
    } catch {
      // Keep the last good count on screen; just flag that it may be stale.
      els.badge.textContent = 'Unavailable';
      els.badge.classList.remove('active');
    }
  }

  // ---------- Urgent notice and Information to Know ----------
  // Shown between the hero and the line counter only while officials have
  // one posted; otherwise the section is hidden and the page looks as usual.
  // The urgent notice is red; Information to Know (everyday details like
  // "Banding begins at 6 AM") is blue and sits right under it.

  /** "10:30 PM" today, "Oct 27, 10:30 PM" on any other day. */
  function formatStamp(iso) {
    const date = new Date(iso);
    const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (date.toDateString() === new Date().toDateString()) return time;
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
  }

  /**
   * One posted-message box on the page.
   * @param {string} prefix  Element ids: `${prefix}Section`, `${prefix}Message`, `${prefix}Time`.
   */
  function noticeBox(prefix) {
    const section = document.getElementById(`${prefix}Section`);
    const messageEl = document.getElementById(`${prefix}Message`);
    const timeEl = document.getElementById(`${prefix}Time`);
    /** updatedAt of the message on screen, so an unchanged one isn't redrawn. */
    let shown = null;
    return {
      render(notice) {
        const key = notice ? notice.updatedAt : null;
        // Redrawing identical text every poll would make screen readers
        // re-announce it (the message is aria-live).
        if (key === shown) return;
        shown = key;
        section.classList.toggle('hidden', !notice);
        if (!notice) return;
        // textContent (with CSS keeping line breaks): officers type free text.
        messageEl.textContent = notice.message;
        timeEl.textContent = notice.updatedAt !== notice.postedAt
          ? `Updated ${formatStamp(notice.updatedAt)}`
          : `Posted ${formatStamp(notice.postedAt)}`;
        timeEl.title = `Posted ${new Date(notice.postedAt).toLocaleString()}`;
      },
    };
  }

  const urgentNotice = noticeBox('notice');
  const infoNotice = noticeBox('info');

  // ---------- Polling (pauses in background tabs) ----------
  let pollTimer = null;

  function startPolling() {
    if (pollTimer) return;
    loadLine();
    pollTimer = setInterval(loadLine, POLL_MS);
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPolling();
    else startPolling();
  });

  // ---------- Line rules ----------
  // Rendered with textContent, never innerHTML: the rules are free text a
  // club officer typed, so they must show exactly as typed and never run as markup.
  //
  // Each item is a section heading, a plain paragraph, or a bulleted rule.
  // A rule that starts with a short label ("Line checks: ...") gets that
  // label in bold, so the long official rules are easy to scan.

  /** Splits "Label: rest" into [label, rest] when the label is short; else null. */
  function splitLabel(text) {
    const match = /^([^:.!?]{2,40}):\s+(\S[\s\S]*)$/.exec(text);
    return match ? [match[1], match[2]] : null;
  }

  /** One rendered rules item. */
  function ruleNode(item) {
    // Older saved rules were plain strings.
    const rule = typeof item === 'string' ? { type: 'rule', text: item } : item;
    if (rule.type === 'heading') {
      const h = document.createElement('h3');
      h.className = 'rules-heading';
      h.textContent = rule.text;
      return h;
    }
    if (rule.type === 'text') {
      const p = document.createElement('p');
      p.className = 'rules-text';
      p.textContent = rule.text;
      return p;
    }
    const li = document.createElement('li');
    const parts = splitLabel(rule.text);
    if (parts) {
      const label = document.createElement('strong');
      label.textContent = `${parts[0]}:`;
      li.append(label, ` ${parts[1]}`);
    } else {
      li.textContent = rule.text;
    }
    return li;
  }

  /**
   * A collapsible section for one heading: a <details> that starts open,
   * with the heading inside its <summary> (tap it to fold the section away).
   */
  function sectionNode(heading) {
    const details = document.createElement('details');
    details.className = 'rules-section';
    details.open = true;
    const summary = document.createElement('summary');
    summary.append(heading);
    details.append(summary);
    return details;
  }

  /**
   * Builds the rules. Each heading starts a collapsible section (open by
   * default) holding everything up to the next heading; each run of rules
   * in a row becomes one bulleted list. Anything before the first heading
   * is shown as is.
   */
  function renderRules(rules) {
    const top = [];
    let section = null;
    let list = null;
    const add = (node) => (section ? section.append(node) : top.push(node));
    for (const item of rules) {
      const node = ruleNode(item);
      if (node.tagName === 'H3') {
        section = sectionNode(node);
        top.push(section);
        list = null;
      } else if (node.tagName === 'LI') {
        if (!list) {
          list = document.createElement('ul');
          list.className = 'rules-list';
          add(list);
        }
        list.append(node);
      } else {
        list = null;
        add(node);
      }
    }
    els.rules.replaceChildren(...top);
  }

  async function loadRules() {
    try {
      const { rules } = await getJson('/api/rules');
      renderRules(rules);
    } catch {
      const p = document.createElement('p');
      p.className = 'rules-loading';
      p.textContent = 'Could not load the line rules right now.';
      els.rules.replaceChildren(p);
    }
  }

  // ---------- Line counter subtext ----------
  // The note under the counter (the wristband reminder). Officers can edit
  // it; blank hides it. The HTML holds the default until this loads.
  async function loadSubtext() {
    try {
      const { subtext } = await getJson('/api/subtext');
      els.subtext.textContent = subtext;
      els.subtext.classList.toggle('hidden', !subtext);
    } catch { /* keep the default text */ }
  }

  // ---------- GroupMe / Instagram ----------
  // Officers can change both links; a blank one hides its button, and the
  // whole section hides if both are blank.

  /**
   * The link as a URL if it's a well-formed https:// address, else null.
   * The server already checks this; checking again here means a bad value
   * can never become a javascript: link, and can't break the section.
   */
  function httpsUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' ? url : null;
    } catch {
      return null;
    }
  }

  /** "@ufrowdies" from an Instagram profile link, or '' if it isn't one. */
  function instagramHandle({ hostname, pathname }) {
    const match = /^\/([A-Za-z0-9._]+)\/?$/.exec(pathname);
    return /(^|\.)instagram\.com$/i.test(hostname) && match ? `@${match[1]}` : '';
  }

  async function loadLinks() {
    try {
      const links = await getJson('/api/links');
      const groupme = httpsUrl(links.groupme);
      const instagram = httpsUrl(links.instagram);
      els.groupme.classList.toggle('hidden', !groupme);
      els.instagram.classList.toggle('hidden', !instagram);
      if (groupme) {
        els.groupme.href = groupme.href;
        // The link itself, minus https:// and www., on the card's last line.
        // A <wbr> after each "/" lets a narrow card wrap it there, not mid-word.
        const parts = groupme.href.replace(/^https:\/\/(www\.)?/, '').split(/(?<=\/)/);
        els.groupmeAddress.replaceChildren(...parts.flatMap((part) => [part, document.createElement('wbr')]));
      }
      if (instagram) {
        els.instagram.href = instagram.href;
        els.instagramHandle.textContent = instagramHandle(instagram); // '' if not a profile link
      }
      els.socials.classList.toggle('hidden', !groupme && !instagram);
      showContact(links.email);
    } catch {
      els.socials.classList.add('hidden');
    }
  }

  // ---------- Footer contact ----------

  /** Shows the club's contact address in the footer ('' keeps it hidden). */
  function showContact(email) {
    // The server only sends a plain address; this re-check keeps anything
    // else out of the mailto: link.
    if (typeof email !== 'string' || !/^[^\s@<>"]+@[^\s@<>"]+$/.test(email)) return;
    els.footerContact.href = `mailto:${email}`;
    els.footerContact.textContent = `Contact: ${email}`;
    els.footerContact.classList.remove('hidden');
  }

  // The footer's copyright year follows the calendar (the HTML has a fallback).
  for (const el of document.querySelectorAll('.copyright-year')) el.textContent = new Date().getFullYear();

  loadRules();
  loadLinks();
  loadSubtext();
  if (!document.hidden) startPolling();
})();
