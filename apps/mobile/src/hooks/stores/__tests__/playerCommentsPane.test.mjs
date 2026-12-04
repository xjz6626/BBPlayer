import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader } from '../../../test/loadTsModule.mjs'

const { usePlayerCommentsPaneStore: store } = tsModuleLoader()(
	'hooks/stores/usePlayerCommentsPaneStore.ts',
)

const rootComment = { id: 'root', replyContinuation: 'reply-token' }

test('YouTube replies and Bilibili replies switch independently; close clears all reply state', () => {
	store.getState().toggle()
	assert.equal(store.getState().isOpen, true)
	store.getState().openYouTubeReply(rootComment)
	assert.equal(store.getState().youtubeReply.continuation, 'reply-token')
	assert.equal(store.getState().youtubeReply.rootComment, rootComment)
	assert.equal(store.getState().replyId, null)
	store.getState().openReply(42)
	assert.equal(store.getState().replyId, 42)
	assert.equal(store.getState().youtubeReply, null)
	store.getState().openYouTubeReply(rootComment)
	store.getState().closeReply()
	assert.equal(store.getState().youtubeReply, null)
	assert.equal(store.getState().isOpen, true)
	store.getState().openYouTubeReply(rootComment)
	store.getState().close()
	assert.equal(store.getState().isOpen, false)
	assert.equal(store.getState().youtubeReply, null)
	assert.equal(store.getState().replyId, null)
})

test('toggle closes with no stale replies; comments without a continuation cannot open replies', () => {
	store.getState().toggle()
	store.getState().openYouTubeReply(rootComment)
	store.getState().toggle()
	assert.equal(store.getState().isOpen, false)
	assert.equal(store.getState().youtubeReply, null)
	store
		.getState()
		.openYouTubeReply({ id: 'no-replies', replyContinuation: null })
	assert.equal(store.getState().youtubeReply, null)
})
