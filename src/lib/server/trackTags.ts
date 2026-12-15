import { parseTags, type TrackTag } from '$lib/trackTags';

/** Studio-managed track tag vocabulary (`track_tag`, migrations/0041). */

export async function getTrackTags(db: D1Database): Promise<TrackTag[]> {
	const { results } = await db
		.prepare('SELECT id, label, position FROM track_tag ORDER BY position, id')
		.all<TrackTag>();
	return results ?? [];
}

export async function getTrackTagMap(db: D1Database): Promise<Record<string, string>> {
	const tags = await getTrackTags(db);
	return Object.fromEntries(tags.map((t) => [t.id, t.label]));
}

/** Number of tracks carrying each tag. */
export async function getTagUsage(db: D1Database): Promise<Record<string, number>> {
	const { results } = await db
		.prepare("SELECT tags FROM track WHERE tags <> ''")
		.all<{ tags: string }>();
	const counts: Record<string, number> = {};
	for (const row of results ?? []) {
		for (const id of parseTags(row.tags)) counts[id] = (counts[id] ?? 0) + 1;
	}
	return counts;
}

export async function createTrackTag(db: D1Database, id: string, label: string): Promise<void> {
	const next =
		(
			await db
				.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM track_tag')
				.first<{ next: number }>()
		)?.next ?? 0;
	await db
		.prepare('INSERT INTO track_tag (id, label, position) VALUES (?, ?, ?)')
		.bind(id, label, next)
		.run();
}

export async function renameTrackTag(db: D1Database, id: string, label: string): Promise<boolean> {
	const res = await db
		.prepare('UPDATE track_tag SET label = ? WHERE id = ?')
		.bind(label, id)
		.run();
	return (res.meta?.changes ?? 0) > 0;
}

/** Swap a tag with its neighbour (dir -1 = up, 1 = down). Renumbers positions 0..n. */
export async function moveTrackTag(db: D1Database, id: string, dir: -1 | 1): Promise<boolean> {
	const tags = await getTrackTags(db);
	const index = tags.findIndex((t) => t.id === id);
	if (index < 0) return false;
	const swap = index + dir;
	if (swap < 0 || swap >= tags.length) return false;
	const order = tags.map((t) => t.id);
	[order[index], order[swap]] = [order[swap], order[index]];
	await db.batch(
		order.map((tagId, i) =>
			db.prepare('UPDATE track_tag SET position = ? WHERE id = ?').bind(i, tagId)
		)
	);
	return true;
}

/**
 * Delete a tag and strip it from every track that carries it, so no track is
 * left with an id that no longer resolves. Returns the number of tracks changed.
 */
export async function deleteTrackTag(db: D1Database, id: string): Promise<number | null> {
	const tags = await getTrackTags(db);
	if (!tags.some((t) => t.id === id)) return null;
	const { results } = await db
		.prepare('SELECT id, tags FROM track WHERE tags LIKE ?')
		.bind(`%${id}%`)
		.all<{ id: string; tags: string }>();
	const affected = (results ?? []).filter((row) => parseTags(row.tags).includes(id));
	const now = Math.floor(Date.now() / 1000);
	if (affected.length > 0) {
		await db.batch(
			affected.map((row) =>
				db
					.prepare('UPDATE track SET tags = ?, updated_at = ? WHERE id = ?')
					.bind(
						parseTags(row.tags)
							.filter((tag) => tag !== id)
							.sort()
							.join(','),
						now,
						row.id
					)
			)
		);
	}
	await db.prepare('DELETE FROM track_tag WHERE id = ?').bind(id).run();
	return affected.length;
}
