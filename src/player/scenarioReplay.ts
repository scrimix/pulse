import { stateAt } from '../core/sim';
import { parsePulse, parseScenarios } from '../language/parser';
import { runFurnitureScenario } from '../models/furnitureScenario';
import modelSource from '../models/furniture-line.pulse?raw';
import scenarioSource from '../models/furniture-line.scenario.pulse?raw';
import seedSource from '../models/furniture-line.seed.json?raw';
import { renderFactoryMap } from './factoryMap';
import { escape, getDeliveries, recentDeliveries, renderSystemLayout, renderWorldState, systemChannels } from './scenarioLayouts';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const seconds = (value: number) => `${value.toFixed(2)}s`;

export function mountScenarioReplay() {
  const [scenario] = parseScenarios(scenarioSource).scenarios;
  const source = parsePulse(modelSource);
  const run = runFurnitureScenario(source, scenario, JSON.parse(seedSource));
  const deliveries = getDeliveries(run);
  const channels = systemChannels(deliveries, source.declarations.filter(({ kind }) => kind === 'module').map(({ name }) => name));
  $('scenario-world-map').innerHTML = renderFactoryMap(run.model.entities);
  const eventTimes = [...new Set([
    0, ...deliveries.map((event) => event.time), ...run.snapshots.map((snapshot) => snapshot.time), run.until,
  ])].sort((a, b) => a - b);
  const reversedTimes = [...eventTimes].reverse();
  const rows = [
    ...deliveries.map((event) => ({
      time: event.time, order: event.id * 2, event, detail: '',
      title: event.message.type, route: `${event.message.from} → ${event.message.to}`,
    })),
    ...run.violations.map((violation) => ({
      time: violation.start, order: violation.startEvent * 2 + 1, event: null, detail: violation.detail,
      title: 'SystemError', route: violation.constraint,
    })),
  ].sort((a, b) => a.time - b.time || a.order - b.order);
  const plans = run.model.entities.filter(({ kind }) => kind === 'PackingPlan');
  const rail = $('scenario-events');
  const timeInput = $<HTMLInputElement>('scenario-time');
  const playButton = $<HTMLButtonElement>('scenario-play');
  const systemLayout = $('scenario-system');
  const worldState = $('scenario-world-state');

  let time = 0;
  let previous = 0;
  let selected: number | null = null;
  let playing = false;
  let frameRequest = 0;
  let shown = -1;
  let renderedSelection: number | null = null;
  let lastSnapshot = Number.NEGATIVE_INFINITY;

  timeInput.max = String(run.until);
  rail.innerHTML = rows.map((row, i) => `<button class="scenario-event${row.event ? '' : ' error'}" data-row="${i}">
    <time>${seconds(row.time)}</time><span><strong>${escape(row.title)}</strong><small>${escape(row.route)}</small></span></button>`).join('');
  const rowButtons = [...rail.querySelectorAll<HTMLButtonElement>('button')];

  function render() {
    const snapshot = stateAt(run, time);
    const active = run.violations.filter((v) => v.start <= time && (v.end === null || time < v.end));
    const row = selected === null ? null : rows[selected];
    systemLayout.innerHTML = renderSystemLayout(channels, recentDeliveries(deliveries, time), time, row?.event?.id ?? null, new Set(active.flatMap(({ entities }) => entities)));
    worldState.innerHTML = renderWorldState(run, snapshot, time, active);
    if (snapshot.event !== lastSnapshot) {
      lastSnapshot = snapshot.event;
      $('scenario-pallet').textContent = plans.map((plan) => {
        const { package: id, parts } = snapshot.state[plan.id] as { package: string; parts: string[] };
        const pallet = snapshot.state[id];
        const packed = pallet.packingHistory as string[];
        if (pallet.complete) {
          const { device } = pallet.location as { device: string };
          const carrier = snapshot.state[device];
          const stop = (carrier?.location as { at?: string } | undefined)?.at;
          const travellingTo = (carrier?.motion as { to?: string } | null | undefined)?.to;
          const where = travellingTo ? `${device} → ${travellingTo}` : stop ? `${device} at ${stop}` : device;
          return `${id} · ${packed.join(' → ')} · ${where}`;
        }
        if (pallet.started) return `${id} · ${packed.length}/${parts.length} packed${packed.length ? ` · ${packed.join(' → ')}` : ''}`;
        const stored = parts.filter((part) => (snapshot.state[part].location as { slot?: string } | null)?.slot).length;
        return `${id} · ${stored}/${parts.length} parts stored`;
      }).join(' | ');
    }

    const firstFuture = rows.findIndex((record) => record.time > time);
    const visible = (firstFuture < 0 ? rows.length : firstFuture) - 1;
    $('scenario-errors').textContent = active.length ? active.map(({ detail }) => detail).join(' · ') : '';
    if (visible !== shown || renderedSelection !== selected) {
      shown = visible;
      renderedSelection = selected;
      $('scenario-count').textContent = `${shown + 1}/${rows.length}`;
      rowButtons.forEach((button, index) => {
        button.hidden = index > shown;
        button.classList.toggle('selected', index === selected);
      });
      const cause = row?.event?.cause != null ? run.trace[row.event.cause] : undefined;
      const trigger = cause?.message ? `${cause.message.from} → ${cause.message.type} → ${cause.message.to}` : cause?.label;
      const writes = row?.event?.writes.length ? row.event.writes : cause?.writes ?? [];
      const payload = row?.event ? JSON.stringify(row.event.message.payload, null, 2) : row?.detail;
      $('scenario-detail').innerHTML = row ? `<strong>${escape(row.title)} · ${seconds(row.time)}</strong>
        <pre>${escape(payload ?? '')}</pre>
        ${cause ? `<p class="muted">Triggered by ${escape(trigger)} at ${seconds(cause.time)}</p>` : ''}
        ${writes.length ? `<strong>${row.event?.writes.length ? 'State changes' : 'State changes at the cause'}</strong><pre>${escape(writes.map(({ entity, field, after }) => `${entity}.${field} = ${JSON.stringify(after)}`).join('\n'))}</pre>` : ''}`
        : '<span class="muted">Select a message to inspect its payload.</span>';
      if (playing) rail.scrollTop = rail.scrollHeight;
    }
    $('scenario-clock').textContent = `${seconds(time)} / ${seconds(run.until)}`;
    timeInput.value = String(time);
    playButton.textContent = playing ? 'Pause' : time >= run.until ? 'Replay' : 'Play';
  }

  function stop() {
    playing = false;
    cancelAnimationFrame(frameRequest);
    previous = 0;
  }

  function advance(now: number) {
    if (!playing) return;
    if (previous) time = Math.min(run.until, time + (now - previous) * Number($<HTMLSelectElement>('scenario-speed').value) / 1000);
    previous = now;
    if (time >= run.until) stop();
    render();
    if (playing) frameRequest = requestAnimationFrame(advance);
  }

  function seek(target: number) {
    stop();
    time = target;
    selected = null;
    render();
  }

  playButton.onclick = () => {
    if (playing) stop();
    else {
      if (time >= run.until) time = 0;
      selected = null;
      playing = true;
      frameRequest = requestAnimationFrame(advance);
    }
    render();
  };
  timeInput.oninput = () => seek(Number(timeInput.value));
  $('scenario-prev').onclick = () => seek(reversedTimes.find((value) => value < time - 1e-6) ?? 0);
  $('scenario-next').onclick = () => seek(eventTimes.find((value) => value > time + 1e-6) ?? run.until);
  rail.onclick = (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-row]');
    if (!button) return;
    const index = Number(button.dataset.row);
    stop();
    selected = index;
    time = rows[index].time;
    render();
  };
  render();
}
