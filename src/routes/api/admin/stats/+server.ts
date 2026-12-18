import { json } from '@sveltejs/kit';
import { isStaff } from '$lib/server/guard';
import type { EngagementStats } from '$lib/engagementStats';
import type { RequestHandler } from './$types';

/** Engagement totals + leaderboards for the Studio stats tab (admin only). */
export const GET: RequestHandler = async ({ locals, platform }) => {
	if (!isStaff(locals.user)) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	const db = platform!.env.DB;

	const [
		totalsRow,
		showRows,
		episodeRows,
		trackRows,
		newsRows
	] = await Promise.all([
		db
			.prepare(
				`SELECT
				   (SELECT COUNT(*) FROM user) AS users,
				   (SELECT COUNT(*) FROM user WHERE active = 1) AS active_users,
				   (SELECT COUNT(*) FROM user WHERE role = 'dj') AS djs,
				   (SELECT COUNT(*) FROM user WHERE role = 'admin') AS admins,
				   (SELECT COUNT(*) FROM saved_episode) AS saved_episodes,
				   (SELECT COUNT(*) FROM follow_show) AS follows,
				   (SELECT COUNT(*) FROM favourite_broadcast) AS episode_likes,
				   (SELECT COUNT(*) FROM saved_track) AS saved_tracks,
				   (SELECT COUNT(*) FROM news_heart) AS news_likes,
				   (SELECT COUNT(*) FROM show WHERE active = 1) AS active_shows,
				   (SELECT COUNT(*) FROM broadcast WHERE cancelled = 0) AS episodes,
				   (SELECT COUNT(*) FROM track) AS tracks,
				   (SELECT COUNT(*) FROM playlist WHERE published = 1) AS published_playlists,
				   (SELECT COUNT(*) FROM user WHERE julianday(createdAt) >= julianday('now', '-7 days')) AS new_users_7d,
				   (SELECT COUNT(*) FROM saved_episode WHERE created_at >= unixepoch() - 604800) AS saved_episodes_7d,
				   (SELECT COUNT(*) FROM follow_show WHERE created_at >= unixepoch() - 604800) AS follows_7d,
				   (SELECT COUNT(*) FROM favourite_broadcast WHERE created_at >= unixepoch() - 604800) AS episode_likes_7d,
				   (SELECT COUNT(*) FROM saved_track WHERE created_at >= unixepoch() - 604800) AS saved_tracks_7d,
				   (SELECT COUNT(*) FROM news_heart WHERE created_at >= unixepoch() - 604800) AS news_likes_7d`
			)
			.first<Record<string, number>>(),
		db
			.prepare(
				`SELECT s.id, s.title, COUNT(f.user_id) AS follows
				 FROM follow_show f
				 JOIN show s ON s.id = f.show_id
				 GROUP BY s.id, s.title
				 ORDER BY follows DESC, s.title ASC
				 LIMIT 10`
			)
			.all<{ id: string; title: string; follows: number }>(),
		db
			.prepare(
				`SELECT * FROM (
				   SELECT b.id, b.show_id, b.date,
				          COALESCE(NULLIF(b.title, ''), s.title) AS title,
				          s.title AS show_title,
				          (SELECT COUNT(*) FROM saved_episode se WHERE se.broadcast_id = b.id) AS saves,
				          (SELECT COUNT(*) FROM favourite_broadcast fb WHERE fb.broadcast_id = b.id) AS likes
				   FROM broadcast b
				   JOIN show s ON s.id = b.show_id
				   WHERE EXISTS (SELECT 1 FROM saved_episode se WHERE se.broadcast_id = b.id)
				      OR EXISTS (SELECT 1 FROM favourite_broadcast fb WHERE fb.broadcast_id = b.id)
				 )
				 ORDER BY (saves + likes) DESC, date DESC
				 LIMIT 10`
			)
			.all<{
				id: string;
				show_id: string;
				date: string;
				title: string;
				show_title: string;
				saves: number;
				likes: number;
			}>(),
		db
			.prepare(
				`SELECT MIN(title) AS title, MIN(artist) AS artist, COUNT(*) AS saves
				 FROM saved_track
				 WHERE title <> ''
				 GROUP BY lower(title), lower(artist)
				 ORDER BY saves DESC, title ASC
				 LIMIT 10`
			)
			.all<{ title: string; artist: string; saves: number }>(),
		db
			.prepare(
				`SELECT p.id, p.title, p.published, COUNT(h.user_key) AS likes
				 FROM news_post p
				 JOIN news_heart h ON h.post_id = p.id
				 GROUP BY p.id, p.title, p.published
				 ORDER BY likes DESC, p.created_at DESC
				 LIMIT 10`
			)
			.all<{ id: string; title: string; published: number; likes: number }>()
	]);

	const t = totalsRow ?? {};
	const payload: EngagementStats = {
		totals: {
			users: t.users ?? 0,
			activeUsers: t.active_users ?? 0,
			djs: t.djs ?? 0,
			admins: t.admins ?? 0,
			savedEpisodes: t.saved_episodes ?? 0,
			follows: t.follows ?? 0,
			episodeLikes: t.episode_likes ?? 0,
			savedTracks: t.saved_tracks ?? 0,
			newsLikes: t.news_likes ?? 0,
			activeShows: t.active_shows ?? 0,
			episodes: t.episodes ?? 0,
			tracks: t.tracks ?? 0,
			publishedPlaylists: t.published_playlists ?? 0,
			last7d: {
				newUsers: t.new_users_7d ?? 0,
				savedEpisodes: t.saved_episodes_7d ?? 0,
				follows: t.follows_7d ?? 0,
				episodeLikes: t.episode_likes_7d ?? 0,
				savedTracks: t.saved_tracks_7d ?? 0,
				newsLikes: t.news_likes_7d ?? 0
			}
		},
		topShows: (showRows.results ?? []).map((r) => ({
			id: r.id,
			title: r.title,
			follows: r.follows ?? 0
		})),
		topEpisodes: (episodeRows.results ?? []).map((r) => ({
			id: r.id,
			showId: r.show_id,
			date: r.date,
			title: r.title,
			showTitle: r.show_title,
			saves: r.saves ?? 0,
			likes: r.likes ?? 0
		})),
		topTracks: (trackRows.results ?? []).map((r) => ({
			title: r.title,
			artist: r.artist,
			saves: r.saves ?? 0
		})),
		topNews: (newsRows.results ?? []).map((r) => ({
			id: r.id,
			title: r.title,
			published: r.published === 1,
			likes: r.likes ?? 0
		}))
	};

	return json(payload, { headers: { 'cache-control': 'private, no-store' } });
};
