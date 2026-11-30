import type { EntityDef } from '../core/sim';
import { factoryLayout, factoryRobotPositions, palletizingZones } from '../models/factoryLayout';

function belt(x: number, y: number, width: number, height: number, fill = '#7d8d95'): string {
  const horizontal = width >= height;
  const length = horizontal ? width : height;
  const rollers = Array.from({ length: Math.floor((length - 10) / 9) }, (_, index) => {
    const offset = 9 + index * 9;
    return horizontal
      ? `<line x1="${x + offset}" y1="${y + 4}" x2="${x + offset}" y2="${y + height - 4}"/>`
      : `<line x1="${x + 4}" y1="${y + offset}" x2="${x + width - 4}" y2="${y + offset}"/>`;
  });
  return `<g><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="2" fill="${fill}" stroke="#36454b" stroke-width="2"/>
    <g stroke="#e5ece8" stroke-width="2" opacity=".62">${rollers.join('')}</g></g>`;
}

function robot(x: number, y: number, facesDown: boolean, id: string): string {
  const direction = facesDown ? 1 : -1;
  const at = (dx: number, dy: number) => `${x + dx} ${y + dy * direction}`;
  return `<g><title>${id}</title>
    <rect x="${x - 13}" y="${y - 13}" width="26" height="26" rx="4" fill="#879493" stroke="#344448" stroke-width="2"/>
    <path d="M${at(-4, 4)} L${at(-5, -7)} L${at(15, 7)} L${at(24, 14)} L${at(16, 20)} L${at(4, 13)}Z" fill="#cf772e" stroke="#594231" stroke-width="2" stroke-linejoin="round"/>
    <path d="M${at(12, 16)} L${at(20, 11)} L${at(24, 16)} L${at(11, 34)} L${at(2, 29)}Z" fill="#e8a757" stroke="#594231" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="${x}" cy="${y}" r="7" fill="#c1ccca" stroke="#45565b" stroke-width="2"/>
    <circle cx="${x + 19}" cy="${y + 14 * direction}" r="5" fill="#c1ccca" stroke="#45565b" stroke-width="2"/>
    <path d="M${at(0, 35)} L${at(3, 27)} L${at(13, 31)} L${at(10, 39)}Z" fill="#54656d" stroke="#29393e" stroke-width="2"/>
  </g>`;
}

function rack({ label, x, y }: typeof factoryLayout.racks[number]): string {
  const dividers = [-17, 0, 17].map((offset) => `<path d="M${x + offset} ${y - 13}v26"/>`);
  return `<g><rect x="${x - 34}" y="${y - 14}" width="68" height="28" rx="3" fill="#c7f2ee" stroke="#277777" stroke-width="2"/>
    <g stroke="#669b99">${dividers.join('')}</g>
    <rect x="${x - 13}" y="${y - 8}" width="26" height="16" rx="2" fill="#eefaf7"/>
    <text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="750">${label}</text></g>`;
}

