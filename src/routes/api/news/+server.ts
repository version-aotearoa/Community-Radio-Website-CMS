import { json } from '@sveltejs/kit';
import {
	createNews,
	listNews,
	NewsSlugConflictError,
	NewsSlugInvalidError,
	newsDateToSeconds
} from '$lib/server/news';
import { isDateStr } from '$lib/time';
import { normalizeNewsSlug } from '$lib/slug';
import type { RequestHandler } from './$types';

/** List all news posts (including drafts) — Studio admin use. */
export const GET: RequestHandler = async ({ locals, platform }) => {
	if (locals.user?.role !== 'admin') return json({ error: 'Forbidden' }, { status: 403 });
	const posts = await listNews(platform!.env.DB, false);
	return json(posts);
};

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	if (locals.user?.role !== 'admin') return json({ error: 'Forbidden' }, { status: 403 });

	const body = (await request.json()) as {
		title?: unknown;
		body?: unknown;
		image?: unknown;
		published?: unknown;
		slug?: unknown;
		date?: unknown;
	};
	if (typeof body.title !== 'string' || !body.title.trim()) {
		return json({ error: 'Give the post a title.' }, { status: 400 });
	}
	if (body.body !== undefined && typeof body.body !== 'string') {
		return json({ error: 'body must be a string' }, { status: 400 });
	}
	if (body.image !== undefined && body.image !== null && typeof body.image !== 'string') {
		return json({ error: 'image must be a string' }, { status: 400 });
	}
	if (body.slug !== undefined && typeof body.slug !== 'string') {
		return json({ error: 'slug must be a string' }, { status: 400 });
	}
	if (body.date !== undefined && typeof body.date !== 'string') {
		return json({ error: 'date must be YYYY-MM-DD' }, { status: 400 });
	}

	const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
	if (slug && !normalizeNewsSlug(slug)) {
		return json(
			{ error: 'Use letters, numbers and hyphens for the slug.' },
			{ status: 400 }
		);
	}
	const date = typeof body.date === 'string' ? body.date.trim() : '';
	if (date && !isDateStr(date)) {
		return json({ error: 'date must be a real YYYY-MM-DD date' }, { status: 400 });
	}

	try {
		const post = await createNews(platform!.env.DB, {
			title: body.title,
			body: typeof body.body === 'string' ? body.body : '',
			image: typeof body.image === 'string' ? body.image : null,
			published: body.published === true,
			slug: slug || null,
			createdAt: date ? newsDateToSeconds(date) : undefined
		});
		return json(post, { status: 201 });
	} catch (error) {
		if (error instanceof NewsSlugConflictError) {
			return json({ error: error.message }, { status: 409 });
		}
		if (error instanceof NewsSlugInvalidError) {
			return json({ error: error.message }, { status: 400 });
		}
		throw error;
	}
};
