/* ==========================================================================
   FocusFlow — app logic
   Plain ES modules. No build step, no backend, no API keys.
   State is stored in localStorage under one key.
   ========================================================================== */

const STORAGE_KEY = 'focusflow.v1';
const LONG_BREAK_EVERY = 4;
const TICK_MS = 200;
const RING_RADIUS = 142;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const DEFAULT_TITLE = 'FocusFlow — Focus timer, tasks & daily stats';

const MODES = {
  focus: { label: 'Focus', name: 'Focus session', duration: 25 * 60 * 1000 },
  shortBreak: { label: 'Short break', name: 'Short break', duration: 5 * 60 * 1000 },
  longBreak: { label: 'Long break', name: 'Long break', duration: 15 * 60 * 1000 }
};
const MODE_ORDER = ['focus', 'shortBreak', 'longBreak'];

const els = {};

let state;
let storageBlocked = false;
let tickHandle = null;
let toastTimer = null;
let toastCleanupTimer = null;
let invalidTimer = null;
let renderedDay = null;
let audioCtx = null;

/* --------------------------------------------------------------------------
   Small helpers
   -------------------------------------------------------------------------- */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function finiteNumber(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function uid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getDayKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isDayKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function localNoon(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
}

function createIcon(name, className = 'icon') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function createElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* --------------------------------------------------------------------------
   State + storage
   -------------------------------------------------------------------------- */

function createInitialState() {
  return {
    version: 1,
    tasks: [],
    activeTaskId: null,
    history: [],
    timer: {
      mode: 'focus',
      running: false,
      remainingMs: MODES.focus.duration,
      endAt: null,
      cycleProgress: 0
    },
    preferences: { sound: true }
  };
}

function sanitizeState(raw) {
  const fresh = createInitialState();
  if (!raw || typeof raw !== 'object') return fresh;

  const tasks = [];
  const seenIds = new Set();
  if (Array.isArray(raw.tasks)) {
    for (const item of raw.tasks) {
      if (!item || typeof item !== 'object') continue;
      const title = typeof item.title === 'string' ? item.title.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
      if (!title) continue;
      let id = typeof item.id === 'string' && item.id ? item.id : uid();
      if (seenIds.has(id)) id = uid();
      seenIds.add(id);
      tasks.push({
        id,
        title,
        done: Boolean(item.done),
        sessions: Math.max(0, Math.floor(finiteNumber(item.sessions, 0))),
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
        completedAt: item.done && typeof item.completedAt === 'string' ? item.completedAt : null
      });
    }
  }

  const activeTaskId = tasks.some((task) => task.id === raw.activeTaskId && !task.done)
    ? raw.activeTaskId
    : null;

  const history = [];
  if (Array.isArray(raw.history)) {
    for (const entry of raw.history) {
      if (!entry || typeof entry !== 'object') continue;
      const completed = new Date(entry.completedAt);
      if (Number.isNaN(completed.getTime())) continue;
      const minutes = Math.round(finiteNumber(entry.minutes, 25));
      if (minutes <= 0) continue;
      history.push({
        id: typeof entry.id === 'string' && entry.id ? entry.id : uid(),
        minutes,
        completedAt: completed.toISOString(),
        day: isDayKey(entry.day) ? entry.day : getDayKey(completed),
        taskId: typeof entry.taskId === 'string' ? entry.taskId : null
      });
    }
  }

  const rawTimer = raw.timer && typeof raw.timer === 'object' ? raw.timer : {};
  const mode = MODE_ORDER.includes(rawTimer.mode) ? rawTimer.mode : 'focus';
  const duration = MODES[mode].duration;
  let remainingMs = finiteNumber(rawTimer.remainingMs, duration);
  const running = Boolean(rawTimer.running) && finiteNumber(rawTimer.endAt, 0) > 0;
  let endAt = running ? finiteNumber(rawTimer.endAt, 0) : null;
  const now = Date.now();

  if (running) {
    const left = endAt - now;
    if (left <= 0) {
      // Expired while the page was closed. Keep running=true so init() can
      // finish the session exactly once and record it.
      remainingMs = 0;
    } else {
      remainingMs = clamp(left, 0, duration);
      endAt = Math.min(endAt, now + duration);
    }
  } else {
    remainingMs = clamp(remainingMs, 0, duration);
    if (remainingMs <= 0) remainingMs = duration;
  }

  const cycleProgress = clamp(Math.floor(finiteNumber(rawTimer.cycleProgress, 0)), 0, LONG_BREAK_EVERY);
  const sound = !(raw.preferences && raw.preferences.sound === false);

  return {
    version: 1,
    tasks,
    activeTaskId,
    history,
    timer: { mode, running, remainingMs, endAt, cycleProgress },
    preferences: { sound }
  };
}

function loadState() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return createInitialState();
    return sanitizeState(JSON.parse(stored));
  } catch {
    // Covers blocked storage and corrupt JSON.
    try {
      localStorage.setItem(`${STORAGE_KEY}.check`, '1');
      localStorage.removeItem(`${STORAGE_KEY}.check`);
    } catch {
      storageBlocked = true;
    }
    return createInitialState();
  }
}

