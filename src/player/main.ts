// Player: replays a finished run. The runtime has no knowledge of the player.

import { causalChain, simulate, stateAt, type Run, type TraceEntry, type Violation } from '../core/sim';
import { coherence, type Coherence } from '../core/coherence';
import { palletizerSteps, type VIEW } from '../models/palletizer';
import { renderCell } from './palletView';
import { mountScenarioReplay } from './scenarioReplay';
import { indexGraph, renderGraph, type GraphIndex } from './graph';

const UNTIL = 900;
const steps = palletizerSteps();

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (t: number) => `${t.toFixed(1)}s`;
const short = (v: unknown) => {
  const s = JSON.stringify(v);
  return s && s.length > 90 ? s.slice(0, 87) + '…' : s;
};

let stepIndex = 0;
let seed = 7;
let run!: Run;
let coh!: Coherence;
let graph!: GraphIndex;
let changeTimes: number[] = [];
let t = 0;
let playing = false;
let speed = 4;
let selected: { kind: 'event'; id: number } | { kind: 'violation'; index: number } | null = null;
let lastPanels = -1;

function load() {
  run = simulate(steps[stepIndex].model, { until: UNTIL, seed });
  coh = coherence(run);
  graph = indexGraph(run);
  changeTimes = [...new Set(run.snapshots.map((s) => s.time))];
  selected = null;
  t = Math.min(t, UNTIL);
  $('steps').innerHTML = steps
    .map((s, i) => `<button data-step="${i}" class="${i === stepIndex ? 'on' : ''}">${esc(s.model.title)}</button>`)
    .join('');
  $('rationale').textContent = steps[stepIndex].rationale;
  renderStatic();
  lastPanels = -1;
  frame();
}

const activeAt = (time: number) => run.violations.filter((v) => v.start <= time && (v.end === null || time < v.end));

function renderStatic() {
  const { model } = run;
  const definition = (world: boolean) => model.modules.filter((m) => Boolean(m.world) === world)
    .map((m) => {
      const owned = model.entities.filter((e) => e.owner === m.id).map((e) => e.id);
      const state = owned.length ? `<p class="muted">Owns ${esc(owned.join(', '))}</p>` : '';
      const rules = m.notes?.length ? `<ul>${m.notes.map((note) => `<li>${esc(note)}</li>`).join('')}</ul>` : '';
      return `<div class="definition"><h3>${esc(m.label)}</h3>${state}${rules}</div>`;
    })
    .join('');
  $('system-summary').textContent = model.summary;
  $('system-definition').innerHTML = definition(false);
  $('world-definition').innerHTML = definition(true);

  // Timeline: one row per constraint, red bands where it was violated.
  const pct = (x: number) => `${(x / UNTIL) * 100}%`;
  $('timeline').innerHTML =
    run.model.constraints
      .map((c) => {
        const bands = run.violations
          .filter((v) => v.constraint === c.id)
          .map((v) => `<div class="tl-band" style="left:${pct(v.start)};width:${pct((v.end ?? UNTIL) - v.start)}"></div>`)
          .join('');
        return `<div class="tl-row"><span title="${esc(c.label)}">${esc(c.label)}</span><div class="tl-track">${bands}</div></div>`;
      })
      .join('') + `<div class="tl-row"><span></span><div class="tl-track" id="tl-time" style="background:none"><div class="tl-head" id="tl-head"></div></div></div>`;

  // Coherence: findings + matrix of measured access.
  const findings = coh.findings.length
    ? coh.findings
        .map((f) => `<div class="finding ${f.severity}"><span class="badge">${f.kind}</span>${esc(f.text)}</div>`)
        .join('')
    : `<p class="muted">No shared writers, foreign writes, hidden coupling or duplicated decision inputs observed.</p>`;
  const sys = coh.modules;
  const worldIds = new Set(run.model.modules.filter((m) => m.world).map((m) => m.id));
  const shown = coh.fields.filter((f) => sys.some((m) => !worldIds.has(m) && (coh.cell(m, f).r || coh.cell(m, f).w)));
  const hidden = coh.fields.length - shown.length;
  const matrix = `<table class="matrix"><tr><th>state</th>${sys.map((m) => `<th>${esc(m)}</th>`).join('')}</tr>${shown
    .map(
      (f) =>
        `<tr><td>${esc(f)}</td>${sys
          .map((m) => {
            const c = coh.cell(m, f);
            return `<td class="${c.own ? 'own' : ''}">${c.w ? '<span class="w">W</span>' : ''}${c.r ? '<span class="r">R</span>' : ''}</td>`;
          })
          .join('')}</tr>`,
    )
    .join('')}</table><p class="muted">Green cell = owner. R = read, W = write, as observed in this run. ${hidden} fields touched only by world modules are hidden.</p>`;
  $('coherence').innerHTML = findings + matrix;

  $('assumptions').innerHTML = run.model.assumptions
    .map((a) => `<div class="assume"><span class="badge ${a.status === 'hole' ? 'hole' : ''}">${a.status === 'hole' ? 'hole' : a.kind}</span><span>${esc(a.text)}</span></div>`)
    .join('');
}

