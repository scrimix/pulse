// Player: replays a finished run. The runtime does not know the player exists.

import { fmt } from './time.ts';
import { rereadParts, rereadText } from '../core/report.ts';
import { compile, scenarioNames, type Sources } from '../core/compile.ts';
import { thingsIn } from '../language/things.ts';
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

/**
 * The events a reader follows, one step each, also when several share a time. Playback moves through them at a
 * steady pace. A run opens with a step of its own: who and what is there, and nothing said yet.
 */
let steps: { time: number; index: number }[] = [];
const BEFORE = -1;

/** The last step that is not after this event or time. */
const stepBefore = (is: (step: { time: number; index: number }) => boolean) => Math.max(0, steps.findLastIndex(is));
/** A time's place between a step and the next. */
function within(step: number, time: number) {
  const span = (steps[step + 1]?.time ?? 0) - steps[step].time;
  return span > 0 ? Math.max(0, Math.min(0.999, (time - steps[step].time) / span)) : 0;
}
/** The position (in steps, fractional) of a time, or of an event and a time. */
function positionOf(time: number, index?: number) {
  const step = stepBefore((s) => (index === undefined ? s.time <= time : s.index <= index));
  return step + within(step, time);
}

let run!: Run;
/** Where the player is: the position in steps, the simulated time there, and the last event that has happened. */
let position = 0;
let t = BEFORE;
let now = 0;

/** Goes to a position. `index`: the event asked for, when others happen at the same time. */
function moveTo(next: number, index?: number) {
  position = Math.max(0, Math.min(steps.length - 1, next));
  const step = Math.floor(position);
  const after = steps[step + 1];
  t = steps[step].time + (after ? (position - step) * (after.time - steps[step].time) : 0);
  now = index ?? Math.max(steps[step].index, run.events.findLastIndex((e) => e.time <= t && (!after || e.index < after.index)));
}
let playing = false;
let last = 0;
/** Modules to light up while the pointer is on one. */
let focus: string[] = [];

function load(name: string) {
  run = simulate(compile(sources, name));
  steps = [{ time: BEFORE, index: 0 }, ...run.events.filter((e) => isTold(e) && e.index > 0)];
  moveTo(0);
  // The slider moves by event, like playback: a quiet day takes no more room than a busy minute.
  ($('time') as HTMLInputElement).max = String(steps.length - 1);
  speedOptions();
  problems = findProblems();
  renderCode();
  const floor = hasFloor(run);
  openViews(savedViews() ?? ['dataflow', 'code']);
  if (floor) renderStatic(run, $<SVGSVGElement>('world'));
  $('world').classList.toggle('map', ($('show-map') as HTMLInputElement).checked);
  renderMarkers();
  $('knowledge-table').innerHTML = knowledgeTable(run);
  renderTrace();
  renderProblems();
  frame();
}

function renderMarkers() {
  const pct = (time: number, index?: number) => `${(positionOf(time, index) / Math.max(1, steps.length - 1)) * 100}%`;
  const at = (time: number, index: number) => `style="left:${pct(time, index)}" data-t="${time}" data-i="${index}"`;
  // Day boundaries, so the squeezed quiet stretches stay visible.
  const days = run.until >= 2 * 86400 ? Array.from({ length: Math.floor(run.until / 86400) }, (_, k) => (k + 1) * 86400) : [];
  $('markers').classList.toggle('with-days', days.length > 0);
  // Quiet days squeeze together: label a day only if it is clear of the last label.
  const labelled = (all: number[]) => {
    let lastAt = -1;
    return all.filter((d) => {
      const at = positionOf(d) / Math.max(1, steps.length - 1);
      if (lastAt >= 0 && at - lastAt < 0.03) return false;
      lastAt = at;
      return true;
    });
  };
  $('markers').innerHTML = [
    ...labelled(days).map((d) => `<b class="day" style="left:${pct(d)}" data-t="${d}">${d / 86400}d</b>`),
    ...run.violations.map((v) => `<i class="constraint" ${at(v.start.time, v.start.moment)} title="${esc(`${v.constraint} [${v.key}] at ${fmt(v.start.time)}`)}"></i>`),
    ...run.knowledgeViolations.map((v) => `<i class="knowledge" ${at(v.time, v.event)} title="${esc(`knowledge: ${v.module} at ${fmt(v.time)}`)}"></i>`),
    ...badTransitions().map((v) => `<i class="knowledge" ${at(v.time, v.event)} title="${esc(`status: ${v.entity} at ${fmt(v.time)}`)}"></i>`),
    ...run.driftDecisions.map((v) => `<i class="knowledge" ${at(v.time, v.event)} title="${esc(`wrong copy: ${v.module} at ${fmt(v.time)}`)}"></i>`),
    ...run.rereads.map((v) => `<i class="possible" ${at(v.time, v.event)} title="${esc(`${v.use} could have changed before ${fmt(v.time)}`)}"></i>`),
    ...run.stuck.map((v) => `<i class="constraint" ${at(v.since, v.event)} title="${esc(`${v.story} waits from ${fmt(v.since)} to the end`)}"></i>`),
  ].join('');
}