/* --------------------------------------------------------------------------
   Android shell bridge (optional — the web app works without it)
   -------------------------------------------------------------------------- */

function nativeBridge() {
  return typeof window !== 'undefined' && window.FocusFlowAndroid ? window.FocusFlowAndroid : null;
}

function syncNativeTimer() {
  const bridge = nativeBridge();
  if (!bridge) return;
  try {
    bridge.syncTimer(
      Boolean(state.timer.running),
      state.timer.endAt ? Number(state.timer.endAt) : 0,
      String(state.timer.mode),
      Boolean(state.preferences.sound),
      Number(state.timer.cycleProgress) || 0
    );
  } catch {
    // The web app never depends on the native shell.
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showStorageWarning();
  }
  syncNativeTimer();
}

function showStorageWarning() {
  storageBlocked = true;
  els.saveState.classList.add('is-warning');
  els.saveStateText.textContent = 'Not saved';
  els.saveState.title = 'This browser blocked local storage. Your progress will be lost when you close this tab.';
}

/* --------------------------------------------------------------------------
   Sound
   -------------------------------------------------------------------------- */

function getAudioContext() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new AudioCtor();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

function unlockAudio() {
  if (!state.preferences.sound) return;
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function playChime(isFocusComplete) {
  if (!state.preferences.sound) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  const notes = isFocusComplete ? [523.25, 659.25, 783.99] : [783.99, 659.25, 523.25];
  const startAt = ctx.currentTime + 0.06;

  notes.forEach((freq, index) => {
    try {
      const at = startAt + index * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.14, at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.55);
    } catch {
      // Sound is a nice-to-have. Never let it break the timer.
    }
  });
}

function renderSoundToggle() {
  const on = state.preferences.sound;
  els.soundToggle.setAttribute('aria-pressed', String(on));
  els.soundToggle.title = on ? 'Sound on. Click to mute.' : 'Sound off. Click to unmute.';
  els.soundIcon.setAttribute('href', on ? '#i-volume' : '#i-volume-off');
  els.soundToggle.classList.toggle('is-muted', !on);
}

function toggleSound() {
  state.preferences.sound = !state.preferences.sound;
  if (state.preferences.sound) unlockAudio();
  persist();
  renderSoundToggle();
}

/* --------------------------------------------------------------------------
   Toast
   -------------------------------------------------------------------------- */

function showToast(message, tone = 'focus') {
  clearTimeout(toastTimer);
  clearTimeout(toastCleanupTimer);
  els.toastRegion.replaceChildren();

  const toast = createElement('div', 'toast');
  toast.dataset.tone = tone;
  toast.append(createIcon(tone === 'focus' ? 'sparkle' : 'timer'));
  toast.append(createElement('span', '', message));
  els.toastRegion.append(toast);

  requestAnimationFrame(() => toast.classList.add('is-visible'));
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
    toastCleanupTimer = setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, 300);
  }, 4500);
}

