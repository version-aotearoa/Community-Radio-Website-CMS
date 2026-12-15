import { json } from '@sveltejs/kit';
import { isStaff } from '$lib/server/guard';
import { isValidTagId, slugifyTag } from '$lib/trackTags';
import {
	createTrackTag,
	deleteTrackTag,
	getTagUsage,
	getTrackTags,
	moveTrackTag,
	renameTrackTag
} from '$lib/server/trackTags';
import type { RequestHandler } from './$types';

const LABEL_MAX = 40;

async function listTags(db: D1Database) {
	const [tags, usage] = await Promise.all([getTrackTags(db), getTagUsage(db)]);
	return tags.map((tag) => ({ ...tag, tracks: usage[tag.id] ?? 0 }));
}

export const GET: RequestHandler = async ({ locals, platform }) => {
	if (!isStaff(locals.user)) return json({ error: 'Forbidden' }, { status: 403 });
	return json({ tags: await listTags(platform!.env.DB) });
};

/** Admin actions on the track-tag vocabulary: create | rename | move | delete. */
export const POST: RequestHandler = async ({ request, locals, platform }) => {
	if (!isStaff(locals.user)) return json({ error: 'Forbidden' }, { status: 403 });
	const db = platform!.env.DB;

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return json({ error: 'Bad request' }, { status: 400 });
	}

	const action = typeof body.action === 'string' ? body.action : '';
	const id = typeof body.id === 'string' ? body.id.trim().toLowerCase() : '';
	const label = typeof body.label === 'string' ? body.label.trim().slice(0, LABEL_MAX) : '';

	if (action === 'create') {
		const slug = id || slugifyTag(label);
		if (!label) return json({ error: 'Label is required' }, { status: 400 });
		if (!isValidTagId(slug)) {
			return json(
				{ error: 'Id must be lowercase letters, numbers and dashes (max 24)' },
				{ status: 400 }
			);
		}
		const tags = await getTrackTags(db);
		if (tags.some((t) => t.id === slug)) {
			return json({ error: 'That id is already used' }, { status: 409 });
		}
		await createTrackTag(db, slug, label);
		return json({ ok: true, tags: await listTags(db) });
	}

	if (action === 'rename') {
		if (!id || !label) return json({ error: 'Label is required' }, { status: 400 });
		if (!(await renameTrackTag(db, id, label))) {
			return json({ error: 'Tag not found' }, { status: 404 });
		}
		return json({ ok: true, tags: await listTags(db) });
	}

	if (action === 'move') {
		const dir = body.dir === 'up' ? -1 : body.dir === 'down' ? 1 : 0;
		if (!id || !dir) return json({ error: 'Bad move' }, { status: 400 });
		if (!(await moveTrackTag(db, id, dir))) {
			return json({ error: 'Cannot move that tag' }, { status: 400 });
		}
		return json({ ok: true, tags: await listTags(db) });
	}

	if (action === 'delete') {
		if (!id) return json({ error: 'Bad request' }, { status: 400 });
		const removedFrom = await deleteTrackTag(db, id);
		if (removedFrom === null) return json({ error: 'Tag not found' }, { status: 404 });
		return json({ ok: true, removedFrom, tags: await listTags(db) });
	}

	return json({ error: 'Unknown action' }, { status: 400 });
};