const badTransitions = () => run.transitions.filter((x) => x.problems.length);
const transitionText = (v: Run['transitions'][number]) => `${v.entity}: ${show(v.from)} → ${show(v.to)}`;

/** Who an event is about: sender → receiver for a message, else the module or device. */
function who(e: Run['events'][number]) {
  const m = e.message !== undefined ? messageById.get(e.message) : undefined;
  if (e.to?.length === 1 && e.to[0] === m?.from) return `<b>${esc(m.from)}</b>`;
  if (e.to) return `<b>${esc(m?.from ?? '')}</b> → <b>${esc(e.to.join(', '))}</b>`;
  return esc(e.module ?? e.device ?? '');
}
let messageById = new Map<number, Run['messages'][number]>();

/** What happens, in order, each with what went wrong there. What is wrong before anything happens is with the start. */
function renderTrace() {
  messageById = new Map(run.messages.map((m) => [m.id, m]));
  $('count').textContent = String(run.events.length);
  $('tab-trace').innerHTML = run.events.map((e) => {
    const flags = [
      ...(e.index ? [] : run.model.findings).map((f) => `<div class="odd">? ${esc(f.subject)}: ${esc(f.detail)}</div>`),
      ...run.violations.filter((v) => v.start.moment === e.index).map((v) => `<div class="bad">⚠ ${esc(v.constraint)} [${esc(v.key)}] until ${v.end ? fmt(v.end.time) : 'the end'}: ${esc(v.detail)}</div>`),
      ...run.stuck.filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ ${esc(v.story)} waits to the end for: ${esc(v.line)}${v.held.length ? ` (not started: ${esc(v.held.join(', '))})` : ''}</div>`),
      ...run.knowledgeViolations.filter((v) => v.event === e.index).map((v) => `<div class="odd">? outside declared knowledge, ${esc(v.module)}: ${esc(v.problems.join('; '))}</div>`),
      ...badTransitions().filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ status ${esc(transitionText(v))}: ${esc(v.problems.join('; '))}</div>`),
      ...run.driftDecisions.filter((v) => v.event === e.index).map((v) => `<div class="bad">⚠ ${esc(v.module)} used a wrong copy: ${esc(v.drifts.join('; '))}</div>`),
      ...run.rereads.filter((v) => v.event === e.index).map((v) => `<div class="possible">◇ Possible: ${esc(rereadText(v))}</div>`),
    ].join('');
    const told = e.to && e.message !== undefined;
    const type = told && run.model.messages.get(run.messages[e.message!].type)?.actor ? 'action' : e.kind;
    const here = problems.filter((p) => p.event === e.index && (e.index || p.label === 'model'));
    return `<div class="ev${isTold(e) ? '' : ' device'}${here.length ? ` problem-${worst(here)}` : ''}" data-t="${e.index ? e.time : BEFORE}" data-i="${e.index}"><span>${fmt(e.time)}</span><span class="type ${type}">${type}</span><span>${e.kind === 'new' || e.kind === 'change' ? `<b>${esc(e.module ?? e.device ?? '')}</b>` : who(e)}</span><span><span class="said"${here.length ? ` data-tip="${here.map((p) => problems.indexOf(p)).join(',')}"` : ''}>${esc(told ? messageText(run, e) : e.to ? e.label.replace(/^\w+ -> | -> [\w, ]+$/g, '') : e.label)}</span>${flags}</span></div>`;
  }).join('');
}

