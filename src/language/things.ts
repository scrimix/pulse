// Which names in a file are things of the world (Mia, Lamp, BigBattery): for colouring, here and in VS Code.

/** Declared as `Customer Ann;`, `new Product Lamp by …` or `Arm WarehouseRobot1 { … }`. Other capitalised names are modules, types and messages. */
export function thingsIn(text: string): Set<string> {
  return new Set([...text.matchAll(/^\s*(?:new\s+)?[A-Z]\w*\s+([A-Z]\w*)(?=\s*(?:[{;]|(?:at|in|by)\b))/gm)].map((m) => m[1]));
}
