// Player: replays a finished run. The runtime does not know the player exists.

import { fmt } from './time.ts';
import { compile, scenarioNames, type Sources } from '../core/compile.ts';
import { codeFiles, codeLines, type CodeFile } from './code.ts';
import { HELP } from './help.ts';
import { highlight } from './highlight.ts';
import { knowledgeTable } from './knowledge.ts';
import { isTold, simulate, type Run } from '../core/runtime.ts';
import { show } from '../core/values.ts';
import { modelEntries } from './models.ts';
import { renderState } from './state.ts';
import { messageText, renderStories } from './stories.ts';
import { hasFloor, renderLive, renderStatic } from './world.ts';

/** The folder the player was opened on, as it is now. */
const served: { folder: string; files: Record<string, string> } = await (await fetch('/models.json')).json();
const models = modelEntries(served.files);
let sources: Sources;
type View = 'dataflow' | 'floor' | 'state' | 'code';
/** The open views, left to right: one, or two side by side. */
let open: View[] = ['dataflow'];
const VIEW_NAME: Record<View, string> = { dataflow: 'Data flow', floor: 'Floor', state: 'State', code: 'Code' };
const VIEW_DOC: Record<View, string> = {
  dataflow: 'solid: messages · grey in a message: only the id is sent · dashed: looks up another module\'s data',
  floor: 'recorded state, motion interpolated between transitions',
  state: 'what each module writes, right now · purple: just changed',
  code: 'the model as it is written · in the scenario, the line being played is marked',
};

/** How long a read outside declared knowledge stays up as an alert (simulated seconds). */
const KNOWLEDGE_ALERT = 30;

const $ = <T extends HTMLElement | SVGSVGElement = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Stories are read message by message: seconds each one stays up, and the one to start with. */
const READING = [15, 10, 6, 3, 1];
const READ = 6;
let reading = READ;

function speedOptions() {
  ($('speed') as HTMLSelectElement).innerHTML = READING.map((s) => `<option value="${1 / s}"${s === reading ? ' selected' : ''}>${s} s per message</option>`).join('');
}

/** The distinct times at which something is said, from 0 to the end of the run: playback moves through them at a steady pace. */
let steps: number[] = [];
/** A run opens with a step of its own before the first message: who and what is there, and nothing said yet. */
const BEFORE = -1;

/** Position in steps (fractional) for a time, and back. */
function stepOf(time: number) {
  let lo = 0, hi = steps.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (steps[mid] <= time) lo = mid; else hi = mid; }
  const span = steps[hi] - steps[lo];
  return lo + (span > 0 ? Math.min(1, (time - steps[lo]) / span) : 0);
}
function timeOf(step: number) {
  if (steps.length < 2) return 0;
  step = Math.max(0, Math.min(steps.length - 1, step));
  const i = Math.min(Math.floor(step), steps.length - 2), frac = step - i;
  return steps[i] + frac * (steps[i + 1] - steps[i]);
}

let run!: Run;
let t = 0;
let playing = false;
let last = 0;
/** Modules to light up while the pointer is on one. */
let focus: string[] = [];

function load(name: string) {
  run = simulate(compile(sources, name));
  t = BEFORE;
  $('scenario-doc').textContent = run.model.scenario.doc;
  steps = [...new Set([BEFORE, 0, ...run.events.filter(isTold).map((e) => e.time).filter((x) => x > 0 && x < run.until), run.until])];
  // The slider moves by event, like playback: a quiet day takes no more room than a busy minute.
  ($('time') as HTMLInputElement).max = String(steps.length - 1);
  speedOptions();
  renderCode();
  const floor = hasFloor(run);
  openViews(savedViews() ?? ['dataflow', 'code']);
  if (floor) renderStatic(run, $<SVGSVGElement>('world'));
  $('world').classList.toggle('map', ($('show-map') as HTMLInputElement).checked);
  renderMarkers();
  $('knowledge-table').innerHTML = knowledgeTable(run);
  renderAlertList();
  renderFindings();
  renderTrace();
  frame();
}