type Severity = 'broken' | 'odd' | 'possible';
/** Where a problem shows in the code: a line of the scenario (`path` undefined) or of a file it starts from, or of the system. */
interface Place { system?: boolean; path?: string; line: number }
/** `text`: one line, for the list; `tip`: the same, laid out to be read. `source`: what the run reported. */
interface Problem { time: number; event: number; kind: Severity; label: string; text: string; tip: string; places: Place[]; source: unknown }
let problems: Problem[] = [];
const RANK: Record<Severity, number> = { broken: 0, odd: 1, possible: 2 };
/** What the chip at the top of a tip says. */
const SEVERITY: Record<Severity, string> = { broken: 'Error', odd: 'Warning', possible: 'Warning' };

/** The scenario line of an event, or of the last one before it that has a line (a constraint breaks on what a device did). */
function placeOf(event: number): Place[] {
  for (let k = Math.min(event, run.events.length - 1); k > 0; k--) {
    const e = run.events[k];
    if (e.line !== undefined) return [{ path: e.file, line: e.line }];
  }
  return [];
}
/** The line of the system file that declares something, by its first words (`constraint NotOversold`). */
function declared(words: string): Place[] {
  const k = sources.files[codeFiles(sources)[0].path].split('\n').findIndex((line) => line.trim().startsWith(words + ' ') || line.trim() === words);
  return k < 0 ? [] : [{ system: true, line: k + 1 }];
}

/** A tip: what kind of problem, a headline, then the parts. Names in `code` are set as code. */
function tip(kind: Severity, what: string, headline: string, ...parts: string[]): string {
  return `<header><span class="chip ${kind}">${SEVERITY[kind]}</span><span class="what">${esc(what)}</span></header><h4>${headline}</h4>${parts.join('')}`;
}
const code = (s: string) => `<code>${esc(s)}</code>`;
const para = (html: string) => `<p>${html}</p>`;
const bullets = (items: string[]) => `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>`;
const numbered = (items: string[]) => `<ol>${items.map((x) => `<li>${x}</li>`).join('')}</ol>`;
const or = (names: string[]) => [...new Set(names)].map(code).join(' or ');
const HOW = { made: 'is taken', changed: 'is changed', fixed: 'is fixed' } as const;

/** Somebody agreed to a value, and what came of it was worked out again afterwards. */
function rereadTip(v: Run['rereads'][number]): string {
  const facts = v.facts.map((f) => f.fact), by = v.facts.flatMap((f) => f.by);
  return tip('possible', 'could happen', `${code(v.use)} ${HOW[v.how]} from ${or(facts)} after ${esc(v.party)}'s ${code(v.answer)}`,
    numbered([`${esc(v.party)} is told ${code(v.told)}: this is what ${esc(v.party)} agrees to`, `${esc(v.party)} answers with ${code(v.answer)}`, `Only then ${code(v.use)} ${HOW[v.how]}, from ${or(facts)} as it is at that moment`]),
    para(`If ${or(by)} comes between 1 and 3, ${code(v.use)} is not what ${esc(v.party)} agreed to. It did not happen in this run, but nothing in the model stops it.`),
    `<h5>Ways out</h5>`,
    bullets([`${code(v.answer)} carries the value, and ${code(v.use)} is taken from it`, `refuse ${code(v.answer)} when the value has changed since`, `keep ${or(facts)} from changing for a while`]));
}

