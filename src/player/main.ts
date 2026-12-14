// Player: replays a finished run. The runtime does not know the player exists.

import { fmt } from './time';
import { compile, scenarioNames, type Sources } from '../core/compile';
import { knowledgeDistribution, knowledgeMatrix } from '../core/report';
import { simulate, type Run } from '../core/runtime';
import { show } from '../core/values';
import { renderDataflow } from './dataflow';
import { models } from './models';
import { renderState } from './state';
import { messageText } from './stories';
import { areaColors, hasFloor, renderLive, renderStatic } from './world';

let sources: Sources = models[0].sources;
type View = 'dataflow' | 'floor' | 'state';
/** The open views, left to right: one, or two side by side. */
let open: View[] = ['floor'];
const VIEW_NAME: Record<View, string> = { dataflow: 'Data flow', floor: 'Floor', state: 'State' };
const VIEW_DOC: Record<View, string> = {
  dataflow: 'modules, knowledge stores and the modelled world · flows as declared and as used up to now',
  floor: 'recorded state, motion interpolated between transitions',
  state: 'what each module writes, right now · purple: just changed',
};

/** How long a read outside declared knowledge stays up as an alert (simulated seconds). */
const KNOWLEDGE_ALERT = 30;

const $ = <T extends HTMLElement | SVGSVGElement = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Playback speeds in events per second of watching: quiet stretches take as long as one event, however long they last. */
const SPEEDS = [2, 5, 10, 30, 100];

/** Stories are read message by message: seconds each one stays up, and the one to start with. */
const READING = [15, 10, 6, 3, 1];
const READ = 6;
let reading = READ;

/** The speed options. Stories: time to read a message. Other runs: the slowest that plays the whole run in about a minute. */
function speedOptions(steps: number) {
  if (run.model.flows.length) {
    ($('speed') as HTMLSelectElement).innerHTML = READING.map((s) => `<option value="${1 / s}"${s === reading ? ' selected' : ''}>${s} s per message</option>`).join('');
    return;
  }
  const pick = SPEEDS.find((v) => steps / v <= 60) ?? SPEEDS[SPEEDS.length - 1];
  ($('speed') as HTMLSelectElement).innerHTML = SPEEDS.map((v) => `<option value="${v}"${v === pick ? ' selected' : ''}>${v} events/s</option>`).join('');
}

/** Distinct event times from 0 to the end of the run: playback moves through them at a steady pace. */
let steps: number[] = [];
/** Stories open with a step of their own before the first message: who and what is there, and nothing said yet. */
const BEFORE = -1;
const begin = () => (run.model.flows.length ? BEFORE : 0);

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

/** Things that happened in about the last second of watching count as now. */
const since = () => timeOf(Math.max(0, stepOf(t) - Number(($('speed') as HTMLSelectElement).value) * 1.2));

function load(name: string) {
  run = simulate(compile(sources, name));
  t = begin();
  $('scenario-doc').textContent = run.model.scenario.doc;
  steps = [...new Set([begin(), 0, ...run.events.map((e) => e.time).filter((x) => x > 0 && x < run.until), run.until])];
  // The slider moves by event, like playback: a quiet day takes no more room than a busy minute.
  ($('time') as HTMLInputElement).max = String(steps.length - 1);
  speedOptions(steps.length - 1);
  const floor = hasFloor(run);
  openViews(savedViews() ?? (run.model.flows.length ? ['dataflow', 'state'] : [floor ? 'floor' : 'dataflow']));
  if (floor) renderStatic(run, $<SVGSVGElement>('world'));
  $('world').classList.toggle('areas', ($('show-areas') as HTMLInputElement).checked);
  $('world').classList.toggle('map', ($('show-map') as HTMLInputElement).checked);
  $('legend').innerHTML = [...areaColors(run)].map(([area, color]) => `<span><i style="background:${color}"></i>${esc(area)}</span>`).join('');
  renderMarkers();
  renderKnowledge();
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
    ...badTransitions().map((v) => `<i class="knowledge" style="left:${pct(v.time)}" data-t="${v.time}" title="${esc(`lifecycle: ${v.entity} at ${fmt(v.time)}`)}"></i>`),
    ...run.driftDecisions.map((v) => `<i class="knowledge" style="left:${pct(v.time)}" data-t="${v.time}" title="${esc(`decided on drift: ${v.module} at ${fmt(v.time)}`)}"></i>`),
  ].join('');
}

