import { persianGenre } from '../lib/catalog/genres';
import type { CatalogItem } from '../lib/catalog/types';

export function homeTitleGenreTags(item: CatalogItem): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const name of item.genres ?? []) {
    const label = persianGenre(name);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    tags.push(label);
  }
  return tags;
}