function renderMarkers() {
  const pct = (time: number) => `${(stepOf(time) / Math.max(1, steps.length - 1)) * 100}%`;
  // Day boundaries, so the squeezed quiet stretches stay visible.
  const days = run.until >= 2 * 86400 ? Array.from({ length: Math.floor(run.until / 86400) }, (_, k) => (k + 1) * 86400) : [];
  $('markers').classList.toggle('with-days', days.length > 0);
  // Quiet days squeeze together: label a day only if it is clear of the last label.
  const labelled = (all: number[]) => {
    let lastAt = -1;
    return all.filter((d) => {
      const at = stepOf(d) / Math.max(1, steps.length - 1);
      if (lastAt >= 0 && at - lastAt < 0.03) return false;
      lastAt = at;
      return true;
    });
  };
  $('markers').innerHTML = [
    ...labelled(days).map((d) => `<b class="day" style="left:${pct(d)}" data-t="${d}">${d / 86400}d</b>`),
    ...run.violations.map((v) => `<i class="constraint" style="left:${pct(v.start.time)}" data-t="${v.start.time}" title="${esc(`${v.constraint} [${v.key}] at ${fmt(v.start.time)}`)}"></i>`),
    ...run.knowledgeViolations.map((v) => `<i class="knowledge" style="left:${pct(v.time)}" data-t="${v.time}" title="${esc(`knowledge: ${v.module} at ${fmt(v.time)}`)}"></i>`),
    ...badTransitions().map((v) => `<i class="knowledge" style="left:${pct(v.time)}" data-t="${v.time}" title="${esc(`status: ${v.entity} at ${fmt(v.time)}`)}"></i>`),
    ...run.driftDecisions.map((v) => `<i class="knowledge" style="left:${pct(v.time)}" data-t="${v.time}" title="${esc(`wrong copy: ${v.module} at ${fmt(v.time)}`)}"></i>`),
    ...run.stuck.map((v) => `<i class="constraint" style="left:${pct(v.since)}" data-t="${v.since}" title="${esc(`${v.story} waits from ${fmt(v.since)} to the end`)}"></i>`),
  ].join('');
}

const badTransitions = () => run.transitions.filter((x) => x.problems.length);
const transitionText = (v: Run['transitions'][number]) => `${v.entity}: ${show(v.from)} → ${show(v.to)}`;

function renderAlertList() {
  const count = run.violations.length + run.knowledgeViolations.length + badTransitions().length + run.driftDecisions.length + run.stuck.length;
  $('alert-count').textContent = count ? String(count) : '';
  const constraint = run.violations.map((v) => `<div class="item constraint" data-t="${v.start.time}">
    <b>${esc(v.constraint)}</b> <small>${esc(v.kind)}</small> [${esc(v.key)}] <span class="when">${fmt(v.start.time)}–${v.end ? fmt(v.end.time) : 'end'}</span><br>${esc(v.detail)}</div>`);
  const knowledge = run.knowledgeViolations.map((v) => `<div class="item knowledge" data-t="${v.time}">
    <b>${esc(v.module)}</b> <small>outside declared knowledge</small> <span class="when">${fmt(v.time)}</span><br>${esc(v.rule)}<br>${v.problems.map(esc).join('<br>')}</div>`);
  const lifecycle = badTransitions().map((v) => `<div class="item knowledge" data-t="${v.time}">
    <b>${esc(transitionText(v))}</b> <small>status</small> <span class="when">${fmt(v.time)}</span><br>${esc(v.rule ?? '')}<br>${v.problems.map(esc).join('<br>')}</div>`);
  const decided = run.driftDecisions.map((v) => `<div class="item knowledge" data-t="${v.time}">
    <b>${esc(v.module)}</b> <small>used a wrong copy</small> <span class="when">${fmt(v.time)}</span><br>${esc(v.rule)}<br>${v.drifts.map(esc).join('<br>')}</div>`);
  const stuck = run.stuck.map((v) => `<div class="item constraint" data-t="${v.since}">
    <b>${esc(v.story)}</b> <small>still waiting</small> <span class="when">${fmt(v.since)}–end</span><br>${esc(v.line)}${v.held.length ? `<br>not started: ${esc(v.held.join(', '))}` : ''}</div>`);
  const drift = run.drifts.map((d) => `<div class="item" data-t="${d.start.time}">
    <b>${esc(`${d.entity}.${d.field}${d.key ? `[${d.key}]` : ''}`)}</b> <small>drift</small> <span class="when">${fmt(d.start.time)}–${d.end ? fmt(d.end.time) : 'end'}</span><br>believed ${esc(show(d.believed, run.model.keyFields))}, modelled world ${esc(show(d.actual, run.model.keyFields))}</div>`);
  $('tab-alerts').innerHTML = [...constraint, ...stuck, ...knowledge, ...lifecycle, ...decided, ...drift].join('') || '<p class="muted">No alerts in this run.</p>';
}

