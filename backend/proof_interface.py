"""Extension contract for future engines; the controlled tree executor is tree_adapter."""

from typing import Protocol


class ProofInterface(Protocol):
    def get_proof_state(self, state_id: str) -> object: ...

    def apply_operation(self, state_id: str, operation_id: str) -> object: ...

