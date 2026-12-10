/**
 * @file Admin dashboard script: login, live line control, and the rules editor.
 *
 * Every API path here is relative ("api/line"), so it resolves under the
 * secret admin path this page was served from. Nothing in this file knows
 * or reveals that path. The API is documented in lib/admin-router.js.
 *
 * Sections:
 *   1. Helpers (DOM, toasts, API calls, confirm dialog, busy buttons)
 *   2. Session (login / logout)
 *   3. Line control
 *   4. Urgent message and Information to Know
 *   5. GroupMe / Instagram links
 *   6. Line counter subtext
 *   7. Polling
 *   8. Line rules editor
 */
(function () {
  'use strict';

  /** How often the dashboard refreshes the count while visible and logged in. */
  const POLL_MS = 5000;

  const state = {
    isAdmin: false,
    /** Last admin line view from the server (see toAdminView in lib/line-store.js). */
    line: null,
    /** The rules as currently published, for detecting unsaved edits. */
    rules: [],
  };

  // =====================================================================
  // 1. Helpers
  // =====================================================================

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

  /** How long a toast stays up; errors stay longer so they can be read. */
  const TOAST_MS = 2500;
  const ERROR_TOAST_MS = 5000;

  /**
   * Shows a short message at the bottom of the screen. Only one shows at a
   * time (a new one replaces the old), so rapid taps can't stack a pile of
   * toasts over the controls on a phone.
   *
   * @param {string} message
   * @param {'success'|'error'} [kind]
   */
  function toast(message, kind) {
    const container = $('#toasts');
    const el = document.createElement('div');
    el.className = `toast ${kind || ''}`;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    el.textContent = message;
    container.replaceChildren(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 300);
    }, kind === 'error' ? ERROR_TOAST_MS : TOAST_MS);
  }

  /**
   * Calls the admin API. A 401 (session expired) switches to the login view.
   *
   * @param {string} path   Relative path, e.g. "api/line".
   * @param {string} [method='GET']
   * @param {object} [body] Sent as JSON.
   * @returns {Promise<any>} The parsed JSON response.
   * @throws {Error} With the server's error message on failure.
   */
  async function api(path, method, body) {
    const opts = { method: method || 'GET', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(path, opts);
    } catch {
      throw new Error('Could not reach the server. Check your connection.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== 'api/login') showLoggedOut();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  /**
   * Asks the officer to confirm an action, using an in-page <dialog>.
   *
   * This replaces window.confirm(). Browsers can silence repeated confirm()
   * pop-ups (Chrome/Edge offer "prevent this page from creating additional
   * dialogs", and some phones block them), after which confirm() returns
   * false instantly. That made End This Line silently do nothing after
   * No More Bands had been cancelled. A page-drawn dialog can't be silenced.
   *
   * @param {object} options
   * @param {string} options.title
   * @param {string} options.message   Line breaks are kept.
   * @param {string} [options.confirmLabel='OK']
   * @param {'accent'|'warning'|'danger'} [options.tone='accent'] Color of the confirm button.
   * @returns {Promise<boolean>} true only if the officer pressed the confirm button.
   */
  function confirmAction({ title, message, confirmLabel = 'OK', tone = 'accent' }) {
    const dialog = $('#confirmDialog');
    if (dialog.open) return Promise.resolve(false);
    $('#confirmTitle').textContent = title;
    $('#confirmMessage').textContent = message;
    const ok = $('#confirmOk');
    ok.textContent = confirmLabel;
    ok.className = `btn btn-${tone}`;
    dialog.returnValue = '';
    dialog.showModal();
    $('#confirmCancel').focus(); // the safe choice is the default
    return new Promise((resolve) => {
      // Fires for both buttons, the Escape key and a backdrop click.
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
    });
  }

  /**
   * Two confirmations for undoing No More Bands or Capacity Reached (the
   * user asked for both): first our in-page dialog, then the browser's own
   * confirm() pop-up.
   *
   * Browsers can silence confirm() (the bug confirmAction exists to avoid).
   * When they do, it returns false instantly, so the undo is simply refused,
   * which is the safe way to fail. A silenced pop-up returns in a few
   * milliseconds, faster than any person can click, so that's how we spot
   * it and tell the officer what to do.
   *
   * @param {{title: string, message: string, browserMessage: string}} options
   * @returns {Promise<boolean>} true only if both were confirmed.
   */
  async function confirmUndo({ title, message, browserMessage }) {
    const first = await confirmAction({ title, message, confirmLabel: 'Undo', tone: 'danger' });
    if (!first) return false;
    const shownAt = performance.now();
    const second = window.confirm(browserMessage);
    if (!second && performance.now() - shownAt < 50) {
      toast('Your browser blocked its confirmation pop-up, so nothing was changed. Close this tab, open the dashboard link again, and retry.', 'error');
    }
    return second;
  }

  // A click on the dimmed backdrop (outside the box) cancels.
  $('#confirmDialog').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.close('cancel');
  });

  /**
   * Disables a button while `task` runs, so a double tap can't send twice.
   * @template T
   * @param {HTMLButtonElement|null} button
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  async function withBusy(button, task) {
    if (button) button.disabled = true;
    try {
      return await task();
    } finally {
      if (button) button.disabled = false;
    }
  }

  // =====================================================================
  // 2. Session
  // =====================================================================

  function showLoggedOut() {
    state.isAdmin = false;
    stopPolling();
    closeRulesEditor();
    closeLinksEditor();
    closeSubtextEditor();
    $('#adminLoggedIn').classList.add('hidden');
    $('#adminLoggedOut').classList.remove('hidden');
  }

  function showLoggedIn() {
    state.isAdmin = true;
    $('#adminLoggedOut').classList.add('hidden');
    $('#adminLoggedIn').classList.remove('hidden');
    loadRules();
    startPolling();
  }

  async function refreshSession() {
    try {
      const { isAdmin } = await api('api/session');
      if (isAdmin) showLoggedIn(); else showLoggedOut();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  $('#loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const errorEl = $('#loginError');
    errorEl.classList.add('hidden');
    withBusy($('#loginForm button[type="submit"]'), async () => {
      try {
        await api('api/login', 'POST', { password: $('#adminPassword').value });
        $('#adminPassword').value = '';
        toast('Logged in.', 'success');
        showLoggedIn();
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.classList.remove('hidden');
      }
    });
  });

  $('#logoutBtn').addEventListener('click', async () => {
    try { await api('api/logout', 'POST', {}); } catch { /* logged out locally either way */ }
    showLoggedOut();
    toast('Logged out.');
  });

  // =====================================================================
  // 3. Line control
  // =====================================================================

  /** Toggles the `hidden` class: shown when `show` is true. */
  function showIf(selector, show) {
    $(selector).classList.toggle('hidden', !show);
  }

  function renderLine(line) {
    state.line = line;
    const admitted = line.active && line.mode === 'admitted';
    showIf('#lineStartCard', !line.active);
    showIf('#lineLiveControls', line.active);

    // The live display mirrors the public scoreboard, orange in arena mode.
    $('#adminLiveDisplay').classList.toggle('admitted', admitted);
    $('#adminLineCount').textContent = line.active ? line.count : '—';
    $('#adminLineLabelDisplay').textContent = line.active ? line.label : '';
    if (admitted) {
      $('#adminCountBreakdown').textContent = 'Students admitted into the arena';
    } else {
      $('#adminCountBreakdown').textContent = line.active
        ? `${line.banded} banded + ${line.afterBand} counted after the last band`
        : '';
    }
    $('#bandedNow').textContent = line.lineBanded ?? 0;
    $('#afterBandNow').textContent = line.lineAfterBand ?? 0;
    showIf('#adminBandNotice', line.active && !admitted && line.bandsOut);
    showIf('#adminCapacityNotice', admitted && line.capacityReached);

    // Only the controls for the current mode are shown.
    showIf('#lineModeControls', !admitted);
    showIf('#noMoreBandsBtn', !admitted);
    showIf('#admittedModeControls', admitted);
    showIf('#capacityReachedBtn', admitted);
    setUndoableFlag('#noMoreBandsBtn', line.bandsOut, 'No More Bands', 'Undo No More Bands');
    setUndoableFlag('#capacityReachedBtn', line.capacityReached, 'Capacity Reached', 'Undo Capacity Reached');
    $('#modeSwitchBtn').textContent = admitted ? 'Back to Line Count' : 'Switch to Arena Count';
    // The posted messages come with every line response (one poll, not three).
    urgentBoard.render(line.announcement || null);
    infoBoard.render(line.info || null);
  }

  /**
   * A flag button (No More Bands / Capacity Reached) turns into its own undo
   * button once the flag is set: navy instead of amber, so it doesn't look
   * like the original action.
   */
  function setUndoableFlag(selector, isSet, label, undoLabel) {
    const btn = $(selector);
    btn.textContent = isSet ? undoLabel : label;
    btn.classList.toggle('btn-warning', !isSet);
    btn.classList.toggle('adjust-btn', isSet);
  }

  // Responses can arrive out of order (a slow poll finishing after a
  // button press). Each line request gets a number, and an older response
  // never overwrites a newer one, so the count can't jump backwards.
  let lineRequestSeq = 0;
  let lineRenderedSeq = 0;

  /**
   * After a change made outside lineRequest (posting the urgent message),
   * ignore any line poll already in flight: it was answered before the
   * change and would briefly show the old state.
   */
  function skipInFlightLineRequests() {
    lineRenderedSeq = ++lineRequestSeq;
  }

  /**
   * Sends a line request and renders the result if it's still the newest.
   * @returns {Promise<boolean>} Whether the request succeeded.
   */
  async function lineRequest(path, method, body) {
    const seq = ++lineRequestSeq;
    const line = await api(path, method, body);
    if (seq > lineRenderedSeq) {
      lineRenderedSeq = seq;
      renderLine(line);
    }
    return true;
  }

  /**
   * Runs an officer action on the line: disables its button meanwhile,
   * then shows a success or error toast.
   */
  function lineAction(button, path, method, body, successMessage) {
    return withBusy(button, async () => {
      try {
        await lineRequest(path, method, body);
        if (successMessage) toast(successMessage, 'success');
        return true;
      } catch (err) {
        toast(err.message, 'error');
        return false;
      }
    });
  }

  async function loadLine() {
    if (!state.isAdmin) return;
    try {
      await lineRequest('api/line');
    } catch { /* a 401 switches to login; anything else, the next poll retries */ }
  }

  $('#lineStartForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const started = await lineAction(e.submitter || $('#lineStartForm button'), 'api/line/start', 'POST', {
      label: $('#lineLabelInput').value,
    }, 'Line started.');
    if (started) $('#lineLabelInput').value = '';
  });

  /**
   * One of the two typed line numbers. Type it and press Set (or Enter).
   * Like the arena count, a number field needs no confirmation.
   */
  function countForm(formSel, inputSel, path, field, successMessage) {
    $(formSel).addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $(inputSel);
      if (input.value.trim() === '') { toast('Enter a number first.', 'error'); return; }
      const saved = await lineAction(e.submitter || $(`${formSel} button`), path, 'PUT', { [field]: input.value }, successMessage);
      if (saved) input.value = '';
    });
  }

  countForm('#bandedSetForm', '#bandedSetInput', 'api/line/banded', 'banded', 'Banded count updated.');
  countForm('#afterBandSetForm', '#afterBandSetInput', 'api/line/after-band', 'afterBand', 'Count after the last band updated.');

  // No More Bands, or its undo once set (see setUndoableFlag in renderLine).
  $('#noMoreBandsBtn').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    if (state.line?.bandsOut) {
      const confirmed = await confirmUndo({
        title: 'Undo "No More Bands"?',
        message: 'Students will stop seeing "All wristbands have been handed out". Do this if it was marked by mistake, or if extra bands came in and you are handing them out.',
        browserMessage: 'Are you sure? This removes "All wristbands have been handed out" from the public site.',
      });
      if (confirmed) lineAction(button, 'api/line/no-more-bands', 'DELETE', {}, 'Undone: bands are available again.');
      return;
    }
    const confirmed = await confirmAction({
      title: 'No more bands?',
      message: 'Everyone checking the line will see "All wristbands have been handed out". Only do this once every band has actually been handed out. If extra bands come in later, you can undo it.',
      confirmLabel: 'No More Bands',
      tone: 'warning',
    });
    if (confirmed) lineAction(button, 'api/line/no-more-bands', 'POST', {}, 'Marked: all wristbands handed out.');
  });

  // ----- Arena count (doors open) -----

  // Switches the public counter between the line count and the arena
  // count. Both directions ask first: it changes what every student sees.
  $('#modeSwitchBtn').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    const toAdmitted = state.line?.mode !== 'admitted';
    const confirmed = await confirmAction(toAdmitted
      ? {
        title: 'Switch to the arena count?',
        message: 'The public counter will turn orange and show how many students have been admitted into the arena, instead of how many are in line.\n\nYou\'ll type the admitted number in yourself.',
        confirmLabel: 'Switch',
      }
      : {
        title: 'Back to the line count?',
        message: 'The public counter will go back to showing how many people are in line.',
        confirmLabel: 'Switch Back',
      });
    if (!confirmed) return;
    lineAction(button, 'api/line/mode', 'POST', { mode: toAdmitted ? 'admitted' : 'line' },
      toAdmitted ? 'Now showing the arena count.' : 'Now showing the line count.');
  });

  // The admitted count is typed in only (no +/− buttons), and needs no
  // confirmation: it's a number field, not a button that could be misclicked.
  $('#admittedSetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#admittedSetInput');
    if (input.value.trim() === '') { toast('Enter a number first.', 'error'); return; }
    const saved = await lineAction(e.submitter || $('#admittedSetForm button'), 'api/line/admitted', 'PUT', { admitted: input.value }, 'Admitted count updated.');
    if (saved) input.value = '';
  });

  // Capacity Reached, or its undo once set.
  $('#capacityReachedBtn').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    if (state.line?.capacityReached) {
      const confirmed = await confirmUndo({
        title: 'Undo "Capacity Reached"?',
        message: 'Students will stop seeing "Capacity reached: no more seats". Only do this if it was marked by mistake or seats opened back up.',
        browserMessage: 'Are you sure? This removes "Capacity reached" from the public site.',
      });
      if (confirmed) lineAction(button, 'api/line/capacity-reached', 'DELETE', {}, 'Undone: capacity no longer marked as reached.');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Capacity reached?',
      message: 'Everyone checking the site will see that the arena is full and there are no more seats. Only do this once seating has actually run out.',
      confirmLabel: 'Capacity Reached',
      tone: 'warning',
    });
    if (confirmed) lineAction(button, 'api/line/capacity-reached', 'POST', {}, 'Marked: capacity reached.');
  });

  $('#stopLineBtn').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    const label = state.line?.label || 'this line';
    const confirmed = await confirmAction({
      title: `End ${label}?`,
      message: 'Students will see the line as closed, and any Urgent Message or Information to Know is taken down. This cannot be undone.',
      confirmLabel: 'End This Line',
      tone: 'danger',
    });
    if (confirmed) lineAction(button, 'api/line/stop', 'POST', {}, 'Line ended.');
  });

  // =====================================================================
  // 4. Urgent message and Information to Know
  // =====================================================================
  // Two message boxes that work the same way. One message each at a time.
  // Posting while one is up replaces it (the home page then says "Updated"
  // with the new time); Take Down removes it and the box disappears.
  //   - Urgent message: red, for things everyone must see right now.
  //   - Information to Know: blue, for everyday details ("Banding will
  //     begin at 6:00 AM", "Final line check is at 9:30 PM").

  /** "Oct 28, 10:30 PM" */
  function formatStamp(iso) {
    return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  /**
   * Wires up one message box on the dashboard.
   *
   * @param {object} opts
   * @param {string} opts.prefix   Element id prefix (e.g. "announcement" → #announcementForm).
   * @param {string} opts.path     API path ("api/announcement"); the response key is its last part.
   * @param {'danger'|'accent'} opts.tone  Confirm button color.
   * @param {object} opts.text     Wording for labels, dialogs and toasts.
   * @returns {{render: (message: object|null) => void}}
   */
  function messageBoard({ prefix, path, tone, text }) {
    const key = path.split('/').pop();
    const el = (suffix) => $(`#${prefix}${suffix}`);
    /** The message as currently posted, or null. */
    let current = null;
    /** What was last put in the text box from the server, to spot officer edits. */
    let prefill = '';

    const updateCount = () => { el('Count').textContent = el('Input').value.length; };

    function render(message) {
      const previous = current;
      current = message;
      const live = Boolean(message);
      showIf(`#${prefix}Live`, live);
      showIf(`#${prefix}RemoveBtn`, live);
      el('PostBtn').textContent = live ? text.updateLabel : text.postLabel;
      el('InputLabel').textContent = live ? text.editLabel : text.newLabel;
      if (live) {
        el('LiveText').textContent = message.message;
        el('LiveTime').textContent = message.updatedAt !== message.postedAt
          ? `Updated ${formatStamp(message.updatedAt)}`
          : `Posted ${formatStamp(message.postedAt)}`;
      }
      // Load the live message into the box for editing, unless the officer
      // has already started typing something else.
      const input = el('Input');
      if (previous?.updatedAt !== message?.updatedAt && input.value === prefill) {
        prefill = live ? message.message : '';
        input.value = prefill;
        updateCount();
      }
    }

    el('Input').addEventListener('input', updateCount);

    el('Form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = el('PostBtn');
      const message = el('Input').value.trim();
      if (!message) { toast('Type a message first.', 'error'); return; }
      const updating = Boolean(current);
      if (updating && message === current.message) { toast('No changes to post.'); return; }
      const confirmed = await confirmAction(updating
        ? { title: text.updateTitle, message: `${text.updateBody}\n\n${message}`, confirmLabel: 'Update', tone }
        : { title: text.postTitle, message: `${text.postBody}\n\n${message}`, confirmLabel: 'Post', tone });
      if (!confirmed) return;
      await withBusy(button, async () => {
        try {
          const posted = (await api(path, 'PUT', { message }))[key];
          // The box now matches what's live, so later polls may refresh it.
          prefill = el('Input').value = posted.message;
          updateCount();
          skipInFlightLineRequests();
          render(posted);
          toast(updating ? text.updatedToast : text.postedToast, 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    el('RemoveBtn').addEventListener('click', async (e) => {
      const button = e.currentTarget;
      const confirmed = await confirmAction({ title: text.removeTitle, message: text.removeBody, confirmLabel: 'Take Down', tone });
      if (!confirmed) return;
      await withBusy(button, async () => {
        try {
          await api(path, 'DELETE', {});
          skipInFlightLineRequests();
          render(null);
          toast(text.removedToast, 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    return { render };
  }

  const urgentBoard = messageBoard({
    prefix: 'announcement',
    path: 'api/announcement',
    tone: 'danger',
    text: {
      postLabel: 'Post Message', updateLabel: 'Update Message',
      newLabel: 'New message', editLabel: 'Edit the message',
      postTitle: 'Post this urgent message?',
      postBody: 'It will show in red at the top of the home page for everyone, with the time it was posted:',
      updateTitle: 'Update the urgent message?',
      updateBody: 'Everyone on the site will see the new wording, marked with the time it was updated:',
      removeTitle: 'Take down the urgent message?',
      removeBody: 'It will disappear from the home page, which goes back to normal.',
      postedToast: 'Message posted.', updatedToast: 'Message updated.', removedToast: 'Message taken down.',
    },
  });

  const infoBoard = messageBoard({
    prefix: 'info',
    path: 'api/info',
    tone: 'accent',
    text: {
      postLabel: 'Post Information', updateLabel: 'Update Information',
      newLabel: 'New information', editLabel: 'Edit the information',
      postTitle: 'Post this information?',
      postBody: 'It will show in the blue "Information to Know" box near the top of the home page for everyone, with the time it was posted:',
      updateTitle: 'Update the information?',
      updateBody: 'Everyone on the site will see the new wording, marked with the time it was updated:',
      removeTitle: 'Take down the information?',
      removeBody: 'The "Information to Know" box will disappear from the home page.',
      postedToast: 'Information posted.', updatedToast: 'Information updated.', removedToast: 'Information taken down.',
    },
  });

  // =====================================================================
  // 5. GroupMe / Instagram links
  // =====================================================================

  // Edited in their own view (like the rules), opened from "Edit Links".

  /** The links as currently published, for detecting unsaved edits. */
  let savedLinks = null;

  function editorLinks() {
    return { groupme: $('#groupmeInput').value.trim(), instagram: $('#instagramInput').value.trim() };
  }

  function hasUnsavedLinkChanges() {
    return JSON.stringify(editorLinks()) !== JSON.stringify(savedLinks);
  }

  async function openLinksEditor() {
    try {
      savedLinks = await api('/api/links');
    } catch {
      toast('Could not load the current links. Try again.', 'error');
      return;
    }
    $('#groupmeInput').value = savedLinks.groupme;
    $('#instagramInput').value = savedLinks.instagram;
    $('#adminMain').classList.add('hidden');
    $('#linksEditor').classList.remove('hidden');
    window.scrollTo(0, 0);
  }

  function closeLinksEditor() {
    $('#linksEditor').classList.add('hidden');
    $('#adminMain').classList.remove('hidden');
  }

  $('#editLinksBtn').addEventListener('click', async () => {
    const confirmed = await confirmAction({
      title: 'Edit the links?',
      message: 'You\'ll be able to change where the home page\'s GroupMe and Instagram buttons go.',
      confirmLabel: 'Open Editor',
    });
    if (confirmed) openLinksEditor();
  });

  $('#cancelLinksBtn').addEventListener('click', async () => {
    if (hasUnsavedLinkChanges()) {
      const discard = await confirmAction({
        title: 'Discard your changes?',
        message: 'The links will stay exactly as they are now.',
        confirmLabel: 'Discard',
        tone: 'danger',
      });
      if (!discard) return;
    }
    closeLinksEditor();
  });

  $('#linksForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('#saveLinksBtn');
    if (!hasUnsavedLinkChanges()) { toast('No changes to save.'); closeLinksEditor(); return; }
    const confirmed = await confirmAction({
      title: 'Save these links?',
      message: 'The home page\'s GroupMe and Instagram buttons will go to these addresses for everyone. A blank link hides its button.',
      confirmLabel: 'Save',
    });
    if (!confirmed) return;
    await withBusy(button, async () => {
      try {
        savedLinks = await api('api/links', 'PUT', editorLinks());
        closeLinksEditor();
        toast('Links saved.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  // =====================================================================
  // 6. Line counter subtext
  // =====================================================================
  // The note under the public counter. Works exactly like the line rules:
  // the dashboard only has a button, which (after a warning) opens a
  // separate editor view; saving asks again before publishing.

  /** The subtext as currently published, for detecting unsaved edits. */
  let savedSubtext = '';

  async function loadSubtext() {
    try {
      // Public endpoint, never served stale (no-cache), so this always
      // reflects another officer's latest save.
      savedSubtext = (await api('/api/subtext')).subtext;
      return true;
    } catch {
      return false;
    }
  }

  /** The editor's text, tidied the same way the server tidies it. */
  function editorSubtext() {
    return $('#subtextInput').value.replace(/\s+/g, ' ').trim();
  }

  function updateSubtextCount() {
    $('#subtextCount').textContent = $('#subtextInput').value.length;
  }

  async function openSubtextEditor() {
    if (!await loadSubtext()) {
      toast('Could not load the current subtext. Try again.', 'error');
      return;
    }
    $('#subtextInput').value = savedSubtext;
    updateSubtextCount();
    $('#adminMain').classList.add('hidden');
    $('#subtextEditor').classList.remove('hidden');
    window.scrollTo(0, 0);
  }

  function closeSubtextEditor() {
    $('#subtextEditor').classList.add('hidden');
    $('#adminMain').classList.remove('hidden');
  }

  $('#subtextInput').addEventListener('input', updateSubtextCount);

  $('#editSubtextBtn').addEventListener('click', async () => {
    const confirmed = await confirmAction({
      title: 'Edit the line counter subtext?',
      message: 'You\'ll be able to change the official note shown under the line counter on the home page.',
      confirmLabel: 'Open Editor',
    });
    if (confirmed) openSubtextEditor();
  });

  $('#cancelSubtextBtn').addEventListener('click', async () => {
    if (editorSubtext() !== savedSubtext) {
      const discard = await confirmAction({
        title: 'Discard your changes?',
        message: 'The line counter subtext will stay exactly as it is now.',
        confirmLabel: 'Discard',
        tone: 'danger',
      });
      if (!discard) return;
    }
    closeSubtextEditor();
  });

  $('#subtextForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const subtext = editorSubtext();
    if (subtext === savedSubtext) { toast('No changes to save.'); closeSubtextEditor(); return; }
    const confirmed = await confirmAction({
      title: 'Publish as the official subtext?',
      message: subtext
        ? 'Exactly what you typed will replace the current note under the line counter for everyone.\n\nDouble-check spelling and wording first.'
        : 'The box is blank, so the note under the line counter will be hidden for everyone.\n\nDouble-check that this is what you want.',
      confirmLabel: 'Publish',
    });
    if (!confirmed) return;
    await withBusy($('#saveSubtextBtn'), async () => {
      try {
        savedSubtext = (await api('api/subtext', 'PUT', { subtext })).subtext;
        closeSubtextEditor();
        toast('Line counter subtext updated.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  // =====================================================================
  // 7. Polling (only while logged in and the tab is visible)
  // =====================================================================
  let pollTimer = null;

  function startPolling() {
    if (pollTimer || !state.isAdmin || document.hidden) return;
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

  // =====================================================================
  // 8. Line rules editor
  // =====================================================================

  async function loadRules() {
    try {
      // The public endpoint is never served stale from cache (Cache-Control:
      // no-cache), so this always reflects another officer's latest save.
      const res = await fetch('/api/rules');
      if (!res.ok) throw new Error();
      state.rules = (await res.json()).rules;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Creates an element with a class and optional text.
   * @param {string} tag
   * @param {string} className
   * @param {string} [text]
   */
  function createEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /** What each rules item can be, as named in the editor. */
  const RULE_TYPES = [
    ['heading', 'Heading'],
    ['text', 'Paragraph'],
    ['rule', 'Rule'],
  ];

  /** Older saved rules were plain strings; treat those as rules. */
  function asRuleItem(item) {
    return typeof item === 'string' ? { type: 'rule', text: item } : item;
  }

  /**
   * Builds one editable row from DOM calls (never an HTML string: the
   * site's Content-Security-Policy makes browsers refuse innerHTML). The
   * text goes in via .value.
   * @param {{type: string, text: string}} item
   */
  function ruleEditorItem(item) {
    const tool = (action, label, extraClass) => {
      const button = createEl('button', `rule-tool${extraClass ? ` ${extraClass}` : ''}`, label);
      button.type = 'button';
      button.dataset.action = action;
      return button;
    };
    const tools = createEl('div', 'rule-edit-tools');
    tools.append(tool('up', '↑ Up'), tool('down', '↓ Down'), tool('remove', 'Remove', 'rule-tool-remove'));
    const select = createEl('select', 'rule-type');
    for (const [value, label] of RULE_TYPES) {
      const option = createEl('option', '', label);
      option.value = value;
      select.append(option);
    }
    select.value = item.type;
    const start = createEl('div', 'rule-edit-start');
    start.append(createEl('span', 'rule-edit-num'), select);
    const head = createEl('div', 'rule-edit-head');
    head.append(start, tools);
    const textarea = createEl('textarea');
    textarea.rows = item.type === 'heading' ? 1 : 3;
    textarea.maxLength = 1200;
    textarea.value = item.text;
    const li = createEl('li', 'rule-edit-item');
    li.append(head, textarea);
    return li;
  }

  /** Numbers the rows, labels them by type, and disables Up on the first / Down on the last. */
  function refreshRuleEditor() {
    const items = $all('.rule-edit-item', $('#rulesEditorList'));
    items.forEach((li, i) => {
      const type = li.querySelector('.rule-type').value;
      li.classList.toggle('is-heading', type === 'heading');
      li.querySelector('.rule-edit-num').textContent = `${i + 1}.`;
      const name = RULE_TYPES.find(([value]) => value === type)[1];
      li.querySelector('textarea').setAttribute('aria-label', `Item ${i + 1}: ${name}`);
      li.querySelector('.rule-type').setAttribute('aria-label', `Item ${i + 1} type`);
      li.querySelector('[data-action="up"]').disabled = i === 0;
      li.querySelector('[data-action="down"]').disabled = i === items.length - 1;
    });
  }

  /** The editor's items, tidied the same way the server tidies them. */
  function editorRules() {
    return $all('#rulesEditorList .rule-edit-item')
      .map((li) => ({
        type: li.querySelector('.rule-type').value,
        text: li.querySelector('textarea').value.replace(/\s+/g, ' ').trim(),
      }))
      .filter((item) => item.text);
  }

  function hasUnsavedRuleChanges() {
    return JSON.stringify(editorRules()) !== JSON.stringify(state.rules);
  }

  async function openRulesEditor() {
    if (!await loadRules()) {
      toast('Could not load the current rules. Try again.', 'error');
      return;
    }
    state.rules = state.rules.map(asRuleItem);
    $('#rulesEditorList').replaceChildren(...state.rules.map(ruleEditorItem));
    refreshRuleEditor();
    $('#adminMain').classList.add('hidden');
    $('#rulesEditor').classList.remove('hidden');
    // Sized only once visible: a hidden box has no height to measure.
    $all('#rulesEditorList textarea').forEach(fitToText);
    window.scrollTo(0, 0);
  }

  /**
   * Grows (or shrinks) a rules box to show all of its text, so long rules
   * and headings are never cut off or hidden behind a scrollbar.
   * @param {HTMLTextAreaElement} textarea
   */
  function fitToText(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight + 4}px`; // + border
  }

  function closeRulesEditor() {
    $('#rulesEditor').classList.add('hidden');
    $('#adminMain').classList.remove('hidden');
    $('#rulesEditorList').replaceChildren();
  }

  $('#editRulesBtn').addEventListener('click', async () => {
    const confirmed = await confirmAction({
      title: 'Edit the line rules?',
      message: 'You\'ll be able to change the official line rules shown on the home page.',
      confirmLabel: 'Open Editor',
    });
    if (confirmed) openRulesEditor();
  });

  $('#rulesEditorList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const li = btn.closest('.rule-edit-item');
    if (btn.dataset.action === 'up' && li.previousElementSibling) li.parentNode.insertBefore(li, li.previousElementSibling);
    if (btn.dataset.action === 'down' && li.nextElementSibling) li.parentNode.insertBefore(li.nextElementSibling, li);
    if (btn.dataset.action === 'remove') li.remove();
    refreshRuleEditor();
  });

  $('#rulesEditorList').addEventListener('change', (e) => {
    if (!e.target.matches('.rule-type')) return;
    const textarea = e.target.closest('.rule-edit-item').querySelector('textarea');
    textarea.rows = e.target.value === 'heading' ? 1 : 3;
    refreshRuleEditor();
    fitToText(textarea);
  });

  $('#rulesEditorList').addEventListener('input', (e) => {
    if (e.target.matches('textarea')) fitToText(e.target);
  });

  function addRuleItem(type) {
    const li = ruleEditorItem({ type, text: '' });
    $('#rulesEditorList').appendChild(li);
    refreshRuleEditor();
    li.querySelector('textarea').focus();
  }

  $('#addRuleBtn').addEventListener('click', () => addRuleItem('rule'));
  $('#addHeadingBtn').addEventListener('click', () => addRuleItem('heading'));

  $('#cancelRulesBtn').addEventListener('click', async () => {
    if (hasUnsavedRuleChanges()) {
      const discard = await confirmAction({
        title: 'Discard your changes?',
        message: 'The line rules will stay exactly as they are now.',
        confirmLabel: 'Discard',
        tone: 'danger',
      });
      if (!discard) return;
    }
    closeRulesEditor();
  });

  $('#saveRulesBtn').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    const rules = editorRules();
    if (!rules.some((r) => r.type === 'rule')) { toast('Add at least one rule before saving.', 'error'); return; }
    if (!hasUnsavedRuleChanges()) { toast('No changes to save.'); closeRulesEditor(); return; }
    const count = rules.filter((r) => r.type === 'rule').length;
    const confirmed = await confirmAction({
      title: 'Publish as the official rules?',
      message: `Exactly what you typed (${count} rule${count === 1 ? '' : 's'}, ${rules.length} items in all) will replace the current rules on the home page for everyone.\n\nDouble-check spelling and wording first.`,
      confirmLabel: 'Publish',
    });
    if (!confirmed) return;
    await withBusy(button, async () => {
      try {
        const saved = await api('api/rules', 'PUT', { rules });
        state.rules = saved.rules;
        closeRulesEditor();
        toast('Line rules updated.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  refreshSession();
})();