function renderFindings() {
  $('finding-count').textContent = run.model.findings.length ? String(run.model.findings.length) : '';
  $('tab-findings').innerHTML = run.model.findings.length
    ? run.model.findings.map((f) => `<div class="item knowledge"><b>${esc(f.kind)}</b> ${esc(f.subject)}: ${esc(f.detail)}</div>`).join('')
    : '<p class="muted">No static findings.</p>';
}

/** Who an event is about: sender → receiver for a message, else the module or device. */
function who(e: Run['events'][number]) {
  const m = e.message !== undefined ? messageById.get(e.message) : undefined;
  if (e.to?.length === 1 && e.to[0] === m?.from) return `<b>${esc(m.from)}</b>`;
  if (e.to) return `<b>${esc(m?.from ?? '')}</b> → <b>${esc(e.to.join(', '))}</b>`;
  return esc(e.module ?? e.device ?? '');
}
let messageById = new Map<number, Run['messages'][number]>();

function renderTrace() {
  messageById = new Map(run.messages.map((m) => [m.id, m]));
  $('count').textContent = String(run.events.length);
  $('tab-trace').innerHTML = run.events.map((e) => {
    const flags = [
      ...run.violations.filter((v) => v.start.moment === e.index).map((v) => `<div class="bad">⚠ ${esc(v.constraint)} [${esc(v.key)}] ${esc(v.detail)}</div>`),
      ...run.knowledgeViolations.filter((v) => v.event === e.index).map((v) => `<div class="odd">? outside declared knowledge, ${esc(v.module)}: ${esc(v.problems.join('; '))}</div>`),
      ...badTransitions().filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ status ${esc(transitionText(v))}: ${esc(v.problems.join('; '))}</div>`),
      ...run.driftDecisions.filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ ${esc(v.module)} used a wrong copy: ${esc(v.drifts.join('; '))}</div>`),
    ].join('');
    return `<div class="ev" data-t="${e.kind === 'start' ? BEFORE : e.time}" data-i="${e.index}"><span>${fmt(e.time)}</span><span class="k-${e.kind}">${e.kind}</span><span>${who(e)}</span><span>${esc(e.to && e.message !== undefined ? messageText(run, e) : e.to ? e.label.replace(/^\w+ -> | -> [\w, ]+$/g, '') : e.label)}${flags}</span></div>`;
  }).join('');
}

/** Alerts on the floor: constraint violations while they last, knowledge violations for a while. */
function renderAlerts() {
  const active = run.violations.filter((v) => v.start.time <= t && (!v.end || v.end.time > t));
  const recent = run.knowledgeViolations.filter((v) => v.time <= t && t - v.time < KNOWLEDGE_ALERT);
  const transitions = badTransitions().filter((v) => v.time <= t && t - v.time < KNOWLEDGE_ALERT);
  const decided = run.driftDecisions.filter((v) => v.time <= t && t - v.time < KNOWLEDGE_ALERT);
  // One box for each constraint, however many things break it.
  const broken = new Map<string, typeof active>();
  for (const v of active) broken.set(v.constraint, [...(broken.get(v.constraint) ?? []), v]);
  $('alerts').innerHTML = [
    ...run.stuck.filter((v) => v.since <= t).map((v) => `<div class="alert" data-t="${v.since}"><b>⚠ ${esc(v.story)}</b> waits to the end of the run<small>${esc(v.line)}</small></div>`),
    ...[...broken].map(([name, all]) => `<div class="alert" data-t="${all[0].start.time}"><b>⚠ ${esc(name)}</b> · ${esc(all.map((v) => v.key).join(', '))}<small>${esc(all[0].detail)}</small></div>`),
    ...recent.map((v) => `<div class="alert knowledge" data-t="${v.time}"><b>${esc(v.module)}</b> read or wrote outside its declared knowledge<small>${esc(v.problems[0])}${v.problems.length > 1 ? ` (+${v.problems.length - 1})` : ''}</small></div>`),
    ...decided.map((v) => `<div class="alert knowledge" data-t="${v.time}"><b>⚠ ${esc(v.module)}</b> used a wrong copy<small>${esc(v.drifts[0])}</small></div>`),
    ...transitions.map((v) => `<div class="alert knowledge" data-t="${v.time}"><b>⚠ ${esc(transitionText(v))}</b> bad transition<small>${esc(v.problems[0])}</small></div>`),
  ].join('');
}

