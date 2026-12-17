/** Shapes shared by /api/admin/stats and the Studio stats tab. */

export interface EngagementTotals {
	users: number;
	activeUsers: number;
	djs: number;
	admins: number;
	savedEpisodes: number;
	follows: number;
	episodeLikes: number;
	savedTracks: number;
	newsLikes: number;
	activeShows: number;
	episodes: number;
	tracks: number;
	publishedPlaylists: number;
	last7d: {
		newUsers: number;
		savedEpisodes: number;
		follows: number;
		episodeLikes: number;
		savedTracks: number;
		newsLikes: number;
	};
}

export interface StatsShow {
	id: string;
	title: string;
	follows: number;
}

export interface StatsEpisode {
	id: string;
	showId: string;
	date: string;
	title: string;
	showTitle: string;
	saves: number;
	likes: number;
}

export interface StatsTrack {
	title: string;
	artist: string;
	saves: number;
}

export interface StatsNews {
	id: string;
	title: string;
	published: boolean;
	likes: number;
}

export interface EngagementStats {
	totals: EngagementTotals;
	topShows: StatsShow[];
	topEpisodes: StatsEpisode[];
	topTracks: StatsTrack[];
	topNews: StatsNews[];
}