/** One rule, broken for one or more things: what it says, when, and the values that broke it. */
function constraintTip(all: Run['violations']): string {
  const v = all[0];
  const doc = run.model.constraints.find((c) => c.name === v.constraint)?.doc;
  const when = (x: Run['violations'][number]) => (x.end && fmt(x.end.time) === fmt(x.start.time) ? `at ${fmt(x.start.time)}` : `from ${fmt(x.start.time)} until ${x.end ? fmt(x.end.time) : 'the end of the run'}`);
  const details = [...new Set(all.map((x) => x.detail))];
  return tip('broken', `${v.kind} rule broken`, `${code(v.constraint)} is broken for ${all.map((x) => code(x.key)).join(', ')}`,
    doc ? para(esc(doc)) : '',
    para(`${[...new Set(all.map(when))].join('; ').replace(/^./, (c) => c.toUpperCase())}.`),
    ...details.map((d) => `<pre>${esc(d)}</pre>`));
}

/** Everything the run found, in order, so none of it waits to be played to be seen. */
function findProblems(): Problem[] {
  const at = (event: number, more: Place[] = []) => [...placeOf(event), ...more];
  const docOf = (name: string) => run.model.constraints.find((c) => c.name === name)?.doc;
  return [
    ...run.model.findings.map((f): Problem => ({ time: BEFORE, event: 0, kind: 'odd', label: 'model', text: `${f.subject}: ${f.detail}`, places: [], source: f,
      tip: tip('odd', 'in the model', code(f.subject), para(esc(f.detail))) })),
    ...run.violations.map((v): Problem => ({ time: v.start.time, event: v.start.moment, kind: 'broken', label: 'broken', text: `${v.constraint} [${v.key}] until ${v.end ? fmt(v.end.time) : 'the end'}: ${v.detail}`, places: at(v.start.moment, declared(`constraint ${v.constraint}`)), source: v,
      tip: constraintTip([v]) })),
    ...run.stuck.map((v): Problem => ({ time: v.since, event: v.event, kind: 'broken', label: 'stuck', text: `${v.story} waits to the end for: ${v.line}`, places: at(v.event), source: v,
      tip: tip('broken', 'stuck', `${code(v.story)} waits to the end of the run`, para(`From ${fmt(v.since)} it waits for:`), `<pre>${esc(v.line)}</pre>`,
        v.held.length ? para(`So these never start: ${v.held.map(code).join(', ')}.`) : '') })),
    ...badTransitions().map((v): Problem => ({ time: v.time, event: v.event, kind: 'broken', label: 'status', text: `${transitionText(v)}: ${v.problems.join('; ')}`, places: at(v.event), source: v,
      tip: tip('broken', 'bad status change', code(transitionText(v)), bullets(v.problems.map(esc))) })),
    ...run.driftDecisions.map((v): Problem => ({ time: v.time, event: v.event, kind: 'broken', label: 'copy', text: `${v.module} used a wrong copy: ${v.drifts.join('; ')}`, places: at(v.event), source: v,
      tip: tip('broken', 'wrong copy', `${code(v.module)} decided on a copy that was out of date`, bullets(v.drifts.map(esc))) })),
    ...run.knowledgeViolations.map((v): Problem => ({ time: v.time, event: v.event, kind: 'odd', label: 'knowledge', text: `${v.module} outside its declared knowledge: ${v.problems.join('; ')}`, places: at(v.event), source: v,
      tip: tip('odd', 'outside declared knowledge', `${code(v.module)} reads or writes what it is not declared to know`, bullets(v.problems.map(esc))) })),
    ...run.rereads.map((v): Problem => ({ time: v.time, event: v.event, kind: 'possible', label: 'possible', text: rereadText(v), places: at(v.event), source: v, tip: rereadTip(v) })),
  ].sort((a, b) => a.event - b.event);
}

/** `data-tip` for the problems some things of the run are. */
const tipFor = (...sources: unknown[]) => {
  const ks = sources.map((x) => problems.findIndex((p) => p.source === x)).filter((k) => k >= 0);
  return ks.length ? ` data-tip="${ks.join(',')}"` : '';
};

/** The worst of some problems, as a class. */
const worst = (all: Problem[]) => all.map((p) => p.kind).sort((a, b) => RANK[a] - RANK[b])[0];