/* --------------------------------------------------------------------------
   Timer
   -------------------------------------------------------------------------- */

function startTicker() {
  if (tickHandle === null) tickHandle = window.setInterval(tick, TICK_MS);
}

function stopTicker() {
  if (tickHandle !== null) {
    clearInterval(tickHandle);
    tickHandle = null;
  }
}

function syncTicker() {
  if (state.timer.running) startTicker();
  else stopTicker();
}

function isFreshTimer() {
  return state.timer.remainingMs >= MODES[state.timer.mode].duration;
}

function formatClock(remainingMs) {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function renderTimerState() {
  const timer = state.timer;
  const mode = MODES[timer.mode];
  const fresh = isFreshTimer();

  for (const button of els.modeBtns) {
    const active = button.dataset.mode === timer.mode;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  }

  els.ringWrap.dataset.mode = timer.mode;
  els.ringWrap.dataset.running = String(timer.running);
  els.ringWrap.dataset.status = timer.running ? 'running' : fresh ? 'ready' : 'paused';

  els.ringMode.textContent = mode.name;
  if (timer.running) {
    els.ringState.textContent = timer.mode === 'focus' ? 'In focus' : 'Recharging';
  } else {
    els.ringState.textContent = fresh ? 'Ready when you are' : 'Paused';
  }

  if (timer.running) {
    els.startLabel.textContent = 'Pause';
    els.startIcon.setAttribute('href', '#i-pause');
  } else {
    const resuming = !fresh;
    const isFocus = timer.mode === 'focus';
    els.startLabel.textContent = resuming
      ? (isFocus ? 'Resume focus' : 'Resume break')
      : (isFocus ? 'Start focus' : 'Start break');
    els.startIcon.setAttribute('href', '#i-play');
  }

  const dots = Array.from(els.cycleDots.children);
  dots.forEach((dot, index) => dot.classList.toggle('is-filled', index < timer.cycleProgress));

  if (timer.cycleProgress >= LONG_BREAK_EVERY) {
    els.cycleLabel.textContent = 'Long break unlocked';
  } else {
    const left = LONG_BREAK_EVERY - timer.cycleProgress;
    els.cycleLabel.textContent = `Long break in ${left} session${left === 1 ? '' : 's'}`;
  }
}

function updateTimeUI({ immediate = false } = {}) {
  const timer = state.timer;
  const mode = MODES[timer.mode];
  const remaining = clamp(timer.remainingMs, 0, mode.duration);
  const totalSeconds = Math.max(0, Math.ceil(remaining / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const clock = formatClock(remaining);

  els.timeDisplay.textContent = clock;
  els.timeDisplay.setAttribute(
    'aria-label',
    `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ${seconds} ${seconds === 1 ? 'second' : 'seconds'} remaining`
  );

  const offset = RING_CIRCUMFERENCE * (1 - remaining / mode.duration);
  if (immediate) {
    els.ringProgress.style.transition = 'none';
    els.ringProgress.style.strokeDashoffset = String(offset);
    // Force the style change to apply before restoring the transition.
    void els.ringProgress.getBoundingClientRect();
    els.ringProgress.style.transition = '';
  } else {
    els.ringProgress.style.strokeDashoffset = String(offset);
  }

  if (timer.running) {
    document.title = `${clock} · ${mode.name} · FocusFlow`;
  } else if (remaining < mode.duration) {
    document.title = `${clock} paused · FocusFlow`;
  } else {
    document.title = DEFAULT_TITLE;
  }
}

function selectMode(mode) {
  if (!MODES[mode] || state.timer.mode === mode) return;
  const timer = state.timer;

  // Leaving a long break starts a new cycle.
  if (timer.mode === 'longBreak') timer.cycleProgress = 0;

  timer.mode = mode;
  timer.running = false;
  timer.endAt = null;
  timer.remainingMs = MODES[mode].duration;

  stopTicker();
  persist();
  renderTimerState();
  updateTimeUI({ immediate: true });
}

function toggleTimer() {
  const timer = state.timer;
  const now = Date.now();

  if (timer.running) {
    const left = timer.endAt - now;
    if (left <= 0) {
      timer.remainingMs = 0;
      finishSession();
      return;
    }
    timer.remainingMs = left;
    timer.running = false;
    timer.endAt = null;
    stopTicker();
  } else {
    if (timer.remainingMs <= 0) timer.remainingMs = MODES[timer.mode].duration;
    unlockAudio();
    timer.endAt = now + timer.remainingMs;
    timer.running = true;
    startTicker();
  }

  persist();
  renderTimerState();
  updateTimeUI();
}

function resetTimer() {
  const timer = state.timer;
  timer.running = false;
  timer.endAt = null;
  timer.remainingMs = MODES[timer.mode].duration;

  stopTicker();
  persist();
  renderTimerState();
  updateTimeUI({ immediate: true });
}

function tick() {
  refreshDayRollover();
  if (!state.timer.running) {
    stopTicker();
    return;
  }

  const remaining = state.timer.endAt - Date.now();
  if (remaining <= 0) {
    state.timer.remainingMs = 0;
    finishSession();
    return;
  }

  state.timer.remainingMs = remaining;
  updateTimeUI();
}

function finishSession({ silent = false, fromReload = false } = {}) {
  const timer = state.timer;
  const finishedMode = timer.mode;
  const now = new Date();
  let message;
  let tone = 'focus';

  refreshDayRollover();

  if (finishedMode === 'focus') {
    const activeTask = state.tasks.find((task) => task.id === state.activeTaskId && !task.done) || null;
    if (activeTask) activeTask.sessions += 1;

    state.history.push({
      id: uid(),
      minutes: Math.round(MODES.focus.duration / 60000),
      completedAt: now.toISOString(),
      day: getDayKey(now),
      taskId: activeTask ? activeTask.id : null
    });

    timer.cycleProgress = Math.min(LONG_BREAK_EVERY, timer.cycleProgress + 1);
    const nextMode = timer.cycleProgress >= LONG_BREAK_EVERY ? 'longBreak' : 'shortBreak';
    timer.mode = nextMode;
    timer.running = false;
    timer.endAt = null;
    timer.remainingMs = MODES[nextMode].duration;

    if (nextMode === 'longBreak') {
      message = fromReload
        ? 'Focus session saved. Four sessions done — enjoy a long break.'
        : 'Four focus sessions done. Take a long break.';
    } else {
      message = 'Focus session saved. Time for a short break.';
    }
  } else {
    if (finishedMode === 'longBreak') timer.cycleProgress = 0;
    timer.mode = 'focus';
    timer.running = false;
    timer.endAt = null;
    timer.remainingMs = MODES.focus.duration;

    message = finishedMode === 'longBreak'
      ? 'Long break over. Start a fresh cycle when you are ready.'
      : 'Break over. Ready for the next focus session?';
    tone = 'break';
  }

  stopTicker();
  persist();
  renderAll();
  syncTicker();
  showToast(message, tone);
  if (!silent) playChime(finishedMode === 'focus');
}

/* --------------------------------------------------------------------------
   Tasks
   -------------------------------------------------------------------------- */

function buildTaskRow(task) {
  const isActive = !task.done && state.activeTaskId === task.id;

  const row = createElement('li', 'task-item');
  row.dataset.id = task.id;
  row.classList.toggle('is-done', task.done);
  row.classList.toggle('is-active', isActive);

  const check = createElement('button', 'task-check');
  check.type = 'button';
  check.dataset.action = 'toggle';
  check.setAttribute('role', 'checkbox');
  check.setAttribute('aria-checked', String(task.done));
  check.setAttribute('aria-label', `Complete task: ${task.title}`);
  check.title = task.done ? 'Mark as not complete' : 'Mark complete';
  check.append(createIcon('check'));

  const body = createElement('div', 'task-body');
  body.append(createElement('p', 'task-title', task.title));

  const meta = createElement('div', 'task-meta');
  const sessions = createElement('span', 'task-sessions');
  sessions.append(
    createIcon('timer'),
    document.createTextNode(`${task.sessions} session${task.sessions === 1 ? '' : 's'}`)
  );
  meta.append(sessions);
  if (isActive) meta.append(createElement('span', 'task-active-tag', 'Active'));
  body.append(meta);

  const actions = createElement('div', 'task-actions');

  const focusButton = createElement('button', 'task-focus');
  focusButton.type = 'button';
  focusButton.dataset.action = 'focus';
  focusButton.disabled = task.done;
  focusButton.setAttribute('aria-pressed', String(isActive));
  focusButton.setAttribute('aria-label', `Focus task: ${task.title}`);
  focusButton.title = task.done
    ? 'Completed tasks cannot be active'
    : isActive ? 'Remove from active task' : 'Set as active task';
  focusButton.append(createIcon('target'));

  const deleteButton = createElement('button', 'task-delete');
  deleteButton.type = 'button';
  deleteButton.dataset.action = 'delete';
  deleteButton.setAttribute('aria-label', `Delete task: ${task.title}`);
  deleteButton.title = 'Delete task';
  deleteButton.append(createIcon('trash'));

  actions.append(focusButton, deleteButton);
  row.append(check, body, actions);
  return row;
}

function buildEmptyState() {
  const empty = createElement('li', 'task-empty');
  const art = createElement('div', 'task-empty-art');
  art.append(createIcon('target'));
  empty.append(
    art,
    createElement('p', 'task-empty-title', 'Your list is clear'),
    createElement('p', 'task-empty-text', 'Add a task above. It will show up here, ready for your next session.')
  );
  return empty;
}

function renderTasks() {
  const tasks = state.tasks;
  const open = tasks.filter((task) => !task.done).length;
  const done = tasks.length - open;

  els.openCount.textContent = tasks.length === 0 ? 'No tasks' : open === 0 ? 'All clear' : `${open} open`;

  els.taskList.replaceChildren();
  if (tasks.length === 0) {
    els.taskList.append(buildEmptyState());
  } else {
    const fragment = document.createDocumentFragment();
    tasks.forEach((task) => fragment.append(buildTaskRow(task)));
    els.taskList.append(fragment);
  }

  const percent = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  els.progressLabel.textContent = tasks.length === 0
    ? 'No tasks yet'
    : done === tasks.length ? 'All tasks complete' : `${done} of ${tasks.length} completed`;
  els.progressPercent.textContent = `${percent}%`;
  els.progressFill.style.width = `${percent}%`;
  els.progressBar.setAttribute('aria-valuenow', String(percent));
}

function renderActiveTask() {
  const task = state.tasks.find((item) => item.id === state.activeTaskId && !item.done) || null;

  els.activeTask.classList.toggle('has-task', Boolean(task));

  if (task) {
    els.activeTaskTitle.textContent = task.title;
    els.activeTaskTitle.title = task.title;
    els.activeTaskSessions.textContent = `${task.sessions} session${task.sessions === 1 ? '' : 's'}`;
    els.activeTaskSessions.hidden = false;
    els.activeTaskLink.hidden = true;
  } else {
    els.activeTaskTitle.textContent = 'No task selected';
    els.activeTaskTitle.removeAttribute('title');
    els.activeTaskSessions.hidden = true;
    els.activeTaskSessions.textContent = '';
    els.activeTaskLink.hidden = false;
  }
}

function restoreTaskFocus(id, control) {
  const row = Array.from(els.taskList.querySelectorAll('.task-item')).find((item) => item.dataset.id === id);
  if (row) {
    const target = row.querySelector(control);
    if (target && !target.disabled) {
      target.focus({ preventScroll: true });
      return;
    }
    const fallback = row.querySelector('.task-check, .task-focus:not(:disabled), .task-delete');
    if (fallback) {
      fallback.focus({ preventScroll: true });
      return;
    }
  }
  els.taskInput.focus({ preventScroll: true });
}

function addTask(rawTitle) {
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 100);
  els.taskForm.classList.remove('is-invalid');
  clearTimeout(invalidTimer);

  if (!title) {
    void els.taskInput.offsetWidth;
    els.taskForm.classList.add('is-invalid');
    invalidTimer = setTimeout(() => els.taskForm.classList.remove('is-invalid'), 500);
    els.taskInput.focus();
    return;
  }

  const task = {
    id: uid(),
    title,
    done: false,
    sessions: 0,
    createdAt: new Date().toISOString(),
    completedAt: null
  };

  state.tasks.unshift(task);
  if (!state.activeTaskId) state.activeTaskId = task.id;

  els.taskInput.value = '';
  persist();
  renderTasks();
  renderActiveTask();
  els.taskInput.focus({ preventScroll: true });
}

function toggleTask(id, restoreFocus = false) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;

  task.done = !task.done;
  task.completedAt = task.done ? new Date().toISOString() : null;
  if (task.done && state.activeTaskId === id) state.activeTaskId = null;

  persist();
  renderTasks();
  renderActiveTask();
  if (restoreFocus) restoreTaskFocus(id, '.task-check');
}

function focusTask(id, restoreFocus = false) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task || task.done) return;

  state.activeTaskId = state.activeTaskId === id ? null : id;
  persist();
  renderTasks();
  renderActiveTask();
  if (restoreFocus) restoreTaskFocus(id, '.task-focus');
}

