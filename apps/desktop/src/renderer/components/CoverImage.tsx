import { useQuery } from '@tanstack/react-query'
import { Music2 } from 'lucide-react'
import { useState } from 'react'

import { getImageProxyUrl } from '@/utils/format'

interface CoverImageProps {
	url?: string | null
	className?: string
	fallback?: React.ReactNode
	eager?: boolean
}

export function CoverImage({
	url,
	className = '',
	fallback,
	eager = false,
}: CoverImageProps) {
	const { data } = useQuery({
		queryKey: ['image-proxy', url],
		queryFn: () => getImageProxyUrl(url),
		enabled: Boolean(url),
		staleTime: Infinity,
		retry: false,
	})

	const [failedUrl, setFailedUrl] = useState<string>()

	return (
		<span
			className={'cover-image ' + className}
			aria-hidden='true'
		>
			{data && data !== failedUrl ? (
				<img
					src={data}
					alt=''
					loading={eager ? 'eager' : 'lazy'}
					onError={() => setFailedUrl(data)}
				/>
			) : (
				(fallback ?? <Music2 />)
			)}
		</span>
	)
}