/** The list, with its count on the tab. A click goes to its moment, and to its line in the code. */
function renderProblems() {
  const count = $('problem-count');
  count.textContent = String(problems.length);
  count.className = worst(problems) ?? '';
  $('tab-problems').innerHTML = problems.length
    ? problems.map((r, k) => `<div class="ev problem ${r.kind}" data-t="${r.time}" data-i="${r.event}" data-p="${k}" data-tip="${k}"><span>${r.event ? fmt(r.time) : 'start'}</span><span class="type">${r.label}</span><span>${esc(r.text)}</span></div>`).join('')
    : '<p class="muted">The run found nothing. That does not make the design right.</p>';
}

/** Whether a place is in the file the code view shows. */
const inShownFile = (place: Place) => (place.system ? codeFile === 'system' : shownPath !== false && place.path === shownPath);

/** Squiggles under the lines of the shown file that have problems, like a linter's; hover to read them. */
function markProblemLines() {
  const byLine = new Map<number, Problem[]>();
  for (const p of problems) for (const place of p.places) if (inShownFile(place)) byLine.set(place.line, [...(byLine.get(place.line) ?? []), p]);
  for (const [line, all] of byLine) {
    const el = $('code-text').querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (!el) continue;
    el.classList.add('problem', worst(all));
    el.dataset.tip = [...new Set(all)].map((p) => problems.indexOf(p)).join(',');
  }
}

/** Opens the code at a problem's first line, in the file it is in. */
function showProblem(problem: Problem) {
  showPlace(problem.places[0], true);
}
/** Shows a line in the code view, switching to its file; `open` opens the code view when it is closed. */
function showPlace(place: Place | undefined, openIt: boolean) {
  if (!place || (!openIt && !open.includes('code'))) return;
  const file = codeFiles(sources).find((f) => (place.system ? f.what === 'system' : f.what === 'scenarios' ? place.path === undefined : f.path === place.path));
  if (!file) return;
  if (!open.includes('code')) chooseViews(open.length > 1 ? [open[0], 'code'] : [...open, 'code']);
  if (codeFile !== file.what) { codeFile = file.what; renderCode(); frame(); }
  const el = $('code-text').querySelector<HTMLElement>(`[data-line="${place.line}"]`);
  el?.scrollIntoView({ block: 'center' });
  el?.classList.remove('flash');
  void el?.offsetWidth;
  el?.classList.add('flash');
}

/** Alerts over the view: constraint violations while they last, knowledge violations for a while. */
function renderAlerts() {
  const active = run.violations.filter((v) => v.start.time <= t && v.start.moment <= now && (!v.end || v.end.time > t || v.end.moment > now));
  const recent = run.knowledgeViolations.filter((v) => v.event <= now && t - v.time < KNOWLEDGE_ALERT);
  const transitions = badTransitions().filter((v) => v.event <= now && t - v.time < KNOWLEDGE_ALERT);
  const again = run.rereads.filter((v) => v.event <= now && t - v.time < KNOWLEDGE_ALERT);
  const decided = run.driftDecisions.filter((v) => v.event <= now && t - v.time < KNOWLEDGE_ALERT);
  // One box for each constraint, however many things break it.
  const broken = new Map<string, typeof active>();
  for (const v of active) broken.set(v.constraint, [...(broken.get(v.constraint) ?? []), v]);
  $('alerts').innerHTML = [
    ...run.stuck.filter((v) => v.event <= now).map((v) => `<div class="alert" data-t="${v.since}" data-i="${v.event}"${tipFor(v)}><b>⚠ ${esc(v.story)}</b> waits to the end of the run<small>${esc(v.line)}</small></div>`),
    ...[...broken].map(([name, all]) => `<div class="alert" data-t="${all[0].start.time}" data-i="${all[0].start.moment}"${tipFor(...all)}><b>⚠ ${esc(name)}</b> · ${esc(all.map((v) => v.key).join(', '))}<small>${esc(all[0].detail)}</small></div>`),
    ...recent.map((v) => `<div class="alert knowledge" data-t="${v.time}" data-i="${v.event}"${tipFor(v)}><b>${esc(v.module)}</b> read or wrote outside its declared knowledge<small>${esc(v.problems[0])}${v.problems.length > 1 ? ` (+${v.problems.length - 1})` : ''}</small></div>`),
    ...decided.map((v) => `<div class="alert knowledge" data-t="${v.time}" data-i="${v.event}"${tipFor(v)}><b>⚠ ${esc(v.module)}</b> used a wrong copy<small>${esc(v.drifts[0])}</small></div>`),
    ...again.map((v) => { const [head, tail] = rereadParts(v); return `<div class="alert possible" data-t="${v.time}" data-i="${v.event}"${tipFor(v)}><b>◇ ${esc(head)}</b><small>${esc(tail)}</small></div>`; }),
    ...transitions.map((v) => `<div class="alert knowledge" data-t="${v.time}" data-i="${v.event}"${tipFor(v)}><b>⚠ ${esc(transitionText(v))}</b> bad transition<small>${esc(v.problems[0])}</small></div>`),
  ].join('');
}

