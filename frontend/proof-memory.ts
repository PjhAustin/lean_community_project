import type { ProofStep } from "./models.js";

// Page-lifetime only. No local/session storage and no global progress writes.
const proofs = new Map<string, ProofStep[]>();
export function rememberProof(id: string, steps: ProofStep[]): void { proofs.set(id, structuredClone(steps)); }
export function forgetProof(id: string): void { proofs.delete(id); }
export function getProof(id: string): ProofStep[] | undefined {
  const proof = proofs.get(id);
  return proof ? structuredClone(proof) : undefined;
}
export function provenLevelIds(): string[] { return [...proofs.keys()]; }