const badTransitions = () => run.transitions.filter((x) => x.problems.length);
const transitionText = (v: Run['transitions'][number]) => `${v.entity}: ${show(v.from)} → ${show(v.to)}`;

function renderKnowledge() {
  const rows = knowledgeMatrix(run);
  const items = [...run.model.knowledge.values()];
  const modules = [...run.model.modules.keys()];
  const shared = new Set(items.filter((item) => rows.filter((r) => r.item === item.name).length > 1).map((item) => item.name));
  const head = items.map((item) => `<th title="${esc(item.facts.map((f) => f.src).join(', '))}">${esc(item.name)}<br><small>${esc(item.owner)}</small></th>`).join('');
  const body = modules.map((module) => {
    const cells = items.map((item) => {
      const row = rows.find((r) => r.module === module && r.item === item.name);
      const cls = [shared.has(item.name) ? 'shared' : ''];
      if (!row) return `<td class="${cls.join(' ')}"></td>`;
      cls.push(row.relation);
      if (!row.used.length) cls.push('unused');
      const title = row.used.length ? row.used.join('\n') : 'declared but not used in this run';
      return `<td class="${cls.join(' ')}" title="${esc(title)}">${row.relation === 'writes' ? '■' : '□'}</td>`;
    }).join('');
    return `<tr><th class="row" title="${esc(run.model.modules.get(module)!.doc)}">${esc(module)}</th>${cells}</tr>`;
  }).join('');
  $('knowledge-matrix').innerHTML = `<table><tr><th class="row"></th>${head}</tr>${body}</table>`;
  const dist = knowledgeDistribution(run);
  const most = Math.max(1, ...dist.concepts.flatMap((c) => [...(dist.cells.get(c)?.values() ?? [])].map((s) => s.size)));
  $('knowledge-distribution').innerHTML = dist.concepts.length
    ? `<table class="dist"><tr><th class="row">concept</th>${dist.modules.map((m) => `<th>${esc(m)}</th>`).join('')}<th>modules</th></tr>${dist.concepts.map((c) => {
      const row = dist.cells.get(c)!;
      return `<tr><th class="row">${esc(c)}</th>${dist.modules.map((m) => {
        const facts = row.get(m);
        if (!facts) return '<td></td>';
        const alpha = 0.18 + 0.7 * (facts.size / most);
        return `<td style="background:rgba(63,208,201,${alpha.toFixed(2)})" title="${esc([...facts].sort().join('\n'))}">${facts.size}</td>`;
      }).join('')}<td class="spread">${row.size}</td></tr>`;
    }).join('')}<tr><th class="row">concepts</th>${dist.modules.map((m) => `<td class="spread">${dist.concepts.filter((c) => dist.cells.get(c)!.has(m)).length}</td>`).join('')}<td></td></tr></table>`
    : '<p class="muted">No decisions read or wrote anything in this run.</p>';
  $('knowledge-usage').innerHTML = `<div class="usage">${modules.map((module) => {
    const lines = rows.filter((r) => r.module === module).map((r) => r.used.length
      ? `<p><b>${esc(r.item)}</b>: ${esc(r.used.join(', '))}</p>`
      : `<p class="unused"><b>${esc(r.item)}</b>: declared, not used</p>`).join('');
    return `<h3>${esc(module)}</h3>${lines}`;
  }).join('')}</div>`;
}

