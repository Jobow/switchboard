"""Process-local admission control for concurrent route work."""

from __future__ import annotations

import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field


class GateFullError(RuntimeError):
    """Raised when local or cloud in-flight capacity is exhausted."""


class GateCancelled(RuntimeError):
    """Raised when a queued waiter is cancelled before it holds a slot."""


@dataclass
class _Side:
    cap: int
    inflight: int = 0
    waiters: deque[object] = field(default_factory=deque)


@dataclass
class RouteGate:
    """Separate caps for GPU-local vs cloud backends."""

    local_inflight: int = 1
    cloud_inflight: int = 4
    _lock: threading.Condition = field(init=False, repr=False)
    _local: _Side = field(init=False, repr=False)
    _cloud: _Side = field(init=False, repr=False)

    def __post_init__(self) -> None:
        local_n = max(1, int(self.local_inflight))
        cloud_n = max(1, int(self.cloud_inflight))
        object.__setattr__(self, "local_inflight", local_n)
        object.__setattr__(self, "cloud_inflight", cloud_n)
        object.__setattr__(self, "_lock", threading.Condition())
        object.__setattr__(self, "_local", _Side(cap=local_n))
        object.__setattr__(self, "_cloud", _Side(cap=cloud_n))

    def _side(self, target: str) -> _Side:
        if target == "cloud":
            return self._cloud
        return self._local

    def _kind(self, target: str) -> str:
        return "cloud" if target == "cloud" else "local"

    def try_acquire(self, target: str) -> bool:
        side = self._side(target)
        with self._lock:
            if side.waiters or side.inflight >= side.cap:
                return False
            side.inflight += 1
            return True

    def release(self, target: str) -> None:
        side = self._side(target)
        with self._lock:
            if side.inflight < 1:
                raise ValueError("Semaphore released too many times")
            side.inflight -= 1
            self._lock.notify_all()

    def acquire_or_raise(self, target: str) -> None:
        if not self.try_acquire(target):
            raise GateFullError(f"{self._kind(target)} route is busy; retry shortly")

    def acquire(
        self,
        target: str,
        *,
        timeout_s: float | None = None,
        should_cancel: Callable[[], bool] | None = None,
        on_wait: Callable[[int], None] | None = None,
        heartbeat_s: float = 0.2,
    ) -> None:
        side = self._side(target)
        ticket = object()
        started = time.perf_counter()
        deadline = None if timeout_s is None else started + max(0.0, float(timeout_s))
        wait_slice = max(0.05, float(heartbeat_s))
        with self._lock:
            side.waiters.append(ticket)
            try:
                while True:
                    if should_cancel is not None and should_cancel():
                        raise GateCancelled(f"{self._kind(target)} wait cancelled")
                    if side.waiters and side.waiters[0] is ticket and side.inflight < side.cap:
                        side.waiters.popleft()
                        side.inflight += 1
                        return
                    remaining = None if deadline is None else deadline - time.perf_counter()
                    if remaining is not None and remaining <= 0:
                        raise GateFullError(
                            f"{self._kind(target)} route is busy; retry shortly"
                        )
                    waited_ms = int((time.perf_counter() - started) * 1000)
                    if on_wait is not None:
                        self._lock.release()
                        try:
                            on_wait(waited_ms)
                        finally:
                            self._lock.acquire()
                        continue
                    slice_s = wait_slice if remaining is None else min(wait_slice, remaining)
                    self._lock.wait(timeout=slice_s)
            finally:
                if ticket in side.waiters:
                    side.waiters.remove(ticket)
                    self._lock.notify_all()

    def occupancy(self) -> dict[str, int]:
        with self._lock:
            return {
                "local_inflight": self._local.cap,
                "local_in_use": self._local.inflight,
                "cloud_inflight": self._cloud.cap,
                "cloud_in_use": self._cloud.inflight,
            }

    def resize(self, *, local_inflight: int, cloud_inflight: int) -> None:
        local_n = max(1, int(local_inflight))
        cloud_n = max(1, int(cloud_inflight))
        with self._lock:
            object.__setattr__(self, "local_inflight", local_n)
            object.__setattr__(self, "cloud_inflight", cloud_n)
            self._local.cap = local_n
            self._cloud.cap = cloud_n
            self._lock.notify_all()
