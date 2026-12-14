import type { Atlas, CheckResult, Colors, Level, ProofStep, TreeState, CodeInfo } from "./models.js";
import type { Catalog } from "./navigation-model.js";

export class ApiError extends Error {
  constructor(public readonly code: string, public readonly detail = "") {
    super(code);
  }
}

async function request(path: string, body?: object, text = false): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    let data: unknown;
    try {
      data = text && response.ok ? await response.text() : await response.json();
    } catch {
      throw new ApiError("INVALID_RESPONSE");
    }
    if (!response.ok) {
      const error = data as { error?: { code?: unknown; message?: unknown } } | null;
      throw new ApiError(typeof error?.error?.code === "string" ? error.error.code : "REQUEST_FAILED",
        typeof error?.error?.message === "string" ? error.error.message : "");
    }
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(controller.signal.aborted ? "REQUEST_TIMEOUT" : "NETWORK_ERROR");
  } finally {
    clearTimeout(timeout);
  }
}

export async function getCatalog(): Promise<Catalog> {
  const data = await request("/api/chapters") as Catalog;
  if (!Array.isArray(data?.chapters)) throw new ApiError("INVALID_RESPONSE");
  return data;
}

export async function getAtlas(): Promise<Atlas> {
  const data = await request("/api/atlas") as Atlas | null;
  if (!data || !Array.isArray(data.groups) || data.groups.some(group =>
      !group || typeof group.id !== "string" || typeof group.label !== "string" || typeof group.visualTypeKey !== "string" ||
      !Array.isArray(group.entries) || group.entries.some(entry =>
        !entry || typeof entry.id !== "string" || typeof entry.label !== "string" || typeof entry.visualTypeKey !== "string"))) {
    throw new ApiError("INVALID_RESPONSE");
  }
  return data;
}

export async function getIntroduction(id: string): Promise<string> {
  return await request(`/api/levels/${encodeURIComponent(id)}/introduction`, undefined, true) as string;
}

export async function getLessonContent(id: string): Promise<string> {
  return await request(`/api/levels/${encodeURIComponent(id)}/content`, undefined, true) as string;
}

// Reserved submission paths: no success is reported until a real proof
// executor and its result contract have been implemented.
export async function installMethod(levelId: string, targetId: string, methodId: string): Promise<never> {
  await request(`/api/levels/${encodeURIComponent(levelId)}/tree/apply`, { targetId, methodId });
  throw new ApiError("INVALID_RESPONSE");
}

function treeState(value: unknown): TreeState {
  const data = value as TreeState;
  if (!data || typeof data.ok !== "boolean" || typeof data.complete !== "boolean" ||
      !Array.isArray(data.nodes) || !Array.isArray(data.steps) || !Array.isArray(data.diagnostics) ||
      data.nodes.some(node => typeof node.id !== "string" || typeof node.expression !== "string" || typeof node.open !== "boolean")) {
    throw new ApiError("INVALID_RESPONSE");
  }
  return data;
}

export async function getTreeState(levelId: string): Promise<TreeState> {
  return treeState(await request(`/api/levels/${encodeURIComponent(levelId)}/tree/state`));
}

export async function applyTreeStep(levelId: string, steps: ProofStep[], step: ProofStep): Promise<TreeState> {
  return treeState(await request(`/api/levels/${encodeURIComponent(levelId)}/tree/apply`, {...step, steps}));
}

export async function checkProofCode(levelId: string, source: string): Promise<never> {
  await request(`/api/levels/${encodeURIComponent(levelId)}/code/check`, { source });
  throw new ApiError("INVALID_RESPONSE");
}

export async function getReferenceTree(levelId: string, steps: ProofStep[]): Promise<{level: Level; state: TreeState; initial: TreeState}> {
  const data = await request(`/api/levels/${encodeURIComponent(levelId)}/code/reference`, {steps}) as {level: Level; state: TreeState; initial: TreeState};
  if (!data?.level?.tree || !treeState(data.state).complete) throw new ApiError("INVALID_RESPONSE");
  treeState(data.initial);
  return data;
}

export async function submitControlledCode(levelId: string, source: string, referenceSteps: ProofStep[]): Promise<CodeInfo> {
  const data = await request(`/api/levels/${encodeURIComponent(levelId)}/code/check`, {source, referenceSteps}) as CodeInfo;
  if (!data || typeof data.ok !== "boolean" || typeof data.complete !== "boolean" || !Array.isArray(data.goals) || !Array.isArray(data.diagnostics)) {
    throw new ApiError("INVALID_RESPONSE");
  }
  return data;
}

export async function getLevel(id: string): Promise<Level> {
  const data = await request(`/api/levels/${encodeURIComponent(id)}`) as Level | null;
  if (!data || data.id !== id || typeof data.title !== "string" ||
      !["markdown", "tree", "code", "tutorial"].includes(data.kind) ||
      (data.kind === "tutorial" && !Array.isArray(data.tutorial?.pages)) ||
      (data.kind === "markdown" && typeof data.markdownFile !== "string")) {
    throw new ApiError("INVALID_RESPONSE");
  }
  return data;
}

export async function getColors(): Promise<Colors> {
  const data = await request("/api/colors") as Colors | null;
  if (!data?.typeColors || !data.categoryColors || !data.interface) throw new ApiError("INVALID_RESPONSE");
  const values = [...Object.values(data.typeColors), ...Object.values(data.categoryColors), ...Object.values(data.interface)];
  if (values.some(value => typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value))) {
    throw new ApiError("INVALID_RESPONSE");
  }
  return data;
}

export async function checkModule(levelId: string, moduleId: string): Promise<CheckResult> {
  const data = await request("/api/check", { levelId, moduleId }) as CheckResult | null;
  if (!data || data.levelId !== levelId || data.moduleId !== moduleId ||
      typeof data.ok !== "boolean" || typeof data.target !== "string" ||
      typeof data.contextId !== "string" || !Array.isArray(data.diagnostics) ||
      (data.ok && (typeof data.inferredType !== "string" || !data.inferredType.trim())) ||
      (!data.ok && data.inferredType !== null) ||
      data.diagnostics.some(item => !item || typeof item.data !== "string" ||
        !["trace", "info", "warning", "error"].includes(item.severity) ||
        !Number.isInteger(item.pos?.line))) {
    throw new ApiError("INVALID_RESPONSE");
  }
  return data;
}
