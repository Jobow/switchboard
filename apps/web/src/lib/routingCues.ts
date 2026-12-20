export function parseCues(text: string): string[] {
  const seen = new Set<string>();
  const cues: string[] = [];
  for (const part of text.split(/\n|,/)) {
    const cue = part.trim();
    if (!cue) continue;
    const key = cue.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cues.push(cue);
  }
  return cues;
}

export function joinCues(cues: string[]): string {
  return cues.join("\n");
}
