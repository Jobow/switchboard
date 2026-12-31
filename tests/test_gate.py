from __future__ import annotations

import threading
import time

import pytest

from switchboard.gate import GateCancelled, GateFullError, RouteGate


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


def test_second_local_acquire_waits_until_release() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    gate.acquire("ollama")
    started = threading.Event()
    finished = threading.Event()

    def waiter() -> None:
        started.set()
        gate.acquire("ollama", timeout_s=2.0)
        finished.set()
        gate.release("ollama")

    thread = threading.Thread(target=waiter)
    thread.start()
    assert started.wait(1.0)
    time.sleep(0.05)
    assert finished.is_set() is False
    gate.release("ollama")
    assert finished.wait(1.0)
    thread.join(timeout=1.0)


def test_local_waiters_are_fifo() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    gate.acquire("ollama")
    order: list[str] = []
    first_waiting = threading.Event()
    second_waiting = threading.Event()

    def waiter(name: str, ready: threading.Event) -> None:
        ready.set()
        gate.acquire("ollama", timeout_s=2.0)
        order.append(name)
        gate.release("ollama")

    first = threading.Thread(target=waiter, args=("first", first_waiting))
    second = threading.Thread(target=waiter, args=("second", second_waiting))
    first.start()
    assert first_waiting.wait(1.0)
    time.sleep(0.05)
    second.start()
    assert second_waiting.wait(1.0)
    time.sleep(0.05)
    gate.release("ollama")
    first.join(timeout=2.0)
    second.join(timeout=2.0)
    assert order == ["first", "second"]


def test_acquire_timeout_raises_busy_without_taking_slot() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    gate.acquire("ollama")
    with pytest.raises(GateFullError, match="local route is busy"):
        gate.acquire("ollama", timeout_s=0.1)
    gate.release("ollama")
    gate.acquire("ollama", timeout_s=0.2)
    gate.release("ollama")


def test_cancel_leaves_queue_without_consuming_release() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    gate.acquire("ollama")
    cancelled = threading.Event()
    saw_cancel = threading.Event()

    def waiter() -> None:
        try:
            gate.acquire(
                "ollama",
                timeout_s=2.0,
                should_cancel=cancelled.is_set,
            )
        except GateCancelled:
            saw_cancel.set()

    thread = threading.Thread(target=waiter)
    thread.start()
    time.sleep(0.05)
    cancelled.set()
    thread.join(timeout=1.0)
    assert saw_cancel.is_set()
    gate.release("ollama")
    gate.acquire("ollama", timeout_s=0.2)
    gate.release("ollama")


def test_resize_admits_waiter_without_replacing_gate() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=4)
    gate.acquire("ollama")
    admitted = threading.Event()

    def waiter() -> None:
        gate.acquire("ollama", timeout_s=2.0)
        admitted.set()
        gate.release("ollama")

    thread = threading.Thread(target=waiter)
    thread.start()
    time.sleep(0.05)
    assert admitted.is_set() is False
    gate.resize(local_inflight=2, cloud_inflight=4)
    assert admitted.wait(1.0)
    gate.release("ollama")
    thread.join(timeout=1.0)
    assert gate.local_inflight == 2


def test_local_gate_allows_four_parallel_holds() -> None:
    gate = RouteGate(local_inflight=4, cloud_inflight=4)
    for _ in range(4):
        assert gate.try_acquire("ollama") is True
    assert gate.try_acquire("ollama") is False
    for _ in range(4):
        gate.release("ollama")


def test_resize_from_one_to_four_keeps_existing_local_hold() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=4)
    assert gate.try_acquire("ollama") is True
    gate.resize(local_inflight=4, cloud_inflight=4)
    for _ in range(3):
        assert gate.try_acquire("ollama") is True
    assert gate.try_acquire("ollama") is False
    for _ in range(4):
        gate.release("ollama")


def test_cloud_still_allows_four_parallel_holds() -> None:
    gate = RouteGate(local_inflight=1, cloud_inflight=4)
    for _ in range(4):
        assert gate.try_acquire("cloud") is True
    assert gate.try_acquire("cloud") is False
    for _ in range(4):
        gate.release("cloud")


def test_occupancy_reports_held_local_and_cloud_slots() -> None:
    gate = RouteGate(local_inflight=4, cloud_inflight=4)
    assert gate.occupancy() == {
        "local_inflight": 4,
        "local_in_use": 0,
        "cloud_inflight": 4,
        "cloud_in_use": 0,
    }
    assert gate.try_acquire("ollama") is True
    assert gate.try_acquire("cloud") is True
    live = gate.occupancy()
    assert live["local_in_use"] == 1
    assert live["cloud_in_use"] == 1
    gate.release("ollama")
    gate.release("cloud")
    assert gate.occupancy()["local_in_use"] == 0
    assert gate.occupancy()["cloud_in_use"] == 0
