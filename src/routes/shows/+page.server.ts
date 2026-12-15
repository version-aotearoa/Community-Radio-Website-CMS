import { redirect } from '@sveltejs/kit';
import { getSchedule } from '$lib/server/shows';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, platform }) => {
	// Episode search now lives at /search. Keep old bookmarks/links working,
	// preserving the query and tag filters.
	if (url.searchParams.get('view') === 'episodes') {
		const next = new URLSearchParams();
		for (const key of ['q', 'tags', 'local']) {
			const value = url.searchParams.get(key);
			if (value) next.set(key, value);
		}
		const qs = next.toString();
		redirect(308, qs ? `/search?${qs}` : '/search');
	}

	return { shows: await getSchedule(platform!.env.DB) };
};
