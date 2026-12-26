export interface LevelNode {
  id: string;
  title: string;
  prerequisites: string[];
  label?: string | null;
  rightOf?: string | null;
}

export interface Chapter {
  id: string;
  title: string;
  description: string;
  nodes: LevelNode[];
}

export interface Catalog { chapters: Chapter[]; completedLevelIds: string[]; unlockAll?: boolean }

export function isAvailable(node: LevelNode, completed: string[]): boolean {
  return node.prerequisites.every(id => completed.includes(id));
}

// Longest prerequisite depth, laid out bottom-to-top. Works with branching
// dependencies without adding any game content to the application.
export function layoutNodes(nodes: LevelNode[]): Map<string, { x: number; y: number }> {
  const depths = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (id: string): number => {
    if (depths.has(id)) return depths.get(id)!;
    const node = nodes.find(candidate => candidate.id === id);
    if (!node || visiting.has(id)) throw new Error("Invalid prerequisite graph");
    visiting.add(id);
    const depth = node.prerequisites.length ? Math.max(...node.prerequisites.map(visit)) + 1 : 0;
    visiting.delete(id);
    depths.set(id, depth);
    return depth;
  };
  nodes.forEach(node => visit(node.id));
  // Side exercises inherit their anchor's row in place() and need no extra height.
  const maxDepth = Math.max(0, ...nodes.filter(node => !node.rightOf).map(node => depths.get(node.id)!));
  const result = new Map<string, { x: number; y: number }>();
  for (let depth = 0; depth <= maxDepth; depth++) {
    const row = nodes.filter(node => depths.get(node.id) === depth);
    row.forEach((node, index) => result.set(node.id, {
      x: (index + 1) * 100 / (row.length + 1),
      y: 84 - (depth * 68 / Math.max(1, maxDepth)),
    }));
  }
  const positioned = new Set<string>();
  const positioning = new Set<string>();
  const place = (id: string): {x: number; y: number} => {
    const node = nodes.find(candidate => candidate.id === id);
    if (!node || positioning.has(id)) throw new Error("Invalid horizontal layout anchor");
    if (positioned.has(id)) return result.get(id)!;
    positioning.add(id);
    if (node.rightOf) {
      const anchor = place(node.rightOf);
      result.set(id, {x: anchor.x + 30, y: anchor.y});
    }
    positioning.delete(id);
    positioned.add(id);
    return result.get(id)!;
  };
  nodes.forEach(node => place(node.id));
  const maxX = Math.max(0, ...[...result.values()].map(position => position.x));
  if (maxX > 90 && nodes.some(node => node.rightOf)) {
    for (const position of result.values()) position.x *= 90 / maxX;
  }
  return result;
}
