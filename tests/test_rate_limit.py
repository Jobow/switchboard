from __future__ import annotations

import threading

from switchboard.rate_limit import RateLimiter


def test_rate_limiter_thread_safe() -> None:
    limiter = RateLimiter(requests_per_minute=50)
    allowed = []
    lock = threading.Lock()

    def worker() -> None:
        ok = limiter.allow("user-a")
        with lock:
            allowed.append(ok)

    threads = [threading.Thread(target=worker) for _ in range(40)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert all(allowed)
    assert len(allowed) == 40
