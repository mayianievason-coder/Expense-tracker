// Tags: lowercase words, digits and hyphens (same rule as public.valid_tags()).

const TAG = /^[a-z0-9][a-z0-9-]{0,29}$/;
export const MAX_TAGS = 10;

/** "#Trip-Mombasa, q3 family" → ["trip-mombasa", "q3", "family"]. */
export function parseTags(input: string): { tags: string[]; error?: string } {
  const tags: string[] = [];
  for (const raw of input.split(/[\s,]+/)) {
    const t = raw.replace(/^#/, "").toLowerCase();
    if (!t) continue;
    if (!TAG.test(t)) {
      return { tags, error: `“${raw}” isn't a valid tag. Use letters, numbers and hyphens, up to 30 characters.` };
    }
    if (!tags.includes(t)) tags.push(t);
  }
  if (tags.length > MAX_TAGS) return { tags, error: `Use at most ${MAX_TAGS} tags.` };
  return { tags };
}

export function tagsToInput(tags: string[]): string {
  return tags.map((t) => `#${t}`).join(" ");
}
