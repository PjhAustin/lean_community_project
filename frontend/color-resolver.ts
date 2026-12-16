import type { Colors, GameModule } from "./models.js";

export function typeColor(key: string, colors: Colors): string {
  const color = colors.typeColors[key];
  if (!color) throw new Error(`Unknown visual color key: ${key}`);
  return color;
}

export function categoryColor(key: string, colors: Colors): string {
  const color = colors.categoryColors[key];
  if (!color) throw new Error(`Unknown category color key: ${key}`);
  return color;
}

export function moduleColor(module: GameModule, modules: GameModule[], colors: Colors): string {
  // Visual references only. No comparison of Lean type names or proof validity.
  if (module.category === "operation") return categoryColor("operation", colors);
  if (module.category === "proof") {
    const color = colors.categoryColors.proof;
    if (!color) throw new Error("Missing proof color");
    return color;
  }
  const source = module.category === "type"
    ? module
    : modules.find(candidate => candidate.id === module.colorSourceId);
  if (!source || source.category !== "type" || !source.visualTypeKey) {
    throw new Error(`Missing visual color source for ${module.id}`);
  }
  return typeColor(source.visualTypeKey, colors);
}

export function applyInterfaceColors(colors: Colors): void {
  for (const [key, value] of Object.entries(colors.interface)) {
    document.documentElement.style.setProperty(`--color-${key}`, value);
  }
}
