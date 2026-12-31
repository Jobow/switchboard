const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown"]);
const PREV_KEYS = new Set(["ArrowLeft", "ArrowUp"]);

export function nextRadioIndex(
  current: number,
  key: string,
  length: number,
): number | null {
  if (length <= 0) return null;
  const index = Math.min(Math.max(current, 0), length - 1);
  if (NEXT_KEYS.has(key)) return (index + 1) % length;
  if (PREV_KEYS.has(key)) return (index - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}