function deleteTask(id, restoreFocus = false) {
  const index = state.tasks.findIndex((item) => item.id === id);
  if (index === -1) return;

  state.tasks.splice(index, 1);
  if (state.activeTaskId === id) state.activeTaskId = null;

  persist();
  renderTasks();
  renderActiveTask();
  if (restoreFocus) restoreTaskFocus(id, '.task-delete');
}

function pickTaskFromStrip() {
  const rect = els.tasks.getBoundingClientRect();
  const fullyVisible = rect.top >= 76 && rect.bottom <= window.innerHeight;
  if (!fullyVisible) {
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    els.tasks.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
  }
  els.taskInput.focus({ preventScroll: true });
}

/* --------------------------------------------------------------------------
   Stats
   -------------------------------------------------------------------------- */

function computeStats(now = new Date()) {
  const minutesByDay = new Map();
  for (const entry of state.history) {
    const key = isDayKey(entry.day) ? entry.day : getDayKey(new Date(entry.completedAt));
    minutesByDay.set(key, (minutesByDay.get(key) || 0) + entry.minutes);
  }

  const base = localNoon(now);
  const days = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(base);
    date.setDate(base.getDate() - offset);
    const key = getDayKey(date);
    days.push({
      key,
      minutes: minutesByDay.get(key) || 0,
      weekday: date.toLocaleDateString('en-US', { weekday: 'short' }),
      fullLabel: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
      isToday: offset === 0
    });
  }

  const todayMinutes = minutesByDay.get(getDayKey(base)) || 0;

  // A streak counts back from today, or from yesterday when today has no
  // session yet. It reaches 0 after one full missed day.
  const cursor = new Date(base);
  if (!minutesByDay.has(getDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (minutesByDay.has(getDayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    todayMinutes,
    totalSessions: state.history.length,
    streak,
    days,
    weekTotal: days.reduce((sum, day) => sum + day.minutes, 0)
  };
}

function chartMax(maxMinutes) {
  if (maxMinutes <= 50) return 50;
  if (maxMinutes <= 100) return 100;
  return Math.ceil(maxMinutes / 50) * 50;
}

function renderChart(days) {
  const maxMinutes = Math.max(0, ...days.map((day) => day.minutes));
  const axisMax = chartMax(maxMinutes);
  const chart = els.chart;

  const summary = days
    .map((day) => `${day.weekday}${day.isToday ? ' (today)' : ''}: ${day.minutes} focus ${day.minutes === 1 ? 'minute' : 'minutes'}`)
    .join('; ');
  chart.setAttribute('aria-label', `Focus minutes over the last seven days. ${summary}.`);

  const yAxis = createElement('div', 'chart-y');
  yAxis.setAttribute('aria-hidden', 'true');
  for (const tick of [axisMax, axisMax / 2, 0]) {
    yAxis.append(createElement('span', '', String(tick)));
  }

  const plot = createElement('div', 'chart-plot');
  const grid = createElement('div', 'chart-grid');
  grid.setAttribute('aria-hidden', 'true');
  grid.append(createElement('span'), createElement('span'), createElement('span'));

  const bars = createElement('div', 'chart-bars');
  days.forEach((day, index) => {
    const col = createElement('div', 'bar-col');
    col.classList.toggle('is-today', day.isToday);
    col.classList.toggle('is-zero', day.minutes === 0);
    col.style.setProperty('--i', String(index));
    col.title = `${day.fullLabel}: ${day.minutes} focus ${day.minutes === 1 ? 'minute' : 'minutes'}`;

    const value = createElement('span', 'bar-value', day.minutes === 0 ? '0' : `${day.minutes}m`);
    const fill = createElement('div', 'bar-fill');
    fill.style.setProperty('--h', `${clamp((day.minutes / axisMax) * 100, 0, 100)}%`);
    col.append(value, fill);
    bars.append(col);
  });

  plot.append(grid, bars);

  const labels = createElement('div', 'chart-days');
  labels.setAttribute('aria-hidden', 'true');
  days.forEach((day) => {
    const label = createElement('span', 'chart-day', day.isToday ? 'Today' : day.weekday);
    label.classList.toggle('is-today', day.isToday);
    labels.append(label);
  });

  chart.replaceChildren(yAxis, plot, labels);
}

function renderStats() {
  const stats = computeStats(new Date());

  els.todayMinutes.textContent = String(stats.todayMinutes);
  els.totalSessions.textContent = String(stats.totalSessions);
  els.streakValue.textContent = String(stats.streak);
  els.streakUnit.textContent = stats.streak === 1 ? 'day' : 'days';
  els.weekTotal.textContent = `${stats.weekTotal} min this week`;

  renderChart(stats.days);
}

const headerDateFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  day: 'numeric',
  month: 'short'
});