function renderPanels() {
  const active = activeAt(t);
  $('constraints').innerHTML = `<div class="list">${run.model.constraints
    .map((c) => {
      const vs = run.violations.map((v, i) => ({ v, i })).filter(({ v }) => v.constraint === c.id);
      const bad = active.some((v) => v.constraint === c.id);
      const chips = vs
        .slice(0, 40)
        .map(
          ({ v, i }) =>
            `<span class="vchip ${active.includes(v) ? 'open' : ''}" data-violation="${i}" title="${esc(v.detail)}">${fmt(v.start)}</span>`,
        )
        .join('');
      return `<div class="item"><div class="c-head"><span class="dot ${bad ? 'bad' : ''}"></span>${esc(c.label)}
        <span class="badge">${c.kind}</span><span class="count">${vs.length ? `${vs.length}×` : 'ok'}</span></div>
        ${vs.length ? `<div class="vlist">${chips}${vs.length > 40 ? `<span class="muted">+${vs.length - 40}</span>` : ''}</div>` : ''}</div>`;
    })
    .join('')}</div>`;

  const recent: TraceEntry[] = [];
  for (let i = run.trace.length - 1; i >= 0 && recent.length < 60; i--) {
    const e = run.trace[i];
    if (e.time > t) continue;
    if (e.writes.length || e.message) recent.push(e);
  }
  $('trace').innerHTML = recent
    .map((e) => {
      const sel = selected?.kind === 'event' && selected.id === e.id ? 'sel' : '';
      const what = e.message
        ? `<span class="msg">${esc(e.message.from)} → ${esc(e.message.type)} ${esc(short(e.message.payload))}</span>`
        : `${esc(e.label)} <span class="w">${esc(e.writes.map((w) => `${w.entity}.${w.field}`).join(', '))}</span>`;
      return `<div class="ev ${sel}" data-event="${e.id}"><span class="t">${fmt(e.time)}</span><span class="m">${esc(e.module)}</span><span>${what}</span></div>`;
    })
    .join('');

  renderInspector();
}

function describe(e: TraceEntry): string {
  const head = e.message
    ? `<b>${esc(e.module)}</b> receives <span class="msg">${esc(e.message.type)}</span> from ${esc(e.message.from)}`
    : `<b>${esc(e.module)}</b> ${esc(e.label)}`;
  const reads = e.reads.length
    ? `reads ${e.reads
        .map((r) => `<span class="f">${esc(r.field)}</span>${r.writtenBy !== null ? ` <a data-event="${r.writtenBy}">(set @${fmt(run.trace[r.writtenBy].time)})</a>` : ''}`)
        .join(', ')}\n`
    : '';
  const writes = e.writes.map((w) => `<span class="f">${esc(w.entity)}.${esc(w.field)}</span> := ${esc(short(w.after))}`).join('\n');
  const payload = e.message ? `payload ${esc(short(e.message.payload))}\n` : '';
  return `<div class="link">${fmt(e.time)} · ${head}<div class="kv">${payload}${reads}${writes}</div></div>`;
}

