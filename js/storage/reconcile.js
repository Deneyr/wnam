/** Décide quelle version garder quand le navigateur et le dossier ont chacun la leur. Sans accès au disque. */
const content = ({ savedAt, ...doc }) => JSON.stringify(doc);

/**
 * @returns 'same' | 'pull' (le dossier gagne) | 'push' (le navigateur gagne) | 'archive' (supprimé ici entre-temps)
 */
export function reconcile(local, file, fileTime, deletedAt) {
  if (!file) return 'push';
  const theirs = file.savedAt ?? fileTime;
  if (!local) return deletedAt && deletedAt >= theirs ? 'archive' : 'pull';
  if (content(local) === content(file)) return 'same';
  return theirs > (local.savedAt ?? 0) ? 'pull' : 'push';
}
