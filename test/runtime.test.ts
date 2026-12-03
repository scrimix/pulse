import { describe, expect, test } from 'vitest';
import { knowledgeMatrix } from '../src/core/report';
import { positionOf } from '../src/core/runtime';
import { run, violated } from './helpers';

describe('furniture line runtime', () => {
  test('a run is deterministic', () => {
    const strip = (r: ReturnType<typeof run>) => JSON.stringify({ events: r.events, violations: r.violations, messages: r.messages });
    expect(strip(run())).toBe(strip(run()));
  });

  test('seed 7 shuffles the arrivals; equal-time events keep scheduling order', () => {
    const r = run();
    expect(r.events.filter((e) => e.kind === 'arrival').map((e) => [e.time, e.label])).toEqual([
      [5, 'Right01 arrives at mll'], [35, 'Top01 arrives at mll'], [65, 'Left01 arrives at mll'],
    ]);
    const at0 = r.events.filter((e) => e.time === 0).map((e) => e.kind);
    expect(at0).toEqual(['start', 'decision', 'message', 'message', 'decision']);
  });

  test('the cabinet shift packs in set order and ships; two design findings remain', () => {
    const r = run();
    const packed = r.events.flatMap((e) => e.writes)
      .filter((w) => w.field === 'place' && JSON.stringify(w.after) === '{"ref":"CabinetPallet"}');
    expect(packed.map((w) => w.entity)).toEqual(['Shield01', 'Left01', 'Right01', 'Top01']);
    expect(r.views.at(-1)!.state.get('chariot')!.fields.stop).toEqual({ ref: 'output' });
    // Warehouse commands robot 1 to deliver Left01 while it still returns from storing it: Warehouse
    // has no knowledge of robot state. Machining sends Top01 to a lane robot 2 cannot reach.
    expect(violated(r)).toEqual(['OneActionPerDevice/WarehouseRobot1', 'ArmReach/WarehouseRobot2']);
    expect(r.violations[1].detail).toBe('distance(a.base, a.tool) <= a.reach: 258.909 <= 180 is false');
    expect(r.knowledgeViolations).toEqual([]);
  });

  test('positions interpolate during simulated transitions', () => {
    const r = run();
    // Right01 rides rackFeed12 from (1797, 470) to (1797, 690) at 20 units/s, from 19.333s to 30.333s.
    const mid = positionOf(r, 'Right01', 24.8333)!;
    expect(mid[0]).toBeCloseTo(1797);
    expect(mid[1]).toBeCloseTo(580, 0);
    // Parts inside the pallet move with it on the chariot deck.
    expect(positionOf(r, 'Left01', 599)).toEqual([792, 1300]);
  });

  test('each variation shows the violation it was written for', () => {
    const busy = 'OneActionPerDevice/WarehouseRobot1';
    // On the lower line robot 2 reaches the infeed, but the lower pallet robot cannot reach zone 1.
    expect(violated(run('TopToLowerLane'))).toEqual([busy, 'ArmReach/PalletRobot2']);
    expect(violated(run('StartBeforeFullSet'))).toEqual(['FullSetBeforePalletizing/CabinetPlan', busy, 'ArmReach/WarehouseRobot2']);
    expect(violated(run('PartsBeforeShield'))).toEqual([busy, 'ShieldUnderParts/Left01', 'ArmReach/WarehouseRobot2']);
    expect(violated(run('WrongPackingOrder'))).toEqual([busy, 'ArmReach/WarehouseRobot2', 'CorrectFurnitureSet/CabinetPlan']);
    const teleport = run('Teleport');
    expect(teleport.violations[0]).toMatchObject({ constraint: 'NoTeleport', key: 'Left01', detail: 'point(m) jumped from (1875, 491) to (1797, 690)' });
  });

  test('a decision based on knowledge the module lacks is a knowledge violation, and the run continues', () => {
    const r = run('PalletizationWatchesStorage');
    expect(r.knowledgeViolations).toHaveLength(1);
    expect(r.knowledgeViolations[0].module).toBe('Palletization');
    expect(r.knowledgeViolations[0].time).toBeCloseTo(106.667);
    expect(r.knowledgeViolations[0].problems).toContain('reads Left01.place = R2S1, outside its knowledge');
    expect(r.knowledgeViolations[0].problems).toContain('names place R2S1, outside the areas it knows');
    expect(r.events.at(-1)!.label).toMatch(/chariot.pos reaches/);
  });

  test('commands, sends and writes outside a module boundary are knowledge violations', () => {
    const first = (step: string) => run(undefined, {
      scenarios: (s) => s.replace('    // Packing straight from the end of the CNC line.', `    ${step}\n    // Packing straight from the end of the CNC line.`),
    }).knowledgeViolations[0];
    expect(first('Palletization: at 0.5s => WarehouseRobot1.transfer(Shield01, CabinetPallet);')).toMatchObject({
      module: 'Palletization', problems: ['commands WarehouseRobot1.transfer, which it may not command'],
    });
    expect(first('Warehouse: at 0.5s => CabinetPlan.started = true;')).toMatchObject({
      module: 'Warehouse',
      problems: [
        'writes CabinetPlan (PackingPlan), which is not knowledge it owns (CabinetPlan.started = true)',
        'names CabinetPlan (PackingPlan), which it has no knowledge about',
      ],
    });
    expect(first('Machining: at 0.5s => send Shipping.PalletReady(pallet: CabinetPallet, zone: zone1);')).toMatchObject({
      module: 'Machining',
      problems: [
        'sends PalletReady, which it does not declare',
        'names place zone1, outside the areas it knows',
      ],
    });
  });

  test('the knowledge matrix shows what each module actually used', () => {
    const rows = knowledgeMatrix(run());
    const row = (module: string, item: string) => rows.find((r) => r.module === module && r.item === item)!;
    expect(row('Palletization', 'PackingPosition').used).toEqual([
      'Part.place = CabinetPallet', 'Part.place = upperCnc.end', 'Shield.place = CabinetPallet',
    ]);
    expect(row('Warehouse', 'Blanks').used).toEqual([]);
    expect(row('Shipping', 'ShippingPosition').used).toContain('Chariot.stop');
  });
});
