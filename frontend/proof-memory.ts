import type { ProofStep } from "./models.js";

// Page-lifetime only. No local/session storage and no global progress writes.
const proofs = new Map<string, {steps: ProofStep[]; practiceId?: string | null}>();
export function rememberProof(id: string, steps: ProofStep[], practiceId?: string | null): void {
  proofs.set(id, {steps: structuredClone(steps), practiceId});
}
export function pendingPractice(id: string): string | undefined {
  // The level loader verifies that practice chains are acyclic.
  let next = proofs.get(id)?.practiceId;
  while (next && proofs.has(next)) next = proofs.get(next)?.practiceId;
  return next ?? undefined;
}
export function forgetProof(id: string): void { proofs.delete(id); }
export function getProof(id: string): ProofStep[] | undefined {
  const proof = proofs.get(id);
  return proof ? structuredClone(proof.steps) : undefined;
}
export function provenLevelIds(): string[] { return [...proofs.keys()].filter(id => !pendingPractice(id)); }