export function renderFactoryMap(entities: EntityDef[]): string {
  const { storage, overheadStrip, racks, cncLanes, rail, shieldStacks, width, height } = factoryLayout;
  const robots = factoryRobotPositions(entities);
  const dock = entities.find(({ id }) => id === 'zone1')?.state.dock as { x: number; y: number } | undefined;
  const outfeeds = entities.filter(({ id }) => id === 'upperLane' || id === 'lowerLane').flatMap(({ state }) => {
    const path = state.path as { x: number; y: number }[];
    const from = path.at(-2);
    const to = path.at(-1);
    return from && to && from.x === to.x ? [belt(from.x - 8, Math.min(from.y, to.y), 16, Math.abs(from.y - to.y), '#9d9657')] : [];
  });
  const floor = [152, 220, 367, 474, 540, 660].map((y) => `<path d="M15 ${y}h948"/>`);
  const ties = Array.from({ length: Math.floor((rail.bottom - rail.top) / 12) }, (_, i) => {
    const y = rail.top + i * 12;
    return `<path d="M${rail.x - 15} ${y}h30"/>`;
  });
  const lanes = cncLanes.map(({ x, y, height, label }) => `<g>
    <rect x="${x}" y="${y}" width="215" height="${height}" rx="3" fill="#f5e897" stroke="#a18b32" stroke-width="1.5"/>
    ${belt(x + 2, y + 32, 210, 35, '#9d9657')}
    <rect x="${x + 82}" y="${y + 9}" width="86" height="${height - 18}" rx="4" fill="#807e45" stroke="#57552c" stroke-width="2"/>
    <rect x="${x + 98}" y="${y + 20}" width="46" height="43" rx="4" fill="#dad993" stroke="#5f5e36"/>
    <rect x="${x + 67}" y="${y + height - 24}" width="116" height="18" rx="3" fill="#f6ebaa"/>
    <text x="${x + 125}" y="${y + height - 11}" text-anchor="middle" font-size="12" font-weight="750" stroke="none">${label}</text>
  </g>`);
  const zones = palletizingZones.map(({ label, x, y }) => `<g>
      <rect x="${x - 24}" y="${y - 17}" width="48" height="34" rx="3" fill="#f6c79d" stroke="#a96935" stroke-dasharray="4 2"/>
      <text x="${x}" y="${y + 5}" text-anchor="middle" font-size="13" font-weight="750">${label}</text>
    </g>`);
  return `<title id="factory-map-title">Furniture-line floor plan traced from the supplied layout</title>
    <rect width="${width}" height="${height}" fill="#eeeee8"/>
    <g fill="none" stroke="#d3d6d0">${floor.join('')}</g>
    <rect x="12" y="12" width="952" height="670" rx="6" fill="none" stroke="#9da7a5" stroke-width="2"/>
    <g font-family="system-ui, sans-serif" fill="#283b3b">
      <path d="M28 26H501 M638 26H951V124" fill="none" stroke="#697776" stroke-width="10"/>
      <rect x="${overheadStrip.x}" y="${overheadStrip.y}" width="${overheadStrip.width}" height="${overheadStrip.height}" rx="3" fill="#b5e9e9" stroke="#418b8d" stroke-width="2"/>
      <g aria-label="Chariot rail">
        <g stroke="#a8aaa2" stroke-width="3">${ties.join('')}</g>
        <path d="M${rail.x - 8} ${rail.top}V${rail.bottom} M${rail.x + 8} ${rail.top}V${rail.bottom}" fill="none" stroke="#556466" stroke-width="4"/>
        <text x="${rail.x - 29}" y="${rail.bottom - 22}" text-anchor="end" font-size="12" font-weight="750">Chariot rail · output</text>
      </g>
      <g aria-label="Shield stacks and gantry">
        <path d="M60 386H${rail.x} M60 446H${rail.x}" fill="none" stroke="#6d697e" stroke-width="4"/>
        <text x="86" y="375" font-size="13" font-weight="750">Shield stacks · gantry pickup</text>
        ${shieldStacks.map(({ id, x, y }, i) => `<g><title>${id}</title>
          <rect x="${x - 21}" y="${y - 15}" width="42" height="30" rx="2" fill="#c7b9df" stroke="#5e5573"/>
          <path d="M${x - 18} ${y - 7}h36 M${x - 18} ${y + 1}h36 M${x - 18} ${y + 9}h36" stroke="#9b8bb7"/>
          <text x="${x}" y="${y + 25}" text-anchor="middle" font-size="11" font-weight="700">Stack ${i + 1}</text>
        </g>`).join('')}
      </g>
      <rect x="${storage.x}" y="${storage.y}" width="${storage.width}" height="${storage.height}" rx="4" fill="#ace4e6" stroke="#34888b" stroke-width="2"/>
      ${belt(548, 92, 269, 47, '#a0b3b5')}
      ${belt(399, 157, 428, 34, '#687b85')}
      <rect x="399" y="157" width="38" height="34" rx="2" fill="#52636a"/>
      <text x="605" y="146" text-anchor="middle" font-size="17" font-weight="750">MLL</text>
      ${belt(872, 205, 44, 261, '#589b9e')}
      <path d="M793 218h46 M793 469h46" fill="none" stroke="#4e9899" stroke-width="3" stroke-dasharray="7 4"/>
      ${racks.map(rack).join('')}
      <text x="894" y="193" text-anchor="middle" font-size="12" font-weight="750">Shared rack storage</text>
      <rect x="420" y="220" width="132" height="97" rx="3" fill="#f5b584" stroke="#ad6d39" stroke-width="1.5"/>
      <rect x="420" y="368" width="132" height="106" rx="3" fill="#f5b584" stroke="#ad6d39" stroke-width="1.5"/>
      <text x="486" y="240" text-anchor="middle" font-size="12" font-weight="750">Palletizing</text>
      <text x="486" y="464" text-anchor="middle" font-size="12" font-weight="750">Palletizing</text>
      ${lanes.join('')}
      ${zones.join('')}
      ${belt(335, 322, 521, 44, '#a67aa5')}
      ${outfeeds.join('')}
      <rect x="574" y="334" width="139" height="21" rx="3" fill="#f0d9ec" stroke="#856384"/>
      <text x="644" y="349" text-anchor="middle" font-size="12" font-weight="750">Central conveyor</text>
      ${dock ? `<rect x="${dock.x - 30}" y="${dock.y - 24}" width="60" height="48" rx="5" fill="none" stroke="#687876" stroke-dasharray="3 3"/>
        <text x="${dock.x - 38}" y="${dock.y + 4}" text-anchor="end" font-size="11" font-weight="750">Z1 dock</text>` : ''}
      ${robots.palletizing.map(({ x, y, reach }) => `<circle cx="${x}" cy="${y}" r="${reach}" fill="none" stroke="#687871" stroke-opacity=".57" stroke-dasharray="5 5"/>`).join('')}
      ${robots.warehouse.map(({ id, x, y, facesDown }) => robot(x, y, facesDown, id)).join('')}
      ${robots.palletizing.map(({ id, x, y, facesDown }) => robot(x, y, facesDown, id)).join('')}
    </g>`;
}