function renderAlertList() {
  const count = run.violations.length + run.knowledgeViolations.length + badTransitions().length + run.driftDecisions.length;
  $('alert-count').textContent = count ? String(count) : '';
  const constraint = run.violations.map((v) => `<div class="item constraint" data-t="${v.start.time}">
    <b>${esc(v.constraint)}</b> <small>${esc(v.kind)}</small> [${esc(v.key)}] <span class="when">${fmt(v.start.time)}–${v.end ? fmt(v.end.time) : 'end'}</span><br>${esc(v.detail)}</div>`);
  const knowledge = run.knowledgeViolations.map((v) => `<div class="item knowledge" data-t="${v.time}">
    <b>${esc(v.module)}</b> <small>outside declared knowledge</small> <span class="when">${fmt(v.time)}</span><br>${esc(v.rule)}<br>${v.problems.map(esc).join('<br>')}</div>`);
  const lifecycle = badTransitions().map((v) => `<div class="item knowledge" data-t="${v.time}">
    <b>${esc(transitionText(v))}</b> <small>lifecycle</small> <span class="when">${fmt(v.time)}</span><br>${esc(v.rule ?? '')}<br>${v.problems.map(esc).join('<br>')}</div>`);
  const decided = run.driftDecisions.map((v) => `<div class="item knowledge" data-t="${v.time}">
    <b>${esc(v.module)}</b> <small>decided on drift</small> <span class="when">${fmt(v.time)}</span><br>${esc(v.rule)}<br>${v.drifts.map(esc).join('<br>')}</div>`);
  const drift = run.drifts.map((d) => `<div class="item" data-t="${d.start.time}">
    <b>${esc(`${d.entity}.${d.field}${d.key ? `[${d.key}]` : ''}`)}</b> <small>drift</small> <span class="when">${fmt(d.start.time)}–${d.end ? fmt(d.end.time) : 'end'}</span><br>believed ${esc(show(d.believed, run.model.keyFields))}, modelled world ${esc(show(d.actual, run.model.keyFields))}</div>`);
  $('tab-alerts').innerHTML = [...constraint, ...knowledge, ...lifecycle, ...decided, ...drift].join('') || '<p class="muted">No alerts in this run.</p>';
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
  if (e.kind === 'message' && e.to) return `<b>${esc(m?.from ?? '')}</b> → <b>${esc(e.to.join(', '))}</b>`;
  if (e.kind === 'message' && m) return `<b>${esc(m.emitter ?? m.from)}</b> → <b>${esc(m.to)}</b>`;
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
      ...badTransitions().filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ lifecycle ${esc(transitionText(v))}: ${esc(v.problems.join('; '))}</div>`),
      ...run.driftDecisions.filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ ${esc(v.module)} decided on drift: ${esc(v.drifts.join('; '))}</div>`),
    ].join('');
    return `<div class="ev" data-t="${e.kind === 'start' ? begin() : e.time}" data-i="${e.index}"><span>${fmt(e.time)}</span><span class="k-${e.kind}">${e.kind}</span><span>${who(e)}</span><span>${esc(e.to && e.message !== undefined ? messageText(run, e) : e.to ? e.label.replace(/^\w+ -> | -> [\w, ]+$/g, '') : e.label)}${flags}</span></div>`;
  }).join('');
}

/** Alerts on the floor: constraint violations while they last, knowledge violations for a while. */
function renderAlerts() {
  const active = run.violations.filter((v) => v.start.time <= t && (!v.end || v.end.time > t));
  const recent = run.knowledgeViolations.filter((v) => v.time <= t && t - v.time < KNOWLEDGE_ALERT);
  const transitions = badTransitions().filter((v) => v.time <= t && t - v.time < KNOWLEDGE_ALERT);
  const decided = run.driftDecisions.filter((v) => v.time <= t && t - v.time < KNOWLEDGE_ALERT);
  $('alerts').innerHTML = [
    ...active.map((v) => `<div class="alert" data-t="${v.start.time}"><b>⚠ ${esc(v.constraint)}</b> · ${esc(v.key)}<small>${esc(v.detail)}</small></div>`),
    ...recent.map((v) => `<div class="alert knowledge" data-t="${v.time}"><b>${esc(v.module)}</b> read or wrote outside its declared knowledge<small>${esc(v.problems[0])}${v.problems.length > 1 ? ` (+${v.problems.length - 1})` : ''}</small></div>`),
    ...decided.map((v) => `<div class="alert knowledge" data-t="${v.time}"><b>⚠ ${esc(v.module)}</b> decided on a wrong copy<small>${esc(v.drifts[0])}</small></div>`),
    ...transitions.map((v) => `<div class="alert knowledge" data-t="${v.time}"><b>⚠ ${esc(transitionText(v))}</b> bad transition<small>${esc(v.problems[0])}</small></div>`),
  ].join('');
}

function frame() {
  ($('time') as HTMLInputElement).value = String(stepOf(t));
  if (open.includes('floor')) renderLive(run, $<SVGSVGElement>('world'), t);
  if (open.includes('dataflow')) renderDataflow(run, $<SVGSVGElement>('dataflow'), t, { since: since(), focus });
  if (open.includes('state')) showState();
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
  const speed = Number(($('speed') as HTMLSelectElement).value) || SPEEDS[0];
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
  const times = [...new Set([begin(), ...run.events.filter((e) => e.kind !== 'action' && e.kind !== 'physics').map((e) => e.time)])];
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
  // Only stories: elsewhere something changes all the time.
  if (run.model.flows.length) el.querySelector('td.recent')?.closest('tr')?.scrollIntoView({ block: 'nearest' });
}