function frame() {
  ($('time') as HTMLInputElement).value = String(stepOf(t));
  if (open.includes('floor')) renderLive(run, $<SVGSVGElement>('world'), t);
  if (open.includes('dataflow')) renderStories(run, $<SVGSVGElement>('dataflow'), t, focus);
  if (open.includes('state')) showState();
  if (open.includes('code')) showPlayedLine();
  renderAlerts();
  let now = t < 0 ? 0 : -1; // the start itself
  for (const e of run.events) if (e.time <= t) now = e.index;
  $('clock').textContent = `${t < 0 ? 'start' : fmt(t)} · ${now + 1}/${run.events.length} events`;
  for (const el of $('tab-trace').children) {
    const i = Number((el as HTMLElement).dataset.i);
    el.classList.toggle('future', i > now);
    el.classList.toggle('now', i === now);
  }
  followTrace(now);
}

// The trace follows the current event like a chat: the newest row stays at the bottom, until the
// reader scrolls away; scrolling back to it, or the button, resumes.
let following = true;
/** Set while our own scroll is in flight, so it is not taken for the reader's. */
let autoScroll = false;
function nowGap() {
  const box = $('tab-trace');
  const row = box.querySelector<HTMLElement>('.ev.now') ?? box.firstElementChild as HTMLElement | null;
  return row ? row.offsetTop + row.offsetHeight - (box.scrollTop + box.clientHeight) : 0;
}
function followTrace(now: number) {
  const box = $('tab-trace');
  $('follow').hidden = following || box.hidden;
  if (!following || box.hidden) return;
  const row = now >= 0 ? box.querySelector<HTMLElement>('.ev.now') : null;
  const top = row ? Math.max(0, row.offsetTop + row.offsetHeight - box.clientHeight + 4) : 0;
  if (Math.abs(box.scrollTop - top) > 1) {
    autoScroll = true;
    box.scrollTop = top;
  }
}
$('tab-trace').addEventListener('scroll', () => {
  if (autoScroll) { autoScroll = false; return; }
  following = Math.abs(nowGap()) < 40;
  $('follow').hidden = following;
});
$('follow').addEventListener('click', () => { following = true; frame(); });

function tick(stamp: number) {
  if (!playing) return;
  const speed = Number(($('speed') as HTMLSelectElement).value) || 1 / READ;
  // A frame's timestamp can be earlier than the click that started playing.
  const dt = Math.max(0, (stamp - last) / 1000);
  t = Math.min(run.until, timeOf(stepOf(t) + dt * speed));
  last = stamp;
  frame();
  if (t >= run.until) {
    pause();
    return;
  }
  requestAnimationFrame(tick);
}

function pause() {
  playing = false;
  $('play').textContent = 'Play';
}

/** One event on or back, and stay there: stepping is for reading. */
function jump(direction: 1 | -1) {
  pause();
  const times = [...new Set([BEFORE, ...run.events.filter(isTold).map((e) => e.time)])];
  const next = direction > 0 ? times.find((x) => x > t + 1e-9) : times.reverse().find((x) => x < t - 1e-9);
  t = next ?? t;
  frame();
}

