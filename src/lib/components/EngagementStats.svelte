<script lang="ts">
	import { onMount } from 'svelte';
	import type { EngagementStats } from '$lib/engagementStats';

	let stats = $state<EngagementStats | null>(null);
	let error = $state('');
	let loading = $state(false);

	async function load() {
		loading = true;
		try {
			const res = await fetch('/api/admin/stats', { headers: { accept: 'application/json' } });
			if (!res.ok) throw new Error(`${res.status}`);
			stats = (await res.json()) as EngagementStats;
			error = '';
		} catch (e) {
			error = e instanceof Error ? e.message : 'failed';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void load();
	});

	function fmtDate(dateStr: string): string {
		const d = new Date(`${dateStr}T00:00:00Z`);
		if (Number.isNaN(d.getTime())) return dateStr;
		return new Intl.DateTimeFormat('en-NZ', {
			day: '2-digit',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(d);
	}
</script>

<div class="es">
	<div class="es-head">
		<h2>Stats</h2>
		<div class="es-actions">
			<span class="es-hint mono">engagement · saved, follows, likes</span>
			<button class="es-refresh mono" onclick={() => load()} disabled={loading}>
				{loading ? 'Refreshing…' : 'Refresh'}
			</button>
		</div>
	</div>

	{#if error}
		<p class="es-error mono">Could not load stats ({error}).</p>
	{/if}

	{#if stats}
		<div class="es-figures">
			<div class="es-figure">
				<span class="es-num">{stats.totals.users}</span>
				<span class="es-cap mono">users</span>
				<span class="es-sub mono">
					{stats.totals.activeUsers} active · {stats.totals.djs} DJ · {stats.totals.admins} admin
				</span>
				<span class="es-week mono">+{stats.totals.last7d.newUsers} this week</span>
			</div>
			<div class="es-figure">
				<span class="es-num">{stats.totals.savedEpisodes}</span>
				<span class="es-cap mono">saved episodes</span>
				<span class="es-week mono">+{stats.totals.last7d.savedEpisodes} this week</span>
			</div>
			<div class="es-figure">
				<span class="es-num">{stats.totals.follows}</span>
				<span class="es-cap mono">followed shows</span>
				<span class="es-week mono">+{stats.totals.last7d.follows} this week</span>
			</div>
			<div class="es-figure">
				<span class="es-num">{stats.totals.episodeLikes}</span>
				<span class="es-cap mono">episode likes</span>
				<span class="es-week mono">+{stats.totals.last7d.episodeLikes} this week</span>
			</div>
			<div class="es-figure">
				<span class="es-num">{stats.totals.savedTracks}</span>
				<span class="es-cap mono">saved tracks</span>
				<span class="es-week mono">+{stats.totals.last7d.savedTracks} this week</span>
			</div>
			<div class="es-figure">
				<span class="es-num">{stats.totals.newsLikes}</span>
				<span class="es-cap mono">news likes</span>
				<span class="es-week mono">+{stats.totals.last7d.newsLikes} this week</span>
			</div>
		</div>

		<p class="es-note">
			{stats.totals.activeShows} active shows · {stats.totals.episodes} episodes · {stats.totals.tracks}
			tracks · {stats.totals.publishedPlaylists} published playlists
		</p>

		<div class="es-grid">
			<div class="es-panel">
				<h3 class="mono">Most followed shows</h3>
				{#if stats.topShows.length === 0}
					<p class="es-empty">Nothing yet.</p>
				{:else}
					<ul class="es-list">
						{#each stats.topShows as row}
							<li>
								<a href={`/shows/${row.id}`} target="_blank" rel="noopener">{row.title}</a>
								<span class="mono">{row.follows}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<div class="es-panel">
				<h3 class="mono">Most saved tracks</h3>
				{#if stats.topTracks.length === 0}
					<p class="es-empty">Nothing yet.</p>
				{:else}
					<ul class="es-list">
						{#each stats.topTracks as row}
							<li>
								<span class="es-track">
									{row.title}{#if row.artist}<span class="es-track-artist"> — {row.artist}</span>{/if}
								</span>
								<span class="mono">{row.saves}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<div class="es-panel wide">
				<h3 class="mono">Most saved / liked episodes</h3>
				{#if stats.topEpisodes.length === 0}
					<p class="es-empty">Nothing yet.</p>
				{:else}
					<table class="es-table">
						<thead>
							<tr>
								<th>Episode</th>
								<th class="num">Saves</th>
								<th class="num">Likes</th>
							</tr>
						</thead>
						<tbody>
							{#each stats.topEpisodes as row}
								<tr>
									<td>
										<a href={`/shows/${row.showId}/${row.id}`} target="_blank" rel="noopener">
											{row.title}
										</a>
										<span class="es-sub">
											{row.showTitle} · {fmtDate(row.date)}
										</span>
									</td>
									<td class="mono num">{row.saves}</td>
									<td class="mono num">{row.likes}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>

			<div class="es-panel wide">
				<h3 class="mono">Most liked news posts</h3>
				{#if stats.topNews.length === 0}
					<p class="es-empty">Nothing yet.</p>
				{:else}
					<ul class="es-list">
						{#each stats.topNews as row}
							<li>
								<span>
									<a href={`/news/${row.id}`} target="_blank" rel="noopener">{row.title}</a>
									{#if !row.published}<span class="es-tag mono">draft</span>{/if}
								</span>
								<span class="mono">{row.likes}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.es {
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
		padding: 1.25rem 1.5rem;
		margin-bottom: 1.5rem;
	}

	.es-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.es-head h2 {
		margin: 0;
		font-family: var(--vr-font-mono);
		font-size: 0.82rem;
		font-weight: 500;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.es-actions {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.es-hint {
		font-size: 0.68rem;
		color: var(--vr-faint);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.es-refresh {
		background: none;
		border: 1px solid var(--vr-border);
		color: var(--vr-text);
		font-size: 0.68rem;
		padding: 0.3rem 0.6rem;
		cursor: pointer;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.es-refresh:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.es-error {
		color: var(--vr-red);
		font-size: 0.75rem;
	}

	.es-figures {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 1rem;
		margin: 1rem 0 0.75rem;
	}

	.es-figure {
		border: 1px solid var(--vr-line-muted);
		padding: 0.75rem 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.es-num {
		font-family: var(--vr-font-headline);
		font-size: 2rem;
		line-height: 1;
	}

	.es-cap {
		font-size: 0.65rem;
		color: var(--vr-faint);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.es-sub {
		font-size: 0.65rem;
		color: var(--vr-faint);
	}

	.es-week {
		font-size: 0.62rem;
		color: var(--vr-muted);
		letter-spacing: 0.04em;
	}

	.es-note {
		margin: 0.6rem 0 1.25rem;
		font-size: 0.72rem;
		color: var(--vr-faint);
	}

	.es-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 1rem;
	}

	.es-panel {
		border: 1px solid var(--vr-line-muted);
		padding: 0.8rem 0.9rem;
	}

	.es-panel.wide {
		grid-column: 1 / -1;
	}

	.es-panel h3 {
		margin: 0 0 0.6rem;
		font-size: 0.68rem;
		font-weight: 500;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--vr-muted);
	}

	.es-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}

	.es-list li {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 1rem;
		font-size: 0.82rem;
	}

	.es-list a,
	.es-table a {
		color: var(--vr-text);
	}

	.es-track {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.es-track-artist {
		color: var(--vr-muted);
	}

	.es-empty {
		margin: 0;
		font-size: 0.78rem;
		color: var(--vr-faint);
	}

	.es-tag {
		margin-left: 0.4rem;
		border: 1px dashed var(--vr-line-muted);
		padding: 0.05rem 0.3rem;
		font-size: 0.58rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--vr-faint);
	}

	.es-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.8rem;
	}

	.es-table th {
		text-align: left;
		font-family: var(--vr-font-mono);
		font-size: 0.65rem;
		font-weight: 500;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--vr-faint);
		border-bottom: 1px solid var(--vr-line-muted);
		padding: 0.35rem 0.4rem;
	}

	.es-table td {
		padding: 0.45rem 0.4rem;
		border-bottom: 1px solid var(--vr-surface-high);
		vertical-align: top;
	}

	.es-table .num {
		text-align: right;
		white-space: nowrap;
		width: 4rem;
	}

	.es-table .es-sub {
		display: block;
		margin-top: 0.1rem;
	}

	@media (max-width: 640px) {
		.es {
			padding: 1rem;
		}
	}
</style>