function renderInspector() {
  const el = $('inspector');
  if (!selected) {
    el.innerHTML = '<p class="muted">Click a violation or trace event to see its causal chain.</p>';
    return;
  }
  if (selected.kind === 'violation') {
    const v = run.violations[selected.index];
    const c = run.model.constraints.find((c) => c.id === v.constraint)!;
    el.innerHTML = `<p><span class="dot bad" style="display:inline-block"></span> <b>${esc(c.label)}</b><br>${esc(v.detail)}<br>
      <span class="muted">${fmt(v.start)} → ${v.end === null ? 'still violated at end of run' : fmt(v.end)}</span></p>
      <p class="muted">Causal chain (newest first): the event that broke it, and what scheduled or sent each step.</p>
      <div class="chain">${causalChain(run, v.startEvent).map(describe).join('')}</div>`;
  } else {
    el.innerHTML = `<p class="muted">Event and its causal chain (newest first).</p><div class="chain">${causalChain(run, selected.id).map(describe).join('')}</div>`;
  }
}

function frame() {
  const snap = stateAt(run, t);
  const active = activeAt(t);
  const view = run.model.view as typeof VIEW;
  const space = $<SVGSVGElement>('space');
  space.setAttribute('viewBox', `0 0 ${view.width} ${view.height}`);
  space.innerHTML = renderCell(view, snap.state, t, active);

  const badEntities = new Set(active.flatMap((v) => v.entities));
  const badModules = new Set<string>();
  for (const f of coh.findings) if (f.severity === 'error') f.modules.forEach((m) => badModules.add(m));
  const g = $<SVGSVGElement>('graph');
  g.setAttribute('viewBox', `-20 0 ${graph.width + 40} ${graph.height}`);
  g.innerHTML = renderGraph(run, graph, t, badEntities, badModules);

  $('tl-head').style.left = `${(t / UNTIL) * 100}%`;
  $('time').textContent = `t = ${fmt(t)} / ${UNTIL}s · ${active.length} active violation${active.length === 1 ? '' : 's'}`;
  $('play').textContent = playing ? '⏸' : '▶';

  const bucket = Math.floor(t * 4);
  if (bucket !== lastPanels) {
    lastPanels = bucket;
    renderPanels();
  }
}

function seek(time: number) {
  t = Math.max(0, Math.min(UNTIL, time));
  frame();
}

let last = performance.now();
function loop(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  if (playing) {
    t += dt * speed;
    if (t >= UNTIL) {
      t = UNTIL;
      playing = false;
    }
    frame();
  }
  requestAnimationFrame(loop);
}

const stepTo = (dir: 1 | -1) => {
  playing = false;
  const next = dir > 0 ? changeTimes.find((c) => c > t + 1e-9) : [...changeTimes].reverse().find((c) => c < t - 1e-9);
  seek(next ?? (dir > 0 ? UNTIL : 0));
};

$('play').onclick = () => {
  if (t >= UNTIL) t = 0;
  playing = !playing;
  frame();
};
$('reset').onclick = () => {
  playing = false;
  seek(0);
};
$('prev').onclick = () => stepTo(-1);
$('next').onclick = () => stepTo(1);
$<HTMLSelectElement>('speed').onchange = (e) => (speed = Number((e.target as HTMLSelectElement).value));
$<HTMLInputElement>('seed').onchange = (e) => {
  seed = Number((e.target as HTMLInputElement).value) || 1;
  load();
};
$('steps').onclick = (e) => {
  const b = (e.target as HTMLElement).closest('[data-step]') as HTMLElement | null;
  if (!b) return;
  stepIndex = Number(b.dataset.step);
  load();
};
$('timeline').onclick = (e) => {
  const track = $('tl-time').getBoundingClientRect();
  seek(((e.clientX - track.left) / track.width) * UNTIL);
};
document.body.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('[data-violation],[data-event]') as HTMLElement | null;
  if (!el) return;
  if (el.dataset.violation !== undefined) {
    const v: Violation = run.violations[Number(el.dataset.violation)];
    selected = { kind: 'violation', index: Number(el.dataset.violation) };
    playing = false;
    seek(v.start);
  } else {
    selected = { kind: 'event', id: Number(el.dataset.event) };
  }
  lastPanels = -1;
  frame();
});
document.addEventListener('keydown', (e) => {
  if (!$<HTMLDetailsElement>('experiment').open || !$("experiment").contains(e.target as Node) || (e.target as HTMLElement).tagName === 'INPUT') return;
  if (e.key === ' ') {
    e.preventDefault();
    $('play').click();
  } else if (e.key === 'ArrowRight') stepTo(1);
  else if (e.key === 'ArrowLeft') stepTo(-1);
  else if (e.key === 'Home') $('reset').click();
});

mountScenarioReplay();
load();
requestAnimationFrame(loop);