/** The event whose changes the state view last brought into sight. */
let shownEvent: Run['events'][number] | undefined;
function showState() {
  const el = $('state');
  renderState(run, el, t);
  const event = run.events.filter((e) => e.time <= t).at(-1);
  if (event === shownEvent) return;
  shownEvent = event;
  el.querySelector('td.recent')?.closest('tr')?.scrollIntoView({ block: 'nearest' });
}

/** The file the code view shows; the same one for the next model. */
let codeFile: CodeFile = 'system';
let shownLine: number | undefined;
function renderCode() {
  const files = codeFiles(sources);
  const file = files.find((f) => f.what === codeFile) ?? files[0];
  $('code-files').innerHTML = files.map((f) => `<button type="button" data-file="${f.what}"${f === file ? ' class="on"' : ''}>${esc(f.name)}</button>`).join('');
  $('code-text').innerHTML = codeLines(file.text);
  $('code').scrollTop = 0;
  shownLine = undefined;
}
$('code-files').addEventListener('click', (e) => {
  const button = (e.target as HTMLElement).closest('button');
  if (!button) return;
  codeFile = button.dataset.file as CodeFile;
  renderCode();
  frame();
});
/** Marks the line of the scenario that was said last, and brings it into sight when it changes. */
function showPlayedLine() {
  const line = codeFile === 'scenarios' ? run.events.filter((e) => e.time <= t && isTold(e)).at(-1)?.line : undefined;
  if (line === shownLine) return;
  shownLine = line;
  $('code-text').querySelector('.now')?.classList.remove('now');
  const el = $('code-text').querySelector(`[data-line="${line}"]`);
  el?.classList.add('now');
  el?.scrollIntoView({ block: 'nearest' });
}

const panes = [...document.querySelectorAll<HTMLElement>('.view-pane')];
const viewsThere = (): View[] => (hasFloor(run) ? ['dataflow', 'floor', 'state', 'code'] : ['dataflow', 'state', 'code']);
/** Runs with and without a floor are watched differently, so each remembers its own views. */
const viewsKey = () => `pulse.open.${hasFloor(run) ? 'floor' : 'stories'}`;
function savedViews(): View[] | undefined {
  const there = viewsThere();
  const saved = (localStorage.getItem(viewsKey()) ?? '').split(',').filter((v): v is View => there.includes(v as View));
  return saved.length ? saved.slice(0, 2) : undefined;
}

function openViews(next: View[]) {
  open = next;
  const el = { dataflow: $('dataflow'), floor: $('world'), state: $('state'), code: $('code') };
  for (const v of Object.keys(el) as View[]) if (!open.includes(v) && el[v].parentElement !== $('closed')) $('closed').append(el[v]);
  if (!open.includes('floor')) $('closed').append($('floor-options'));
  panes.forEach((pane, k) => {
    const view = open[k];
    pane.hidden = !view;
    if (!view) return;
    const stage = pane.querySelector('.stage')!;
    if (el[view].parentElement !== stage) stage.prepend(el[view]);
    const docEl = pane.querySelector<HTMLElement>('.view-doc')!;
    docEl.textContent = docEl.title = VIEW_DOC[view];
    if (view === 'floor') pane.querySelector('figcaption')!.append($('floor-options'));
    pane.querySelector('.views')!.innerHTML = viewsThere().map((v) => `<button data-view="${v}" type="button"${v === view ? ' class="on"' : ''}>${VIEW_NAME[v]}</button>`).join('')
      + (open.length > 1 ? '<button data-pane="close" class="pane-button" type="button" title="Close this side">×</button>' : '<button data-pane="split" class="pane-button" type="button" title="Open another view beside this one">Side by side</button>');
  });
  $('split-v').hidden = open.length < 2;
  frame();
}
function chooseViews(next: View[]) {
  openViews(next);
  localStorage.setItem(viewsKey(), next.join(','));
}
panes.forEach((pane, k) => pane.querySelector('.views')!.addEventListener('click', (e) => {
  const button = (e.target as HTMLElement).closest('button');
  if (!button) return;
  if (button.dataset.pane === 'close') chooseViews(open.filter((_, n) => n !== k));
  else if (button.dataset.pane === 'split') chooseViews([open[0], open[0] === 'code' ? 'dataflow' : 'code']);
  else {
    // A view is open once: picking the one on the other side swaps them.
    const view = button.dataset.view as View;
    chooseViews(open.map((v, n) => (n === k ? view : v === view ? open[k] : v)));
  }
}));

