import { queryOptions } from '@tanstack/react-query'

export const statsKey = ['listening-stats'] as const

export const resumePositionsQuery = queryOptions({
	queryKey: ['resume-positions'],
	queryFn: () => window.vvplayer.podcast.listResumePositions(),
})
