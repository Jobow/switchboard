"""Offline eval harness: golden prompts → route choice + basic response checks."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from switchboard.config import SwitchboardConfig
from switchboard.policy import choose_route, score_prompt


@dataclass(frozen=True)
class EvalCase:
    id: str
    prompt: str
    expect_route: str | None = None
    min_score: int | None = None
    max_score: int | None = None
    must_contain: tuple[str, ...] = ()
    message_count: int = 1


@dataclass(frozen=True)
class EvalResult:
    case_id: str
    ok: bool
    detail: str
    actual_route: str | None = None
    score: int | None = None


def load_cases(path: Path | str) -> list[EvalCase]:
    cases: list[EvalCase] = []
    with Path(path).open(encoding="utf-8") as handle:
        for line_no, line in enumerate(handle, start=1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            row = json.loads(line)
            if not isinstance(row, dict):
                raise ValueError(f"line {line_no}: expected object")
            must = row.get("must_contain") or []
            if isinstance(must, str):
                must_tuple = (must,)
            else:
                must_tuple = tuple(str(item) for item in must)
            cases.append(
                EvalCase(
                    id=str(row.get("id") or f"case-{line_no}"),
                    prompt=str(row["prompt"]),
                    expect_route=row.get("expect_route"),
                    min_score=row.get("min_score"),
                    max_score=row.get("max_score"),
                    must_contain=must_tuple,
                    message_count=int(row.get("message_count") or 1),
                )
            )
    return cases


def run_case(
    case: EvalCase,
    config: SwitchboardConfig,
    *,
    respond: Callable[[str, str], str] | None = None,
) -> EvalResult:
    score = score_prompt(
        case.prompt, config, message_count=case.message_count
    )
    route = choose_route(
        case.prompt, config, message_count=case.message_count
    )
    if case.expect_route and route != case.expect_route:
        return EvalResult(
            case_id=case.id,
            ok=False,
            detail=f"expected route {case.expect_route!r}, got {route!r}",
            actual_route=route,
            score=score,
        )
    if case.min_score is not None and score < case.min_score:
        return EvalResult(
            case_id=case.id,
            ok=False,
            detail=f"score {score} < min_score {case.min_score}",
            actual_route=route,
            score=score,
        )
    if case.max_score is not None and score > case.max_score:
        return EvalResult(
            case_id=case.id,
            ok=False,
            detail=f"score {score} > max_score {case.max_score}",
            actual_route=route,
            score=score,
        )
    if case.must_contain and respond is not None:
        text = respond(case.prompt, route)
        missing = [needle for needle in case.must_contain if needle not in text]
        if missing:
            return EvalResult(
                case_id=case.id,
                ok=False,
                detail=f"response missing {missing!r}",
                actual_route=route,
                score=score,
            )
    return EvalResult(
        case_id=case.id,
        ok=True,
        detail="pass",
        actual_route=route,
        score=score,
    )


def run_harness(
    cases: list[EvalCase],
    config: SwitchboardConfig,
    *,
    respond: Callable[[str, str], str] | None = None,
) -> dict[str, Any]:
    results = [run_case(case, config, respond=respond) for case in cases]
    passed = sum(1 for item in results if item.ok)
    return {
        "total": len(results),
        "passed": passed,
        "failed": len(results) - passed,
        "results": [
            {
                "id": item.case_id,
                "ok": item.ok,
                "detail": item.detail,
                "route": item.actual_route,
                "score": item.score,
            }
            for item in results
        ],
    }