const modelSelect = $('model') as HTMLSelectElement;
modelSelect.innerHTML = models.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('');
const select = $('scenario') as HTMLSelectElement;
/** Says what is wrong instead of showing a run: a file that does not parse, or no models at all. */
function broken(why: unknown) {
  document.body.classList.toggle('broken', why !== undefined);
  if (why !== undefined) $('scenario-doc').textContent = why instanceof Error ? why.message : String(why);
}
function tryLoad(name: string) {
  try { load(name); broken(undefined); } catch (error) { broken(error); }
}
function pickModel(id: string, scenario?: string) {
  sources = models.find((m) => m.id === id)!.sources;
  select.innerHTML = '';
  let names: string[];
  try { names = scenarioNames(sources); } catch (error) { broken(error); return; }
  select.innerHTML = names.map((name) => `<option>${esc(name)}</option>`).join('');
  if (scenario && names.includes(scenario)) select.value = scenario;
  tryLoad(select.value);
}
modelSelect.addEventListener('change', () => pickModel(modelSelect.value));
select.addEventListener('change', () => tryLoad(select.value));
$('play').addEventListener('click', () => {
  playing = !playing;
  $('play').textContent = playing ? 'Pause' : 'Play';
  if (playing) {
    if (t >= run.until) t = BEFORE;
    last = performance.now();
    requestAnimationFrame(tick);
  }
});
$('speed').addEventListener('change', () => {
  reading = Math.round(1 / Number(($('speed') as HTMLSelectElement).value));
});
const help = $('help') as HTMLDialogElement;
function showHelp(page: number) {
  $('help-pages').innerHTML = HELP.map(({ title }, k) => `<button type="button" data-page="${k}"${k === page ? ' class="on"' : ''}>${title}</button>`).join('')
    + '<button type="button" id="help-close">Close</button>';
  $('help-text').innerHTML = HELP[page].page;
  for (const code of $('help-text').querySelectorAll('pre, code, i')) code.innerHTML = highlight(code.textContent!);
  $('help-text').scrollTop = 0;
}
$('help-pages').addEventListener('click', (e) => {
  const button = (e.target as HTMLElement).closest('button');
  if (button?.id === 'help-close') help.close();
  else if (button) showHelp(Number(button.dataset.page));
});
function openHelp() {
  if (playing) pause();
  showHelp(0);
  help.showModal();
}
$('help-open').addEventListener('click', openHelp);
// A click beside the window closes it too. Its own empty space is also `help`, so look where the click was;
// and it must have started outside, so that selecting text past the edge does not close it.
const besideHelp = (e: MouseEvent) => {
  const box = help.getBoundingClientRect();
  return e.target === help && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom);
};
let pressedBeside = false;
help.addEventListener('mousedown', (e) => { pressedBeside = besideHelp(e); });
help.addEventListener('click', (e) => { if (pressedBeside && besideHelp(e)) help.close(); });
// Arrows step, space plays or pauses; lists and buttons keep their own keys.
document.addEventListener('keydown', (e) => {
  const on = e.target as HTMLElement;
  if (e.ctrlKey || e.metaKey || e.altKey || on.closest('select') || help.open) return;
  if (e.key === 'ArrowRight') jump(1);
  else if (e.key === 'ArrowLeft') jump(-1);
  else if (e.key === '?') openHelp();
  else if (e.key === ' ' && !on.closest('button, input[type=checkbox]')) $('play').click();
  else return;
  e.preventDefault();
});
$('prev').addEventListener('click', () => jump(-1));
$('next').addEventListener('click', () => jump(1));
$('time').addEventListener('input', (e) => { t = timeOf(Number((e.target as HTMLInputElement).value)); frame(); });
$('show-map').addEventListener('change', (e) => $('world').classList.toggle('map', (e.target as HTMLInputElement).checked));
for (const button of document.querySelectorAll<HTMLButtonElement>('.tabs nav button')) {
  button.addEventListener('click', () => {
    for (const other of document.querySelectorAll<HTMLButtonElement>('.tabs nav button')) other.classList.toggle('on', other === button);
    for (const tab of document.querySelectorAll<HTMLElement>('.tab')) tab.hidden = tab.id !== `tab-${button.dataset.tab}`;
    if (run) frame();
  });
}
document.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-t]');
  if (target && !target.closest('select')) { t = Number(target.dataset.t); frame(); }
});

