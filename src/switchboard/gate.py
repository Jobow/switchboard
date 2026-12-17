"""Process-local admission control for concurrent route work."""

from __future__ import annotations

import threading
from dataclasses import dataclass, field


class GateFullError(RuntimeError):
    """Raised when local or cloud in-flight capacity is exhausted."""


@dataclass
class RouteGate:
    """Separate caps for GPU-local vs cloud backends."""

    local_inflight: int = 1
    cloud_inflight: int = 4
    _local: threading.BoundedSemaphore = field(init=False, repr=False)
    _cloud: threading.BoundedSemaphore = field(init=False, repr=False)

    def __post_init__(self) -> None:
        local_n = max(1, int(self.local_inflight))
        cloud_n = max(1, int(self.cloud_inflight))
        object.__setattr__(self, "local_inflight", local_n)
        object.__setattr__(self, "cloud_inflight", cloud_n)
        object.__setattr__(self, "_local", threading.BoundedSemaphore(local_n))
        object.__setattr__(self, "_cloud", threading.BoundedSemaphore(cloud_n))

    def _sem(self, target: str) -> threading.BoundedSemaphore:
        if target == "cloud":
            return self._cloud
        return self._local

    def try_acquire(self, target: str) -> bool:
        return self._sem(target).acquire(blocking=False)

    def release(self, target: str) -> None:
        self._sem(target).release()

    def acquire_or_raise(self, target: str) -> None:
        if not self.try_acquire(target):
            kind = "cloud" if target == "cloud" else "local"
            raise GateFullError(
                f"{kind} route capacity full; retry shortly"
            )