const panes = [...document.querySelectorAll<HTMLElement>('.view-pane')];
const viewsThere = (): View[] => (hasFloor(run) ? ['dataflow', 'floor', 'state'] : ['dataflow', 'state']);
/** Stories and other runs are watched differently, so each remembers its own views. */
const viewsKey = () => `pulse.views.${run.model.flows.length ? 'stories' : 'other'}`;
function savedViews(): View[] | undefined {
  const there = viewsThere();
  const saved = (localStorage.getItem(viewsKey()) ?? '').split(',').filter((v): v is View => there.includes(v as View));
  return saved.length ? saved.slice(0, 2) : undefined;
}

function openViews(next: View[]) {
  open = next;
  const el = { dataflow: $('dataflow'), floor: $('world'), state: $('state') };
  for (const v of Object.keys(el) as View[]) if (!open.includes(v) && el[v].parentElement !== $('closed')) $('closed').append(el[v]);
  if (!open.includes('floor')) $('closed').append($('floor-options'));
  panes.forEach((pane, k) => {
    const view = open[k];
    pane.hidden = !view;
    if (!view) return;
    const stage = pane.querySelector('.stage')!;
    if (el[view].parentElement !== stage) stage.prepend(el[view]);
    const doc = view === 'dataflow' && run.model.flows.length ? 'solid: messages · grey in a message: only the id is sent · dashed: looks up another module\'s data' : VIEW_DOC[view];
    const docEl = pane.querySelector<HTMLElement>('.view-doc')!;
    docEl.textContent = docEl.title = doc;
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
  else if (button.dataset.pane === 'split') chooseViews([open[0], viewsThere().reverse().find((v) => v !== open[0])!]);
  else {
    // A view is open once: picking the one on the other side swaps them.
    const view = button.dataset.view as View;
    chooseViews(open.map((v, n) => (n === k ? view : v === view ? open[k] : v)));
  }
}));

const modelSelect = $('model') as HTMLSelectElement;
modelSelect.innerHTML = models.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('');
const select = $('scenario') as HTMLSelectElement;
function pickModel(id: string, scenario?: string) {
  sources = models.find((m) => m.id === id)!.sources;
  select.innerHTML = scenarioNames(sources).map((name) => `<option>${esc(name)}</option>`).join('');
  if (scenario && scenarioNames(sources).includes(scenario)) select.value = scenario;
  load(select.value);
}
modelSelect.addEventListener('change', () => pickModel(modelSelect.value));
select.addEventListener('change', () => load(select.value));
$('play').addEventListener('click', () => {
  playing = !playing;
  $('play').textContent = playing ? 'Pause' : 'Play';
  if (playing) {
    if (t >= run.until) t = begin();
    last = performance.now();
    requestAnimationFrame(tick);
  }
});
$('speed').addEventListener('change', () => {
  if (run.model.flows.length) reading = Math.round(1 / Number(($('speed') as HTMLSelectElement).value));
});
// Arrows step, space plays or pauses; lists and buttons keep their own keys.
document.addEventListener('keydown', (e) => {
  const on = e.target as HTMLElement;
  if (e.ctrlKey || e.metaKey || e.altKey || on.closest('select')) return;
  if (e.key === 'ArrowRight') jump(1);
  else if (e.key === 'ArrowLeft') jump(-1);
  else if (e.key === ' ' && !on.closest('button, input[type=checkbox]')) $('play').click();
  else return;
  e.preventDefault();
});
$('prev').addEventListener('click', () => jump(-1));
$('next').addEventListener('click', () => jump(1));
$('time').addEventListener('input', (e) => { t = timeOf(Number((e.target as HTMLInputElement).value)); frame(); });
$('show-map').addEventListener('change', (e) => $('world').classList.toggle('map', (e.target as HTMLInputElement).checked));
$('show-areas').addEventListener('change', (e) => $('world').classList.toggle('areas', (e.target as HTMLInputElement).checked));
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
  if (run && open.includes('dataflow')) renderDataflow(run, $<SVGSVGElement>('dataflow'), t, { since: since(), focus });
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
  modelSelect.value = model.id;
  pickModel(model.id, was.scenario);
  if (model.id === was.model && select.value === was.scenario && Number.isFinite(was.t)) { t = Math.min(run.until, Math.max(begin(), was.t!)); frame(); }
}
window.addEventListener('pagehide', () => localStorage.setItem('pulse.place', JSON.stringify({ model: modelSelect.value, scenario: select.value, t, reading })));
