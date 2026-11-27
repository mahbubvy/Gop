export function isAlbumIdentifier(value: string): boolean {
  return value.length > 6 && value.startsWith('AF1Qip')
}

function readableName(value: string): string {
  const name = value.trim()
  return name && name !== 'Saved album' && !isAlbumIdentifier(name) ? name : ''
}

export function findAlbumDisplayName(
  albumID: string,
  recent: { albumId: string; albumName: string }[],
  history: { albumId: string; albumName: string }[],
  saved: { albumId: string; albumName: string }[] = [],
): string {
  return readableName(saved.find(album => album.albumId === albumID)?.albumName || '')
    || readableName(recent.find(album => album.albumId === albumID)?.albumName || '')
    || readableName(history.find(album => album.albumId === albumID)?.albumName || '')
}

export interface KnownAlbum { albumId: string; albumName: string }

// Finds an album the user already used whose name matches a typed new-album name,
// so the UI can offer adding to it instead of creating a duplicate.
export function findAlbumByName(
  name: string,
  saved: KnownAlbum[],
  recent: KnownAlbum[],
  history: KnownAlbum[] = [],
): KnownAlbum | undefined {
  const wanted = name.trim().toLocaleLowerCase()
  if (!wanted || isAlbumIdentifier(name.trim())) return undefined
  for (const list of [saved, recent, history]) {
    const match = list.find(album => isAlbumIdentifier(album.albumId) && album.albumName.trim().toLocaleLowerCase() === wanted)
    if (match) return { albumId: match.albumId, albumName: match.albumName.trim() }
  }
  return undefined
}
