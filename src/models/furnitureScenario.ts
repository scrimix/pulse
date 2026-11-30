import { mulberry32, simulate, type Ctx, type EntityDef, type Message, type Model } from '../core/sim.ts';
import { assertKnowledgeBoundaries } from '../language/knowledge.ts';
import type { MessageRoute, PulseDeclaration, PulseScenario, PulseSystem, RouteValue, ScenarioStatement } from '../language/parser.ts';
import { readFurnitureSeed, type FurnitureSet } from './furnitureSeed.ts';
import { installPalletCommands, palletCommands, palletConstraints, palletEntities } from './palletScenarioWorld.ts';
import { materialConstraints } from './materialGeometry.ts';

const WORLD = 'PhysicalLine';
const CONVEYOR = 'Conveyors';
const RACK = 'Warehouse';
const CATALOG = 'SetCatalog';
const CLOCK = 'ScenarioClock';
const CAPACITY = 'OnePackagePerSection';

type Reaction = Extract<ScenarioStatement, { kind: 'on' }>;
type Join = Extract<ScenarioStatement, { kind: 'join' }>;
type Response = Extract<ScenarioStatement, { kind: 'send' | 'on' | 'join' }>;
type Payload = Record<string, unknown>;
type PackageLocation = { section: string; position: 'entry' | 'end' };

function timeTick(seconds: number): number {
  return Math.round(seconds * 1e6);
}

function startingState(scenario: PulseScenario) {
  const values = scenario.entries.filter((entry) => entry.key === 'start');
  if (values.length !== 1 || values[0].name || values[0].values.length !== 1) {
    throw new Error(`${scenario.name} requires one start entry`);
  }
  const start = values[0].values[0];
  if (start.kind !== 'reference' || start.path.length !== 1) throw new Error(`${scenario.name} requires a starting state ID`);
  return start.path[0];
}

function fieldValue(value: Exclude<RouteValue, { kind: 'binding' }>) {
  return value.kind === 'reference' ? value.path.join('.') : value.value;
}

function routeKey(from: string, message: string, to: string) {
  return `${from}/${message}/${to}`;
}

