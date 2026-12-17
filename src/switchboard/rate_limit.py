"""Thread-safe in-memory token-bucket rate limiter."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field


@dataclass
class TokenBucket:
    capacity: int
    refill_per_second: float
    tokens: float = field(init=False)
    updated_at: float = field(init=False)

    def __post_init__(self) -> None:
        self.tokens = float(self.capacity)
        self.updated_at = time.monotonic()

    def allow(self, cost: float = 1.0) -> bool:
        now = time.monotonic()
        elapsed = now - self.updated_at
        self.updated_at = now
        self.tokens = min(self.capacity, self.tokens + elapsed * self.refill_per_second)
        if self.tokens < cost:
            return False
        self.tokens -= cost
        return True


@dataclass
class RateLimiter:
    requests_per_minute: int
    idle_ttl_seconds: float = 600.0
    _buckets: dict[str, TokenBucket] = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def allow(self, key: str) -> bool:
        with self._lock:
            self._evict_idle_unlocked()
            bucket = self._buckets.get(key)
            if bucket is None:
                bucket = TokenBucket(
                    capacity=self.requests_per_minute,
                    refill_per_second=self.requests_per_minute / 60.0,
                )
                self._buckets[key] = bucket
            return bucket.allow()

    def _evict_idle_unlocked(self) -> None:
        if not self._buckets:
            return
        now = time.monotonic()
        stale = [
            key
            for key, bucket in self._buckets.items()
            if (now - bucket.updated_at) > self.idle_ttl_seconds
        ]
        for key in stale:
            del self._buckets[key]
