/**
 * @file Demo-only stand-in for the real Rowdy Reptiles server.
 *
 * The real site (github.com/nwaiss/Rowdy-Reptiles-Website) is a Node/Express
 * server. This prototype is static (GitHub Pages, or any local file server),
 * so this script replaces `window.fetch` for every `/api/...` request and
 * answers it in the browser, with the same routes, rules, error messages and
 * response shapes as the real server. Because of that, the page code
 * (app.js, admin.js, styles.css, admin.css) is copied from the real site
 * unchanged.
 *
 * What's different from the real site, on purpose:
 *   - State lives in this browser's localStorage, not on a server, so changes
 *     show in other tabs of the same browser but not on other devices.
 *   - The admin "login" is a demo password checked in the browser
 *     (rowdydemo). There's no real security here, and nothing to protect.
 *   - GET /api/line always returns the detailed admin view. The public page
 *     ignores the extra fields.
 *
 * Keep this in sync with the real server's lib/line-store.js and
 * lib/admin-router.js when features change there.
 *
 * The line count is two numbers officers type in: how many people have been
 * banded, and how many they counted after the last banded person. (Before
 * Dec 2026 the real site read a Google Sheet; neither site does now.)
 */
(function () {
  'use strict';

  // =====================================================================
  // Storage
  // =====================================================================

  const STORAGE = {
    line: 'rr_demo_line_v3', // v3: banded + counted-after counts
    admin: 'rr_demo_admin_v1',
    rules: 'rr_demo_rules_v2', // v2: typed items (heading / text / rule); v1 was plain strings
    announcement: 'rr_demo_announcement_v1',
    info: 'rr_demo_info_v1', // "Information to Know" message
    links: 'rr_demo_links_v1',
    subtext: 'rr_demo_subtext_v1',
  };

  /** Public demo credential, also shown on the login form. */
  const DEMO_ADMIN_PASSWORD = 'rowdydemo';

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : (JSON.parse(raw) ?? fallback);
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    // Private browsing or full storage: the demo still works for this page view.
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
    return value;
  }

  // =====================================================================
  // Rules (mirrors lib/rules-store.js)
  // =====================================================================

  // The rules page is a list of items, each one of:
  //   heading  a section title ("Rules and Regulations")
  //   text     a plain paragraph
  //   rule     a bulleted rule; a short "Label:" at its start shows in bold
  // The defaults are the UAA's official Rowdy Rally rules for men's
  // basketball (Mar 2026), split into shorter bullets so they read well on
  // a phone, with the arena's own seating and guest pass rules as a short last section.
  const MAX_RULES = 60;
  const MAX_RULE_LENGTH = 1200;
  const RULE_TYPES = ['heading', 'text', 'rule'];
  const DEFAULT_RULES = Object.freeze([
    { type: 'heading', text: 'Rowdy Rally Information' },
    { type: 'text', text: 'Students will begin lining up at Gate 3 of Tower Hill Arena at the Stephen C. O’Connell Center, with priority given on a first-come, first-served basis. Students will check in with their group at the doors of Gate 3 upon arrival. Official lower-bowl wristbands will be handed out upon entry to the game when gates open, after security, student ticket and student ID checks. Rowdy Rally will begin at a time set in advance by the UAA that will be no longer than 24 hours prior to tip off at Gate 3 in groups of up to 10.' },
    { type: 'heading', text: 'Rules and Regulations' },
    { type: 'rule', text: 'Check-in and start time: Line queuing for each game will begin at a time set in advance by the UAA that will be no longer than 24 hours prior to tip off. Students must first check in with the Rowdy Reptiles Executive Board member(s) for line management once queuing begins. Students may not line up before the designated start time. If an event takes place inside Tower Hill Arena at the Stephen C. O’Connell Center the night before the basketball game after Rowdy Rally has begun, students in line must attend that event in order to retain their spot in line.' },
    { type: 'rule', text: 'Arrival order: Only active students at Florida are allowed to participate and must have a valid student ID on site at all times. Students will be assigned by their number in their party, with a maximum number of 10. All members of their party must be present at check in to receive their spot in line.' },
    { type: 'rule', text: 'Event attendance: Students in line must attend any event inside Tower Hill Arena at the Stephen C. O’Connell Center occurring within 24 hours before basketball tip off to retain their spot in line. Required event attendance will not count as an absence from the line during a possible check(s).' },
    { type: 'rule', text: 'Line checks: Random, unannounced line checks will continue until gates open. At least 50% of each registered party must be present in its assigned area during the random line check. A party below this threshold will be notified by a Rowdy Reptiles Executive Board member(s) that they have ten (10) minutes to bring enough members back to meet the requirement. If the party does not meet the requirement within ten (10) minutes, it forfeits its spot and may rejoin at the end of the line. The Rowdy Reptiles Executive Board will maintain a virtual list and provide supervisor review for counting disputes.' },
    { type: 'rule', text: 'Wristbands and entry: All party members seeking lower-level access must return by the published final assembly time. The Rowdy Reptiles Executive Board will confirm all members of the party are physically present in the verified line, in party order, until all parties are accounted for. No proxy pickup is permitted. Gate 3 opens 90 minutes before tip off; remaining students follow the established upper-level process. Official game wristbands will be issued at Gate 3 after security, student ticket and student ID checks.' },
    { type: 'heading', text: 'Location and Weather' },
    { type: 'rule', text: 'Gate 3: Gate 3 is the primary queue and final entry point. Students must keep all building entrances, exits, sidewalks, accessible routes, fire lanes and emergency access routes clear at all times.' },
    { type: 'rule', text: 'Belongings: Chairs, personal belongings and other items must remain within the designated lining area and may not block pedestrian traffic or access to Tower Hill Arena at the Stephen C. O’Connell Center. Students must follow staff instructions to move or remove any item that creates an obstruction.' },
    { type: 'rule', text: 'Weather: The O’Connell Center, along with the University Athletic Association (UAA) and University of Florida officials, will monitor inclement weather conditions. The UAA has the authority to suspend Rowdy Rally at any point deemed necessary and resume the queuing process at a later time.' },
    { type: 'rule', text: 'Weather guidelines: temperatures at or below 32°F; rain, snow or ice conditions; sustained winds higher than 20 mph; lightning within an eight-mile radius; severe weather warnings; university closure.' },
    { type: 'rule', text: 'If Rowdy Rally is suspended: Wristband distribution will cease and continue when safe, as long as all of the wristbands have not been distributed. Students who wish to join the line during the suspended period only may do so by using the online system; however, the online system does not guarantee a wristband nor a designated spot in line.' },
    { type: 'rule', text: 'When Rowdy Rally resumes: Students will have one hour to return to the line to reclaim their spot. Failure to do so will result in losing their place in line. Please keep your wristband secured, as it will be required to rejoin the line when the event resumes. Updates will be shared through official UAA and Rowdy Reptiles communication channels.' },
    { type: 'heading', text: 'Items and Site Management' },
    { type: 'rule', text: 'Rowdy Rally hours: For approved games, lining up is permitted up to 24 hours prior to tip off, and only in designated areas assigned by staff. Students will receive a one-hour grace period to put away their chairs and personal belongings without losing their spot in line. Tents and other structures may not be set up or used. A designated UAA staff member will be onsite to assist the Rowdy Reptiles Executive Board at the start of the process until the line is in orderly fashion, then a designated UAA staff member will be on call for the remainder of Rowdy Rally.' },
    { type: 'rule', text: 'Prohibited items: Structures including tents, canopies, tarps or tables; generators, heaters, grills or other cooking equipment; open flames of any kind; alcohol, tobacco, vaping products, illegal drugs, weapons and prop weapons; use of university electrical outlets; glass bottles and containers; unmanned aircraft systems (drones); animals except for service animals as defined by the Americans with Disabilities Act, which must remain with their handler at all times; amplified sound, except for personal speakers played at a low, conversational volume that does not disturb others or surrounding activities; littering; blocking ingress/egress; laser pointers, air horns, megaphones and noisemakers; attaching, hanging, or securing items to trees, light poles, barriers, handrails, or other university property. No items can be left unattended or used to hold a place in line. Students are responsible for their belongings and trash. Staff may require students to move or remove items that interfere with safety or operations.' },
    { type: 'heading', text: 'Rules for Tower Hill Arena at the Stephen C. O’Connell Center' },
    { type: 'text', text: 'Once you’re inside the arena, seating is run by the O’Connell Center, not the Rowdy Reptiles. Its lower-level wristbands are separate from the Rowdy Reptiles wristbands that hold your spot in line outside.' },
    { type: 'rule', text: 'Seating: Entry is first come, first served, and a student pass does not guarantee entry. The first 700 students receive a wristband for lower-level seating (Sections 09, 11, 13, 15). Additional seating is available in the 200-level student sections.' },
    { type: 'rule', text: 'Guest passes: Available only on game day at the ticket window inside Gate 3. Limit of 2 guest tickets per student. Limited quantity, first come, first served. Not available if the game is sold out before gates open.' },
  ]);

  /** One rule item, tidied; a plain string (the old format) becomes a rule. */
  function normalizeRule(item) {
    if (typeof item === 'string') return { type: 'rule', text: item };
    if (!item || typeof item !== 'object') return null;
    return { type: RULE_TYPES.includes(item.type) ? item.type : 'rule', text: typeof item.text === 'string' ? item.text : '' };
  }

  function readRules() {
    const saved = readJson(STORAGE.rules, null);
    const rules = Array.isArray(saved) ? saved.map(normalizeRule).filter((r) => r && r.text) : [];
    return rules.length ? rules : DEFAULT_RULES.map((r) => ({ ...r }));
  }

  // =====================================================================
  // Urgent announcement
  // =====================================================================
  // One message at a time, or none. postedAt is when it first went up;
  // updatedAt changes on every edit, so the page can say "Updated 10:45 PM".

  // "Information to Know" works the same way: one calmer, blue message for
  // everyday details ("Banding begins at 6 AM", "Final line check is at
  // 9:30 PM"), shown under the urgent one.

  const MAX_ANNOUNCEMENT_LENGTH = 500;

  /** The posted message saved under `key`, or null. */
  function readMessage(key) {
    const saved = readJson(key, null);
    return saved && typeof saved.message === 'string' && saved.message ? saved : null;
  }

  function readAnnouncement() { return readMessage(STORAGE.announcement); }
  function readInfo() { return readMessage(STORAGE.info); }

  /** Posts or replaces a message; postedAt is kept when replacing. */
  function postMessage(key, raw) {
    const message = cleanMessage(raw);
    if (!message) throw new ApiError('Type a message first.');
    if (message.length > MAX_ANNOUNCEMENT_LENGTH) throw new ApiError(`Keep the message under ${MAX_ANNOUNCEMENT_LENGTH} characters.`);
    const now = new Date().toISOString();
    const current = readMessage(key);
    return writeJson(key, { message, postedAt: current ? current.postedAt : now, updatedAt: now });
  }

  function removeMessage(key) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
    return null;
  }

  // Mirrors lib/text.js: control, zero-width and direction-override
  // characters are removed from anything an officer types.
  // eslint-disable-next-line no-control-regex -- matching control characters is the point.
  const UNSAFE_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\u200B\u2060\uFEFF]/g;
  function stripUnsafeChars(text) { return text.normalize('NFC').replace(UNSAFE_CHARS, ''); }
  function cleanLine(value) { return typeof value === 'string' ? stripUnsafeChars(value).replace(/\s+/g, ' ').trim() : ''; }

  /** Trims, keeps single line breaks (at most one blank line in a row). */
  function cleanMessage(value) {
    if (typeof value !== 'string') return '';
    return stripUnsafeChars(value.replace(/\r\n?/g, '\n'))
      .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // =====================================================================
  // Line counter subtext (the note under the public counter)
  // =====================================================================

  const MAX_SUBTEXT_LENGTH = 300;
  const DEFAULT_SUBTEXT = "Rowdy Reptiles wristbands hold your spot in line as long as you follow the line rules. They are separate from the O'Connell Center wristband given out inside, which decides lower bowl seating: ours doesn't guarantee the lower bowl, and not having one doesn't rule it out.";

  /** The saved note, or the default. '' is a real value: it hides the note. */
  function readSubtext() {
    const saved = readJson(STORAGE.subtext, null);
    return typeof saved === 'string' ? saved : DEFAULT_SUBTEXT;
  }

  // =====================================================================
  // GroupMe / Instagram links
  // =====================================================================

  const MAX_LINK_LENGTH = 300;
  const DEFAULT_LINKS = Object.freeze({
    groupme: 'https://groupme.com/join_group/116575366/kZpOhwst',
    instagram: 'https://www.instagram.com/ufrowdies/?hl=en',
  });

  function readLinks() {
    const saved = readJson(STORAGE.links, null);
    return saved && typeof saved === 'object' ? { ...DEFAULT_LINKS, ...saved } : { ...DEFAULT_LINKS };
  }

  /** Where each card may point (mirrors LINK_DOMAINS in lib/content-store.js). */
  const LINK_DOMAINS = Object.freeze({ groupme: 'groupme.com', instagram: 'instagram.com' });

  /** '' (hides the button) or a full https:// link on the card's own site; anything else is refused. */
  function parseLink(raw, name, domain) {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) return '';
    let url;
    try { url = new URL(value); } catch { throw new ApiError(`The ${name} link isn't a valid web address.`); }
    if (url.protocol !== 'https:') throw new ApiError(`The ${name} link must start with https://`);
    if (value.length > MAX_LINK_LENGTH) throw new ApiError(`The ${name} link is too long.`);
    const host = url.hostname.toLowerCase();
    if ((host !== domain && !host.endsWith(`.${domain}`)) || url.username || url.password || url.port) {
      throw new ApiError(`The ${name} link must be a ${domain} address.`);
    }
    return url.href;
  }

  // =====================================================================
  // Line (mirrors lib/line-store.js)
  // =====================================================================

  const LIMITS = { MAX_COUNT: 10000, MAX_ADMITTED: 100000, MAX_LABEL_LENGTH: 80 };
  const MODES = ['line', 'admitted'];

  /** An error the server would answer with this status and message. */
  class ApiError extends Error {
    constructor(message, status = 400) { super(message); this.status = status; }
  }

  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

  function cleanText(value, maxLength) {
    return cleanLine(value).slice(0, maxLength);
  }

  function parseWholeNumber(raw) {
    const n = typeof raw === 'string' && raw.trim() === '' ? NaN : Number(raw);
    if (raw === undefined || raw === null || !Number.isFinite(n)) throw new ApiError('Enter a valid number.');
    return Math.trunc(n);
  }

  /** A typed head count (banded, or counted after the last band): 0 or more. */
  function parseCount(raw, what) {
    const n = parseWholeNumber(raw);
    if (n < 0) throw new ApiError(`The ${what} count can't be negative.`);
    return Math.min(n, LIMITS.MAX_COUNT);
  }

  function parseAdmitted(raw) {
    const n = parseWholeNumber(raw);
    if (n < 0) throw new ApiError('The admitted count can\'t be negative.');
    return Math.min(n, LIMITS.MAX_ADMITTED);
  }

  /** Current line state, with defaults for anything missing. */
  function readLine() {
    const saved = readJson(STORAGE.line, {});
    return {
      active: saved.active === true,
      mode: MODES.includes(saved.mode) ? saved.mode : 'line',
      label: typeof saved.label === 'string' ? saved.label : '',
      bandsOut: saved.bandsOut === true,
      banded: Number.isFinite(saved.banded) ? saved.banded : 0,
      afterBand: Number.isFinite(saved.afterBand) ? saved.afterBand : 0,
      admitted: Number.isFinite(saved.admitted) ? saved.admitted : 0,
      capacityReached: saved.capacityReached === true,
      updatedAt: typeof saved.updatedAt === 'string' ? saved.updatedAt : new Date().toISOString(),
    };
  }

  function saveLine(changes) {
    return writeJson(STORAGE.line, { ...readLine(), ...changes, updatedAt: new Date().toISOString() });
  }

  function requireMode(line, mode) {
    if (!line.active) throw new ApiError('Start a line first.');
    if (line.mode !== mode) {
      throw new ApiError(mode === 'line' ? 'Switch back to the line count first.' : 'Switch to the arena count first.');
    }
  }

  // =====================================================================
  // Views (mirror toPublicView / toAdminView)
  // =====================================================================

  function publicView(line) {
    if (!line.active) {
      return { active: false, mode: 'line', count: 0, banded: 0, afterBand: 0, label: '', bandsOut: false, capacityReached: false, updatedAt: null };
    }
    const shared = { active: true, mode: line.mode, label: line.label, bandsOut: line.bandsOut, capacityReached: line.capacityReached, updatedAt: line.updatedAt };
    if (line.mode === 'admitted') return { ...shared, count: line.admitted, banded: 0, afterBand: 0 };
    // The line count is the two numbers officers typed in, added together.
    return { ...shared, count: line.banded + line.afterBand, banded: line.banded, afterBand: line.afterBand };
  }

  function adminView() {
    const line = readLine();
    return {
      ...publicView(line),
      // Kept even in arena mode, so switching back shows the last numbers.
      lineBanded: line.banded,
      lineAfterBand: line.afterBand,
      admitted: line.admitted,
      // Sent with every line response so pages get them without a second poll.
      announcement: readAnnouncement(),
      info: readInfo(),
    };
  }

  // =====================================================================
  // Routes (same paths, methods and messages as the real server)
  // =====================================================================

  function isAdmin() { return readJson(STORAGE.admin, false) === true; }

  function requireAdmin() {
    if (!isAdmin()) throw new ApiError('Your session has ended. Log in again.', 401);
  }

  /** Wraps an admin-only handler. */
  const admin = (handler) => (body) => { requireAdmin(); return handler(body); };

  /** Keyed by "METHOD path", where path is what follows /api/. */
  const ROUTES = {
    // Public
    'GET line': () => adminView(),
    'GET rules': () => ({ rules: readRules() }),
    // The real server adds its CONTACT_EMAIL here for the footer. The demo
    // has no real contact address, so the footer contact stays hidden.
    'GET links': () => ({ ...readLinks(), email: '' }),
    'GET subtext': () => ({ subtext: readSubtext() }),

    // Session
    'GET session': () => ({ isAdmin: isAdmin() }),
    'POST login': (body) => {
      if (typeof body.password !== 'string' || body.password !== DEMO_ADMIN_PASSWORD) throw new ApiError('Incorrect password.', 401);
      writeJson(STORAGE.admin, true);
      return { ok: true };
    },
    'POST logout': () => {
      try { localStorage.removeItem(STORAGE.admin); } catch { /* ignore */ }
      return { ok: true };
    },

    // Line
    'POST line/start': admin((body) => {
      if (readLine().active) throw new ApiError('A line is already live. End it before starting a new one.');
      saveLine({
        active: true, mode: 'line', label: cleanText(body.label, LIMITS.MAX_LABEL_LENGTH),
        banded: 0, afterBand: 0, bandsOut: false, admitted: 0, capacityReached: false,
      });
      return adminView();
    }),
    // Ending a line also takes down both messages (like the real server).
    'POST line/stop': admin(() => {
      if (readLine().active) {
        saveLine({ active: false });
        removeMessage(STORAGE.announcement);
        removeMessage(STORAGE.info);
      }
      return adminView();
    }),
    'POST line/no-more-bands': admin(() => { requireMode(readLine(), 'line'); saveLine({ bandsOut: true }); return adminView(); }),
    'DELETE line/no-more-bands': admin(() => { requireMode(readLine(), 'line'); saveLine({ bandsOut: false }); return adminView(); }),
    'PUT line/banded': admin((body) => { requireMode(readLine(), 'line'); saveLine({ banded: parseCount(body.banded, 'banded') }); return adminView(); }),
    'PUT line/after-band': admin((body) => { requireMode(readLine(), 'line'); saveLine({ afterBand: parseCount(body.afterBand, 'counted-after') }); return adminView(); }),
    'POST line/mode': admin((body) => {
      const line = readLine();
      if (!line.active) throw new ApiError('Start a line first.');
      if (!MODES.includes(body.mode)) throw new ApiError('Unknown mode.');
      if (line.mode !== body.mode) saveLine({ mode: body.mode });
      return adminView();
    }),
    'PUT line/admitted': admin((body) => { requireMode(readLine(), 'admitted'); saveLine({ admitted: parseAdmitted(body.admitted) }); return adminView(); }),
    'POST line/capacity-reached': admin(() => { requireMode(readLine(), 'admitted'); saveLine({ capacityReached: true }); return adminView(); }),
    'DELETE line/capacity-reached': admin(() => { requireMode(readLine(), 'admitted'); saveLine({ capacityReached: false }); return adminView(); }),

    // Urgent announcement
    'PUT announcement': admin((body) => ({ announcement: postMessage(STORAGE.announcement, body.message) })),
    'DELETE announcement': admin(() => ({ announcement: removeMessage(STORAGE.announcement) })),

    // Information to Know
    'PUT info': admin((body) => ({ info: postMessage(STORAGE.info, body.message) })),
    'DELETE info': admin(() => ({ info: removeMessage(STORAGE.info) })),

    // Line counter subtext
    'PUT subtext': admin((body) => {
      if (typeof body.subtext !== 'string') throw new ApiError('The subtext is missing.');
      const subtext = cleanLine(body.subtext);
      if (subtext.length > MAX_SUBTEXT_LENGTH) throw new ApiError(`Keep the subtext under ${MAX_SUBTEXT_LENGTH} characters.`);
      return { subtext: writeJson(STORAGE.subtext, subtext) };
    }),

    // Links
    'PUT links': admin((body) => writeJson(STORAGE.links, {
      groupme: parseLink(body.groupme, 'GroupMe', LINK_DOMAINS.groupme),
      instagram: parseLink(body.instagram, 'Instagram', LINK_DOMAINS.instagram),
    })),

    // Rules
    'PUT rules': admin((body) => {
      if (!Array.isArray(body.rules)) throw new ApiError('A list of rules is required.');
      const rules = body.rules.map(normalizeRule).filter(Boolean)
        .map((r) => ({ type: r.type, text: cleanText(r.text, MAX_RULE_LENGTH) }))
        .filter((r) => r.text);
      if (!rules.some((r) => r.type === 'rule')) throw new ApiError('Add at least one rule before saving.');
      if (rules.length > MAX_RULES) throw new ApiError(`There can be at most ${MAX_RULES} items.`);
      writeJson(STORAGE.rules, rules);
      return { rules };
    }),
  };

  // =====================================================================
  // fetch() shim
  // =====================================================================

  const realFetch = window.fetch.bind(window);
  const jsonResponse = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  window.fetch = async function demoFetch(input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const match = url.pathname.match(/\/api\/(.+)$/);
    if (!match) return realFetch(input, init);

    // Handle the request right away, then delay only the reply. A real server
    // applies requests in the order they arrive; delaying before handling
    // would apply rapid taps in a random order, so the dashboard briefly
    // showed a stale count.
    const response = handle(match[1], init);
    await delay(120 + Math.random() * 180); // feels like a real network round trip
    return response;
  };

  function handle(route, init) {
    const method = (init.method || 'GET').toUpperCase();
    const handler = ROUTES[`${method} ${route}`];
    if (!handler) return jsonResponse({ error: 'Not found.' }, 404);

    let body = {};
    if (typeof init.body === 'string') {
      try { body = JSON.parse(init.body); } catch { return jsonResponse({ error: 'That request was not valid.' }, 400); }
    }
    try {
      return jsonResponse(handler(body || {}), 200);
    } catch (err) {
      return jsonResponse({ error: err.message || 'Something went wrong.' }, err.status || 500);
    }
  }

  // =====================================================================
  // Old links
  // =====================================================================
  // Earlier versions of this demo used hash routes. Send old bookmarks to
  // the right place: #admin → admin.html, #line / #line-rules → their section.
  const hash = location.hash.replace(/^#/, '');
  const onAdminPage = /\/admin(\.html)?$/.test(location.pathname); // "/admin" under clean-URL servers
  if (!onAdminPage && hash === 'admin') location.replace('admin.html');
  const SECTIONS = { line: 'lineCounter', 'line-rules': 'lineRules' };
  if (!onAdminPage && SECTIONS[hash]) location.replace(`#${SECTIONS[hash]}`);
})();