function updateDateLabels() {
  const now = new Date();
  renderedDay = getDayKey(now);
  els.headerDate.textContent = headerDateFormatter.format(now);
}

function refreshDayRollover() {
  if (getDayKey(new Date()) === renderedDay) return;
  updateDateLabels();
  renderStats();
}

/* --------------------------------------------------------------------------
   Render everything + events
   -------------------------------------------------------------------------- */

function renderAll() {
  renderTimerState();
  updateTimeUI({ immediate: true });
  renderTasks();
  renderActiveTask();
  renderStats();
  renderSoundToggle();
}

function handleShortcuts(event) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;

  const target = event.target;
  const tag = target && target.tagName ? target.tagName : '';
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target && target.isContentEditable);
  if (typing) return;

  if (event.code === 'Space') {
    // Let a focused button or link keep its normal Space behavior.
    if (tag === 'BUTTON' || tag === 'A') return;
    event.preventDefault();
    toggleTimer();
    return;
  }

  if (event.key === 'r' || event.key === 'R') {
    event.preventDefault();
    resetTimer();
  }
}

function cacheElements() {
  els.saveState = document.getElementById('saveState');
  els.saveStateText = document.getElementById('saveStateText');
  els.headerDate = document.getElementById('headerDate');

  els.soundToggle = document.getElementById('soundToggle');
  els.soundIcon = document.getElementById('soundIcon');
  els.modeSwitch = document.getElementById('modeSwitch');
  els.modeBtns = Array.from(document.querySelectorAll('.mode-btn'));
  els.cycleLabel = document.getElementById('cycleLabel');
  els.cycleDots = document.getElementById('cycleDots');

  els.ringWrap = document.getElementById('ringWrap');
  els.ringProgress = document.getElementById('ringProgress');
  els.ringMode = document.getElementById('ringMode');
  els.timeDisplay = document.getElementById('timeDisplay');
  els.ringState = document.getElementById('ringState');

  els.startBtn = document.getElementById('startBtn');
  els.startIcon = document.getElementById('startIcon');
  els.startLabel = document.getElementById('startLabel');
  els.resetBtn = document.getElementById('resetBtn');

  els.activeTask = document.getElementById('activeTask');
  els.activeTaskTitle = document.getElementById('activeTaskTitle');
  els.activeTaskSessions = document.getElementById('activeTaskSessions');
  els.activeTaskLink = document.getElementById('activeTaskLink');

  els.tasks = document.getElementById('tasks');
  els.taskForm = document.getElementById('taskForm');
  els.taskInput = document.getElementById('taskInput');
  els.taskList = document.getElementById('taskList');
  els.openCount = document.getElementById('openCount');
  els.progressLabel = document.getElementById('progressLabel');
  els.progressPercent = document.getElementById('progressPercent');
  els.progressBar = document.getElementById('progressBar');
  els.progressFill = document.getElementById('progressFill');

  els.todayMinutes = document.getElementById('todayMinutes');
  els.totalSessions = document.getElementById('totalSessions');
  els.streakValue = document.getElementById('streakValue');
  els.streakUnit = document.getElementById('streakUnit');
  els.weekTotal = document.getElementById('weekTotal');
  els.chart = document.getElementById('chart');

  els.toastRegion = document.getElementById('toastRegion');
}

