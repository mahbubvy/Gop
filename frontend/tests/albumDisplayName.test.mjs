import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findAlbumDisplayName, isAlbumIdentifier } from '../src/utils/albumDisplayName.ts'

test('recognizes the album identifier format accepted by the uploader', () => {
  assert.equal(isAlbumIdentifier('AF1QipAlbumKey'), true)
  assert.equal(isAlbumIdentifier('Summer trip'), false)
  assert.equal(isAlbumIdentifier('AF1Qip'), false)
})

test('prefills an account album name from recent albums before history', () => {
  assert.equal(findAlbumDisplayName('AF1QipOne', [
    { albumId: 'AF1QipOne', albumName: 'Recent name' },
  ], [
    { albumId: 'AF1QipOne', albumName: 'History name' },
  ]), 'Recent name')
})

test('falls back to the newest matching history entry and ignores other album IDs', () => {
  assert.equal(findAlbumDisplayName('AF1QipOne', [], [
    { albumId: 'AF1QipOther', albumName: 'Other name' },
    { albumId: 'AF1QipOne', albumName: 'Newest name' },
    { albumId: 'AF1QipOne', albumName: 'Older name' },
  ]), 'Newest name')
})

test('prefers the saved local name when recent or history labels differ', () => {
  assert.equal(findAlbumDisplayName('AF1QipOne', [
    { albumId: 'AF1QipOne', albumName: 'Recent name' },
  ], [
    { albumId: 'AF1QipOne', albumName: 'History name' },
  ], [
    { albumId: 'AF1QipOne', albumName: 'Saved name' },
  ]), 'Saved name')
})

test('finds an existing album by name, ignoring case and spaces, preferring saved names', async () => {
  const { findAlbumByName } = await import('../src/utils/albumDisplayName.ts')
  const saved = [{ albumId: 'AF1QipSaved', albumName: 'Family' }]
  const recent = [{ albumId: 'AF1QipRecent', albumName: "Cox's Bazar" }, { albumId: 'AF1QipDup', albumName: 'family' }]
  assert.deepEqual(findAlbumByName('  cox\'s bazar ', saved, recent), { albumId: 'AF1QipRecent', albumName: "Cox's Bazar" })
  assert.deepEqual(findAlbumByName('FAMILY', saved, recent), { albumId: 'AF1QipSaved', albumName: 'Family' })
  assert.equal(findAlbumByName('New trip', saved, recent), undefined)
  assert.equal(findAlbumByName('', saved, recent), undefined)
  assert.equal(findAlbumByName('Lost', [], [{ albumId: '', albumName: 'Lost' }]), undefined)
})
