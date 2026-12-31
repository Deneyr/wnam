/** Decides which version to keep when the browser and the folder each have their own. No disk access. */
const content = ({ savedAt, ...doc }) => JSON.stringify(doc);

/**
 * @returns 'same' | 'pull' (the folder wins) | 'push' (the browser wins) | 'archive' (deleted here in the meantime)
 */
export function reconcile(local, file, fileTime, deletedAt) {
  if (!file) return 'push';
  const theirs = file.savedAt ?? fileTime;
  if (!local) return deletedAt && deletedAt >= theirs ? 'archive' : 'pull';
  if (content(local) === content(file)) return 'same';
  return theirs > (local.savedAt ?? 0) ? 'pull' : 'push';
}