function bindEvents() {
  els.modeSwitch.addEventListener('click', (event) => {
    const button = event.target.closest('.mode-btn');
    if (!button) return;
    selectMode(button.dataset.mode);
  });

  els.startBtn.addEventListener('click', toggleTimer);
  els.resetBtn.addEventListener('click', resetTimer);
  els.soundToggle.addEventListener('click', toggleSound);

  els.taskForm.addEventListener('submit', (event) => {
    event.preventDefault();
    addTask(els.taskInput.value);
  });

  els.taskInput.addEventListener('input', () => {
    els.taskForm.classList.remove('is-invalid');
    clearTimeout(invalidTimer);
  });

  els.taskList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button || !els.taskList.contains(button)) return;
    const row = button.closest('.task-item');
    if (!row) return;

    const id = row.dataset.id;
    const fromKeyboard = event.detail === 0;

    if (button.dataset.action === 'toggle') toggleTask(id, fromKeyboard);
    else if (button.dataset.action === 'focus') focusTask(id, fromKeyboard);
    else if (button.dataset.action === 'delete') deleteTask(id, fromKeyboard);
  });

  els.activeTaskLink.addEventListener('click', pickTaskFromStrip);
  document.addEventListener('keydown', handleShortcuts);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    refreshDayRollover();
    tick();
  });
}

function init() {
  cacheElements();
  state = loadState();
  bindEvents();

  updateDateLabels();
  if (storageBlocked) showStorageWarning();

  els.ringProgress.style.strokeDasharray = String(RING_CIRCUMFERENCE);
  els.ringProgress.style.strokeDashoffset = '0';

  // If a focus session ended while the tab was closed, record it once now.
  if (state.timer.running) {
    const left = state.timer.endAt - Date.now();
    if (left <= 0) {
      state.timer.remainingMs = 0;
      finishSession({ silent: true, fromReload: true });
      return;
    }
    state.timer.remainingMs = Math.min(MODES[state.timer.mode].duration, left);
  }

  syncNativeTimer();
  renderAll();
  syncTicker();
}

init();