function frame() {
  ($('time') as HTMLInputElement).value = String(position);
  if (open.includes('floor')) renderLive(run, $<SVGSVGElement>('world'), t);
  if (open.includes('dataflow')) renderStories(run, $<SVGSVGElement>('dataflow'), t, focus, now, position % 1);
  if (open.includes('state')) showState();
  if (open.includes('code')) showPlayedLine();
  renderAlerts();
  $('clock').textContent = `${t < 0 ? 'start' : fmt(t)} · ${now + 1}/${run.events.length} events`;
  for (const el of $('tab-trace').children) {
    const i = Number((el as HTMLElement).dataset.i);
    el.classList.toggle('future', i > now);
    el.classList.toggle('now', i === now);
  }
  followTrace();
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
function followTrace() {
  const box = $('tab-trace');
  $('follow').hidden = following || box.hidden;
  if (!following || box.hidden) return;
  const row = box.querySelector<HTMLElement>('.ev.now');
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
  moveTo(position + dt * speed);
  last = stamp;
  frame();
  if (position >= steps.length - 1) {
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
  const next = direction > 0 ? steps.findIndex((s) => s.index > now) : steps.findLastIndex((s) => s.index < now);
  if (next >= 0) moveTo(next, steps[next].index);
  frame();
}

/** The event whose changes the state view last brought into sight. */
let shownEvent: Run['events'][number] | undefined;
function showState() {
  const el = $('state');
  renderState(run, el, t, now);
  const event = run.events[now];
  if (event === shownEvent) return;
  shownEvent = event;
  el.querySelector('td.recent')?.closest('tr')?.scrollIntoView({ block: 'nearest' });
}

/** The file the code view shows; the same one for the next model. */
let codeFile: CodeFile = 'system';
let shownLine: number | undefined;
/** The file, as an event names it: none for the scenario file itself, and no event is in the others. */
let shownPath: string | undefined | false = false;
function renderCode() {
  const files = codeFiles(sources);
  const file = files.find((f) => f.what === codeFile) ?? files[0];
  $('code-files').innerHTML = files.map((f) => `<button type="button" data-file="${f.what}"${f === file ? ' class="on"' : ''}>${esc(f.name)}</button>`).join('');
  $('code-text').innerHTML = codeLines(file.text, thingsIn(files.filter((f) => f.what !== 'system').map((f) => f.text).join('\n')));
  shownPath = file.what === 'scenarios' ? undefined : file.what.startsWith('start') && file.path;
  $('code').scrollTop = 0;
  shownLine = undefined;
  markProblemLines();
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
  const event = run.events.slice(0, now + 1).filter(isTold).at(-1);
  const line = shownPath !== false && event?.file === shownPath ? event?.line : undefined;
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
    if (view === 'floor') pane.querySelector('figcaption')!.append($('floor-options'));
    pane.querySelector('.views')!.innerHTML = viewsThere().map((v) => `<button data-view="${v}" type="button" title="${VIEW_DOC[v]}"${v === view ? ' class="on"' : ''}>${VIEW_NAME[v]}</button>`).join('')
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
  $('load-error').textContent = why === undefined ? '' : why instanceof Error ? why.message : String(why);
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
    + '<button type="button" id="help-close" title="Close (Esc)" aria-label="Close">×</button>';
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
$('time').addEventListener('input', (e) => { moveTo(Number((e.target as HTMLInputElement).value)); frame(); });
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
  if (target && !target.closest('select')) {
    const [time, index] = [Number(target.dataset.t), target.dataset.i === undefined ? undefined : Number(target.dataset.i)];
    moveTo(positionOf(time, index), index);
    // A marker or an alert brings its line in the trace into sight.
    if (!target.closest('#tab-trace')) following = true;
    frame();
    // A problem opens the code at its line; anything else shows its line if the code is open, in whichever file.
    if (target.dataset.p !== undefined) showProblem(problems[Number(target.dataset.p)]);
    else if (index !== undefined && index > 0) showPlace(placeOf(index)[0], false);
  }
});

// A problem's tip shows at once, under what it is about, and stays inside the window.
const tipBox = document.createElement('div');
tipBox.id = 'tip';
tipBox.hidden = true;
document.body.append(tipBox);
let tipOver: HTMLElement | null = null;
let tipHide: ReturnType<typeof setTimeout> | undefined;
// It stays while the mouse is on it, to read or copy it, and goes a moment after the mouse leaves both.
document.addEventListener('mouseover', (e) => {
  const keep = () => { clearTimeout(tipHide); tipHide = undefined; };
  if ((e.target as HTMLElement).closest('#tip')) { keep(); return; }
  const over = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
  if (over === tipOver) { keep(); return; }
  if (!over) {
    if (!tipBox.hidden && !tipHide) tipHide = setTimeout(() => { tipBox.hidden = true; tipOver = null; tipHide = undefined; }, 250);
    return;
  }
  clearTimeout(tipHide);
  tipHide = undefined;
  tipOver = over;
  const shown = over.dataset.tip!.split(',').map((k) => problems[Number(k)]).filter(Boolean);
  tipBox.hidden = !shown.length;
  if (!shown.length) return;
  // The breaks of one rule are told together.
  const rules = new Map<string, Run['violations']>();
  const tips: [Severity, string][] = [];
  for (const p of shown) {
    const v = run.violations.includes(p.source as Run['violations'][number]) ? p.source as Run['violations'][number] : undefined;
    if (!v) { tips.push([p.kind, p.tip]); continue; }
    if (!rules.has(v.constraint)) { rules.set(v.constraint, []); tips.push([p.kind, v.constraint]); }
    rules.get(v.constraint)!.push(v);
  }
  const html = tips.map(([kind, t]) => [kind, rules.has(t) ? constraintTip(rules.get(t)!) : t] as const);
  tipBox.innerHTML = html.slice(0, 3).map(([kind, t]) => `<section class="${kind}">${t}</section>`).join('') + (html.length > 3 ? `<p class="more">and ${html.length - 3} more in Problems</p>` : '');
  const box = (over!.closest('.line') ?? over!).getBoundingClientRect();
  const x = Math.min(Math.max(8, e.clientX - 20), innerWidth - tipBox.offsetWidth - 8);
  const below = box.bottom + 1, above = box.top - tipBox.offsetHeight - 1;
  tipBox.style.left = `${x}px`;
  tipBox.style.top = `${below + tipBox.offsetHeight < innerHeight - 8 || above < 8 ? below : above}px`;
});

// The data flow view draws in screen pixels, so redraw it when its pane changes size.
new ResizeObserver(() => { if (run && open.includes('dataflow')) frame(); }).observe($('dataflow'));

// Hovering a module lights up who it talks to.
function setFocus(next: string[]) {
  if (next.join('|') === focus.join('|')) return;
  focus = next;
  if (run && open.includes('dataflow')) renderStories(run, $<SVGSVGElement>('dataflow'), t, focus, now, position % 1);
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
