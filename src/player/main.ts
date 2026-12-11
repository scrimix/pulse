// Player: replays a finished run. The runtime does not know the player exists.

import { compile, scenarioNames, type Sources } from '../core/compile';
import { knowledgeDistribution, knowledgeMatrix } from '../core/report';
import { simulate, type Run } from '../core/runtime';
import { show } from '../core/values';
import { renderDataflow } from './dataflow';
import { models } from './models';
import { renderState } from './state';
import { renderSystem } from './system';
import { areaColors, hasFloor, renderLive, renderStatic } from './world';

let sources: Sources = models[0].sources;
type View = 'dataflow' | 'floor' | 'state';
let view: View = 'floor';
const VIEW_DOC: Record<View, string> = {
  dataflow: 'modules, knowledge stores and the modelled world · flows as declared and as used up to now',
  floor: 'recorded state, motion interpolated between transitions',
  state: 'every entity at the current time · recent writes, copies that disagree with the modelled world',
};

/** How long a read outside declared knowledge stays up as an alert (simulated seconds). */
const KNOWLEDGE_ALERT = 30;

const $ = <T extends HTMLElement | SVGSVGElement = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (t: number) => `${t.toFixed(1)}s`;

let run!: Run;
let t = 0;
let playing = false;
let last = 0;

function load(name: string) {
  run = simulate(compile(sources, name));
  t = 0;
  $('scenario-doc').textContent = run.model.scenario.doc;
  ($('time') as HTMLInputElement).max = String(run.until);
  const floor = hasFloor(run);
  for (const b of document.querySelectorAll<HTMLButtonElement>('.views button')) if (b.dataset.view === 'floor') b.disabled = !floor;
  if (!floor && view === 'floor') view = 'dataflow';
  setView(view);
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
  const pct = (time: number) => `${(time / run.until) * 100}%`;
  $('markers').innerHTML = [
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
      return `<td class="${cls.join(' ')}" title="${esc(title)}">${row.relation === 'owns' ? '■' : '□'}</td>`;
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

function renderTrace() {
  $('count').textContent = String(run.events.length);
  $('tab-trace').innerHTML = run.events.map((e) => {
    const flags = [
      ...run.violations.filter((v) => v.start.moment === e.index).map((v) => `<div class="bad">⚠ ${esc(v.constraint)} [${esc(v.key)}] ${esc(v.detail)}</div>`),
      ...run.knowledgeViolations.filter((v) => v.event === e.index).map((v) => `<div class="odd">? outside declared knowledge, ${esc(v.module)}: ${esc(v.problems.join('; '))}</div>`),
      ...badTransitions().filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ lifecycle ${esc(transitionText(v))}: ${esc(v.problems.join('; '))}</div>`),
      ...run.driftDecisions.filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ ${esc(v.module)} decided on drift: ${esc(v.drifts.join('; '))}</div>`),
    ].join('');
    return `<div class="ev" data-t="${e.time}" data-i="${e.index}"><span>${fmt(e.time)}</span><span class="k-${e.kind}">${e.kind}</span><span>${esc(e.module ?? e.device ?? '')}</span><span>${esc(e.label)}${flags}</span></div>`;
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
  ($('time') as HTMLInputElement).value = String(t);
  $('clock').textContent = fmt(t);
  if (view === 'floor') renderLive(run, $<SVGSVGElement>('world'), t);
  if (view === 'dataflow') renderDataflow(run, $<SVGSVGElement>('dataflow'), t);
  if (view === 'state') renderState(run, $('state'), t);
  renderSystem(run, $<SVGSVGElement>('system'), t);
  renderAlerts();
  let now = -1;
  for (const e of run.events) if (e.time <= t) now = e.index;
  for (const el of $('tab-trace').children) {
    const i = Number((el as HTMLElement).dataset.i);
    el.classList.toggle('future', i > now);
    el.classList.toggle('now', i === now);
  }
}

function tick(stamp: number) {
  if (!playing) return;
  const speed = Number(($('speed') as HTMLSelectElement).value);
  t = Math.min(run.until, t + ((stamp - last) / 1000) * speed);
  last = stamp;
  frame();
  if (t >= run.until) {
    playing = false;
    $('play').textContent = 'Play';
    return;
  }
  requestAnimationFrame(tick);
}

function jump(direction: 1 | -1) {
  const times = [...new Set(run.events.filter((e) => e.kind !== 'action' && e.kind !== 'physics').map((e) => e.time))];
  const next = direction > 0 ? times.find((x) => x > t + 1e-9) : times.reverse().find((x) => x < t - 1e-9);
  t = next ?? t;
  frame();
}

function setView(next: View) {
  view = next;
  ($('world').parentElement as HTMLElement).dataset.view = view;
  $('view-doc').textContent = VIEW_DOC[view];
  for (const b of document.querySelectorAll<HTMLButtonElement>('.views button')) b.classList.toggle('on', b.dataset.view === view);
  for (const el of document.querySelectorAll<HTMLElement>('.floor-only')) el.hidden = view !== 'floor';
  if (run) frame();
}

const modelSelect = $('model') as HTMLSelectElement;
modelSelect.innerHTML = models.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('');
const select = $('scenario') as HTMLSelectElement;
function pickModel(id: string) {
  sources = models.find((m) => m.id === id)!.sources;
  select.innerHTML = scenarioNames(sources).map((name) => `<option>${esc(name)}</option>`).join('');
  load(select.value);
}
modelSelect.addEventListener('change', () => pickModel(modelSelect.value));
select.addEventListener('change', () => load(select.value));
for (const b of document.querySelectorAll<HTMLButtonElement>('.views button')) b.addEventListener('click', () => setView(b.dataset.view as View));
$('play').addEventListener('click', () => {
  playing = !playing;
  $('play').textContent = playing ? 'Pause' : 'Play';
  if (playing) {
    if (t >= run.until) t = 0;
    last = performance.now();
    requestAnimationFrame(tick);
  }
});
$('prev').addEventListener('click', () => jump(-1));
$('next').addEventListener('click', () => jump(1));
$('time').addEventListener('input', (e) => { t = Number((e.target as HTMLInputElement).value); frame(); });
$('show-map').addEventListener('change', (e) => $('world').classList.toggle('map', (e.target as HTMLInputElement).checked));
$('show-areas').addEventListener('change', (e) => $('world').classList.toggle('areas', (e.target as HTMLInputElement).checked));
for (const button of document.querySelectorAll<HTMLButtonElement>('.tabs nav button')) {
  button.addEventListener('click', () => {
    for (const other of document.querySelectorAll<HTMLButtonElement>('.tabs nav button')) other.classList.toggle('on', other === button);
    for (const tab of document.querySelectorAll<HTMLElement>('.tab')) tab.hidden = tab.id !== `tab-${button.dataset.tab}`;
  });
}
document.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-t]');
  if (target && !target.closest('select')) { t = Number(target.dataset.t); frame(); }
});

// The system view draws in screen pixels, so redraw it when its pane changes size.
new ResizeObserver(() => { if (run) renderSystem(run, $<SVGSVGElement>('system'), t); }).observe($('system'));
new ResizeObserver(() => { if (run && view === 'dataflow') renderDataflow(run, $<SVGSVGElement>('dataflow'), t); }).observe($('dataflow'));

pickModel(models[0].id);