export function runFurnitureScenario(system: PulseSystem, scenario: PulseScenario, fixture: unknown) {
  assertKnowledgeBoundaries(system);
  const { name, script } = scenario;
  const seed = readFurnitureSeed(fixture);
  const startId = startingState(scenario);
  const starting = seed.states.get(startId);
  if (!starting) throw new Error(`unknown starting state ${startId}`);
  const horizons = script.filter((step) => step.kind === 'until');
  if (horizons.length !== 1) throw new Error(`${name} requires one run until statement`);
  const horizon = timeTick(horizons[0].time) / 1e6;

  const fail = (step: ScenarioStatement, detail: string): never => {
    throw new Error(`${name}:${step.at.line}:${step.at.column}: ${detail}`);
  };
  const checkTime = (step: ScenarioStatement, seconds: number) => {
    if (timeTick(seconds) > timeTick(horizon)) fail(step, `delivery at ${seconds}s exceeds the ${horizon}s clock`);
  };
  const modules = system.declarations.filter((decl) => decl.kind === 'module' || decl.kind === 'world');
  const deviceTypes = new Map(system.declarations.filter((decl) => decl.kind === 'device').map((decl) => [decl.name, decl]));
  const devices = [...seed.devices].flatMap(([id, device]) => {
    const definition = deviceTypes.get(device.kind);
    return definition ? [{ id, kind: device.kind, definition }] : [];
  });
  const messageFields = new Map(system.declarations.filter((decl) => decl.kind === 'message')
    .map((decl) => [decl.name, new Map(decl.entries.flatMap((entry) => {
      const [type] = entry.values;
      return entry.key === 'field' && entry.name && type?.kind === 'reference'
        ? [[entry.name, type.path.join('.')] as const] : [];
    }))]));
  const interfaceMessages = (decl: PulseDeclaration, keys: string[]) => decl.entries
    .filter((entry) => keys.includes(entry.key))
    .flatMap((entry) => entry.values.flatMap((value) => value.kind === 'reference' && value.path.length === 1 ? value.path : []));
  const endpoints = new Map([
    ...modules.map((decl) => [decl.name, decl] as const),
    ...devices.map(({ id, definition }) => [id, definition] as const),
  ]);
  const receivers = new Map([...endpoints].map(([id, decl]) => [id, interfaceMessages(decl, ['receives'])]));
  const senders = new Map([...endpoints].map(([id, decl]) => [id, interfaceMessages(decl, ['sends', 'publishes'])]));
  const contexts = new Map<string, Ctx>();
  const sections = [...seed.devices].flatMap(([id, device]) => device.section ? [id] : []);
  const packageIds = [...starting.packages.keys()];
  const pendingParts = new Set(starting.pendingParts);
  const commandTypes = new Map<string, string>([['Move', 'ConveyorSection'], ...Object.entries(palletCommands)]);

  function validateRoute(step: ScenarioStatement, route: MessageRoute, match: boolean, bindings: ReadonlyMap<string, string>) {
    if (!receivers.has(route.from)) fail(step, `unknown sender ${route.from}`);
    if (!receivers.has(route.to)) fail(step, `unknown receiver ${route.to}`);
    const fields = messageFields.get(route.message) ?? fail(step, `unknown message ${route.message}`);
    if (!senders.get(route.from)?.includes(route.message)) fail(step, `${route.from} does not send ${route.message}`);
    if (!receivers.get(route.to)?.includes(route.message)) fail(step, `${route.to} does not receive ${route.message}`);
    for (const field of route.fields) {
      if (!fields.has(field.name)) fail(step, `unknown field ${route.message}.${field.name}`);
      if (!match && field.value.kind === 'binding') {
        const captured = bindings.get(field.value.name) ?? fail(step, `unbound message value $${field.value.name}`);
        const required = fields.get(field.name);
        if (captured !== required) {
          fail(step, `$${field.value.name} carries ${captured} but ${route.message}.${field.name} expects ${required}`);
        }
      }
    }
    if (match) return;
    for (const field of fields.keys()) {
      if (!route.fields.some((entry) => entry.name === field)) fail(step, `missing field ${route.message}.${field}`);
    }
    const receiver = endpoints.get(route.to);
    if (receiver?.kind === 'device' && commandTypes.get(route.message) !== receiver.name) {
      fail(step, `${route.to}.${route.message} has no scenario implementation`);
    }
    if (route.message === 'Move') {
      const pkg = route.fields.find((field) => field.name === 'package')?.value;
      if (pkg && pkg.kind !== 'binding' && !packageIds.includes(String(fieldValue(pkg)))) {
        fail(step, `unknown package ${fieldValue(pkg)} in ${startId}`);
      }
    }
  }

  const reactions = new Map<string, Reaction[]>();
  const joins: { step: Join; pending: MessageRoute[] }[] = [];
  const scheduled: Extract<ScenarioStatement, { kind: 'send' }>[] = [];
  const admissions: { part: string; source: string; time: number }[] = [];
  for (const step of script) {
    if (step.kind === 'send') {
      checkTime(step, step.time);
      validateRoute(step, step.route, false, new Map());
      scheduled.push(step);
    } else if (step.kind === 'on') {
      const bindings = new Map<string, string>();
      validateRoute(step, step.match, true, bindings);
      for (const { name, value } of step.match.fields) {
        if (value.kind !== 'binding') continue;
        const type = messageFields.get(step.match.message)!.get(name)!;
        if (bindings.has(value.name) && bindings.get(value.name) !== type) fail(step, `$${value.name} binds incompatible field types`);
        bindings.set(value.name, type);
      }
      validateRoute(step, step.route, false, bindings);
      const { from, message, to } = step.match;
      const key = routeKey(from, message, to);
      const matching = reactions.get(key) ?? [];
      matching.push(step);
      reactions.set(key, matching);
    } else if (step.kind === 'join') {
      for (const pattern of step.matches) {
        validateRoute(step, pattern, true, new Map());
        if (pattern.fields.some(({ value }) => value.kind === 'binding')) fail(step, 'on all matches use explicit values');
      }
      validateRoute(step, step.route, false, new Map());
      joins.push({ step, pending: [...step.matches] });
    } else if (step.kind === 'arrivals') {
      const batch = seed.batches.get(step.batch) ?? fail(step, `unknown arrival batch ${step.batch}`);
      if (!Number.isSafeInteger(step.seed) || step.seed < 0 || step.seed > 0xffffffff) fail(step, 'seed must be a 32-bit unsigned integer');
      if (step.every <= 0) fail(step, 'arrival interval must be positive');
      const shuffled = [...batch.parts];
      const random = mulberry32(step.seed);
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      shuffled.forEach((part, index) => {
        if (!pendingParts.delete(part)) fail(step, `part ${part} is not pending in ${startId} or was already seeded`);
        const time = step.time + index * step.every;
        checkTime(step, time);
        admissions.push({ part, source: batch.source, time });
      });
    }
  }
  function send(step: Response, delay: number, bindings = new Map<string, unknown>()) {
    const { route } = step;
    const values: Payload = Object.fromEntries(route.fields.map(({ name, value }) =>
      [name, value.kind === 'binding' ? bindings.get(value.name) : fieldValue(value)]));
    if (route.message === 'Move') {
      if (typeof values.package !== 'string' || !packageIds.includes(values.package)) fail(step, `unknown package ${values.package} in ${startId}`);
    }
    contexts.get(route.from)!.send(route.to, route.message, values, delay);
  }

  function match(pattern: MessageRoute, msg: Message) {
    if (pattern.from !== msg.from || pattern.to !== msg.to || pattern.message !== msg.type) return;
    const body = msg.payload as Payload | undefined;
    const bindings = new Map<string, unknown>();
    for (const { name, value } of pattern.fields) {
      if (!body || !Object.hasOwn(body, name)) return;
      if (value.kind === 'binding') {
        if (bindings.has(value.name) && bindings.get(value.name) !== body[name]) return;
        bindings.set(value.name, body[name]);
      } else if (fieldValue(value) !== body[name]) return;
    }
    return bindings;
  }

  // Every matching delivery can trigger a reaction and becomes its causal event in the trace.
  function observe(ctx: Ctx, msg: Message) {
    for (const step of reactions.get(routeKey(msg.from, msg.type, msg.to)) ?? []) {
      const bindings = match(step.match, msg);
      if (bindings && timeTick(ctx.now() + step.delay) <= timeTick(horizon)) send(step, step.delay, bindings);
    }
    for (const { step, pending } of joins) {
      const index = pending.findIndex((pattern) => match(pattern, msg) !== undefined);
      if (index < 0) continue;
      pending.splice(index, 1);
      if (!pending.length && timeTick(ctx.now() + step.delay) <= timeTick(horizon)) send(step, step.delay);
    }
  }

  const partPackages = new Map([...starting.packages].flatMap(([id, pkg]) => pkg.parts.map((part) => [part, id] as const)));
  const entities: EntityDef[] = [
    ...[...seed.furnitureSets].map(([id, definition]) => ({ id, kind: 'FurnitureSet', owner: CATALOG, state: { ...definition } })),
    ...[...seed.shields].map(([id, { stack }]) => ({ id, kind: 'Shield', owner: WORLD, state: { arrivedAt: null, location: { device: stack } } })),
    ...[...seed.parts].map(([id, blank]) => ({
      id, kind: 'Part', owner: WORLD,
      state: { blank, actualMilling: null, arrivedAt: null, location: partPackages.has(id) ? { package: partPackages.get(id) } : null },
    })),
    ...[...seed.devices].map(([id, device]) => ({
      id, kind: device.kind, owner: WORLD,
      state: { rack: device.rack, position: device.position, point: device.point, dock: device.dock, reach: device.reach, ...device.section,
        ...(device.kind === 'Robot' ? { phase: 'Idle', role: device.role, zones: device.zones } : {}),
        ...(device.rail ? { location: { at: device.rail.startAt }, motion: null, enabled: false, deckEnabled: false, loading: null } : {}) },
    })),
    ...[...starting.packages].map(([id, pkg]) => ({
      id, kind: 'Package', owner: WORLD, state: { location: { section: pkg.section, position: pkg.position } },
    })),
    ...palletEntities(starting),
  ];

  function travel(ctx: Ctx, pkg: string) {
    const section = ctx.module;
    const device = ctx.see(section);
    if (!device.enabled) return;
    const duration = device.travelSeconds as number;
    ctx.set(pkg, { motion: { path: device.path, start: ctx.now(), end: ctx.now() + duration } });
    ctx.after(duration, `${pkg} reaches end of ${section}`, () => {
      ctx.set(pkg, { location: { section, position: 'end' } satisfies PackageLocation, motion: null });
      ctx.send(CONVEYOR, 'AtSectionEnd', { package: pkg });
    });
  }

  function conveyorBehavior(ctx: Ctx) {
    const from = ctx.module;
    ctx.on('Move', (msg) => {
      const { package: pkg } = msg.payload as { package: string };
      const location = ctx.see(pkg).location as PackageLocation;
      const to = ctx.see(from).next as string | null;
      if (location.section !== from || location.position !== 'end') throw new Error(`Move needs ${pkg} at the end of ${from} at ${ctx.now()}s`);
      if (!to) throw new Error(`no next section for ${from}`);
      if (!ctx.see(to).enabled) throw new Error(`Move into disabled section ${to} needs a model rule`);
      const next = contexts.get(to);
      if (!next) throw new Error(`no conveyor endpoint for ${to}`);
      ctx.set(pkg, { location: { section: to, position: 'entry' } satisfies PackageLocation });
      ctx.send(msg.from, 'TransferResult', { package: pkg, to });
      travel(next, pkg);
      observe(ctx, msg);
    });
    for (const [id, pkg] of starting!.packages) {
      if (pkg.section === from && pkg.position === 'entry') travel(ctx, id);
    }
  }

  function sourceBehavior(ctx: Ctx) {
    for (const { part, time, source } of admissions) {
      if (source !== ctx.module) continue;
      ctx.after(time, `${part} arrives at ${source}`, () => {
        const blank = ctx.see(part).blank;
        ctx.set(part, { location: { source }, arrivedAt: ctx.now() });
        ctx.send(RACK, 'PartArrived', { part, blank });
      });
    }
  }

  function catalogBehavior(ctx: Ctx) {
    ctx.on('RequestComponent', (msg) => {
      const { set, component, request } = msg.payload as { set: string; component: string; request: string };
      if (!seed.furnitureSets.has(set)) throw new Error(`unknown furniture set ${set}`);
      const components = ctx.see(set).components as FurnitureSet['components'];
      const spec = components.find(({ id }) => id === component);
      if (!spec) throw new Error(`furniture set ${set} has no component ${component}`);
      ctx.send(msg.from, 'ComponentSpec', { set, component, request, blank: spec.blank, millingLayout: spec.millingLayout });
      observe(ctx, msg);
    });
  }

  const loads = [...packageIds, ...seed.parts.keys()];
  const occupants = (section: string, get: (entity: string) => Readonly<Record<string, unknown>>) =>
    loads.filter((id) => (get(id).location as PackageLocation | null)?.section === section);
  const model: Model = {
    id: `${system.name}.${name}`, title: name, summary: 'Furniture line scenario',
    entities,
    assumptions: [],
    modules: [
      ...modules.map((decl) => ({
        id: decl.name, label: decl.name, world: decl.kind === 'world',
        setup(ctx: Ctx) {
          contexts.set(decl.name, ctx);
          if (decl.name === CATALOG) catalogBehavior(ctx);
          else for (const type of receivers.get(decl.name) ?? []) ctx.on(type, (msg) => observe(ctx, msg));
        },
      })),
      ...devices.map(({ id, kind }) => ({
        id, label: id, world: true,
        setup(ctx: Ctx) {
          contexts.set(id, ctx);
          if (kind === 'ConveyorSection') conveyorBehavior(ctx);
          else if (kind === 'Source') sourceBehavior(ctx);
          installPalletCommands(ctx, kind, seed, starting, observe);
        },
      })),
      {
        id: CLOCK, label: CLOCK,
        setup() {
          for (const action of scheduled) send(action, action.time);
        },
      },
    ],
    constraints: [{
      id: CAPACITY, label: 'One package per section', kind: 'resource', entities: sections,
      check(get) {
        return sections.flatMap((section) => {
          const packages = occupants(section, get);
          return packages.length > 1 ? [{ key: section, detail: `${section} contains ${packages.join(', ')}`, entities: [section, ...packages] }] : [];
        });
      },
    }, ...palletConstraints(seed, starting), ...materialConstraints(seed,
      new Set([...seed.parts.keys(), ...seed.shields.keys(), ...packageIds, ...starting.pallets.keys()]))],
  };
  return simulate(model, { until: horizon, maxEvents: 100_000 });
}
