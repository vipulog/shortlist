function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Returns the first matching excluded title term using case-insensitive whole-word boundaries,
 * or null when the title does not match any excluded term.
 */
export function findExcludedTitleWord(
  title: string,
  excludedWords: readonly string[],
): string | null {
  for (const rawWord of excludedWords) {
    const word = rawWord.trim();
    if (!word) {
      continue;
    }
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, 'iu');
    if (pattern.test(title)) {
      return word;
    }
  }
  return null;
}

export function isTitleExcluded(title: string, excludedWords: readonly string[]): boolean {
  return findExcludedTitleWord(title, excludedWords) !== null;
}
