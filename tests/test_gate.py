from __future__ import annotations

import threading

import pytest

from switchboard.gate import GateFullError, RouteGate


def test_local_gate_serializes_to_one() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=2)
    assert gate.try_acquire("ollama") is True
    assert gate.try_acquire("ollama") is False
    gate.release("ollama")
    assert gate.try_acquire("ollama") is True
    gate.release("ollama")


def test_cloud_gate_allows_parallel() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=2)
    assert gate.try_acquire("cloud") is True
    assert gate.try_acquire("cloud") is True
    assert gate.try_acquire("cloud") is False
    gate.release("cloud")
    gate.release("cloud")


def test_acquire_or_raise() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    gate.acquire_or_raise("ollama")
    with pytest.raises(GateFullError, match="local"):
        gate.acquire_or_raise("ollama")
    gate.release("ollama")


def test_gate_thread_safe_under_contention() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    acquired = []
    lock = threading.Lock()

    def worker() -> None:
        if gate.try_acquire("ollama"):
            with lock:
                acquired.append(1)
            gate.release("ollama")

    threads = [threading.Thread(target=worker) for _ in range(20)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sum(acquired) == 20