// The data flow view draws in screen pixels, so redraw it when its pane changes size.
new ResizeObserver(() => { if (run && open.includes('dataflow')) frame(); }).observe($('dataflow'));

// Hovering a module lights up who it talks to.
function setFocus(next: string[]) {
  if (next.join('|') === focus.join('|')) return;
  focus = next;
  if (run && open.includes('dataflow')) renderStories(run, $<SVGSVGElement>('dataflow'), t, focus);
}
$('dataflow').addEventListener('mouseover', (e) => {
  const m = (e.target as Element).closest<SVGElement>('[data-module]')?.dataset.module;
  setFocus(m ? [m] : []);
});
$('dataflow').addEventListener('mouseleave', () => setFocus([]));
// The height of the views and the width of the right one, kept between visits.
const mainEl = document.querySelector('main')!;
{
  for (const name of ['top', 'right']) {
    const saved = localStorage.getItem(`pulse.${name}`);
    if (saved) mainEl.style.setProperty(`--${name}`, saved);
  }
}
function splitter(el: HTMLElement, name: 'top' | 'right', size: (e: PointerEvent, box: DOMRect) => number, min: number, max: () => number) {
  el.addEventListener('pointerdown', (down) => {
    el.setPointerCapture(down.pointerId);
    el.classList.add('drag');
    document.body.classList.add('dragging');
    const move = (e: PointerEvent) => {
      const px = `${Math.round(Math.min(max(), Math.max(min, size(e, mainEl.getBoundingClientRect()))))}px`;
      mainEl.style.setProperty(`--${name}`, px);
      localStorage.setItem(`pulse.${name}`, px);
    };
    const up = () => {
      el.classList.remove('drag');
      document.body.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });
  el.addEventListener('dblclick', () => { mainEl.style.removeProperty(`--${name}`); localStorage.removeItem(`pulse.${name}`); });
}
splitter($('split-h'), 'top', (e, box) => e.clientY - box.top, 240, () => window.innerHeight - box0() - 140);
splitter($('split-v'), 'right', (e, box) => box.right - 18 - e.clientX, 260, () => mainEl.clientWidth - 420);
function box0() { return mainEl.getBoundingClientRect().top; }

// A reload comes back to the same scenario, moment and reading speed. Models and scenarios may have changed since.
{
  let was: { model?: string; scenario?: string; t?: number; reading?: number } = {};
  try { was = JSON.parse(localStorage.getItem('pulse.place') ?? '{}') ?? {}; } catch { /* start afresh */ }
  if (READING.includes(was.reading!)) reading = was.reading!;
  const model = models.find((m) => m.id === was.model) ?? models[0];
  if (model) {
    modelSelect.value = model.id;
    pickModel(model.id, was.scenario);
  } else broken(`No models in "${served.folder}": a model has its scenario files in a folder called scenarios.`);
  if (run && model?.id === was.model && select.value === was.scenario && Number.isFinite(was.t)) { t = Math.min(run.until, Math.max(BEFORE, was.t!)); frame(); }
}
window.addEventListener('pagehide', () => run && localStorage.setItem('pulse.place', JSON.stringify({ model: modelSelect.value, scenario: select.value, t, reading })));

// When a model or the player changes on disk, load the page again; it comes back to the same place.
{
  let seen: string | undefined;
  setInterval(async () => {
    const now = await fetch('/version').then((r) => (r.ok ? r.text() : undefined), () => undefined);
    if (now !== undefined && seen !== undefined && now !== seen) location.reload();
    seen = now ?? seen;
  }, 1000);
}
