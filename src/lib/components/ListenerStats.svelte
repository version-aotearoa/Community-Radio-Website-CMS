<script lang="ts">
	import { onMount } from 'svelte';
	import type { ListenerStats, ReplayStat } from '$lib/listenerStats';

	interface Props {
		/** Poll cadence; the tab pauses while hidden. */
		intervalMs?: number;
	}
	let { intervalMs = 60_000 }: Props = $props();

	let stats = $state<ListenerStats | null>(null);
	let error = $state('');
	let loading = $state(false);
	let replayWindow = $state<'day' | 'week'>('day');

	async function load() {
		loading = true;
		try {
			const res = await fetch('/api/admin/listeners', { headers: { accept: 'application/json' } });
			if (!res.ok) throw new Error(`${res.status}`);
			stats = (await res.json()) as ListenerStats;
			error = '';
		} catch (e) {
			error = e instanceof Error ? e.message : 'failed';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void load();
		const timer = setInterval(() => {
			if (!document.hidden) void load();
		}, intervalMs);
		const onVisible = () => {
			if (!document.hidden) void load();
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	function fmtMinutes(seconds: number): string {
		const mins = Math.round(seconds / 60);
		if (mins < 1) return '—';
		if (mins < 60) return `${mins}m`;
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		return m ? `${h}h ${m}m` : `${h}h`;
	}

	const regionNames = (() => {
		try {
			return new Intl.DisplayNames(['en'], { type: 'region' });
		} catch {
			return null;
		}
	})();

	function countryLabel(code: string | null): string {
		if (!code) return 'Unknown';
		try {
			return regionNames?.of(code) ?? code;
		} catch {
			return code;
		}
	}

	function dayLabel(day: string): string {
		const d = new Date(`${day}T00:00:00Z`);
		if (Number.isNaN(d.getTime())) return day;
		return new Intl.DateTimeFormat('en-NZ', {
			weekday: 'short',
			day: '2-digit',
			timeZone: 'UTC'
		}).format(d);
	}

	function hourLabel(hour: string): string {
		return `${hour.slice(11, 13)}:00`;
	}

	const kindLabel: Record<string, string> = {
		live: 'Live DJ',
		're-air': 'Re-air',
		on_demand: 'On demand'
	};

	const dayMax = $derived(Math.max(1, ...(stats?.days ?? []).map((d) => d.peakStreams)));
	const hourMax = $derived(Math.max(1, ...(stats?.hours ?? []).map((h) => h.peakStreams)));
	const replays = $derived(
		replayWindow === 'day' ? (stats?.replays.day ?? []) : (stats?.replays.week ?? [])
	);

	function playSplit(row: ReplayStat): string {
		const parts: string[] = [];
		if (row.onDemandSeconds > 0) parts.push(`OD ${fmtMinutes(row.onDemandSeconds)}`);
		if (row.reairSeconds > 0) parts.push(`RA ${fmtMinutes(row.reairSeconds)}`);
		return parts.join(' · ');
	}
</script>

<div class="ls">
	<div class="ls-head">
		<h2>Listener stats</h2>
		<div class="ls-actions">
			<span class="ls-hint mono">website players · 60s beats</span>
			<button class="ls-refresh mono" onclick={() => load()} disabled={loading}>
				{loading ? 'Refreshing…' : 'Refresh'}
			</button>
		</div>
	</div>

	{#if error}
		<p class="ls-error mono">Could not load stats ({error}).</p>
	{/if}

	{#if stats}
		<div class="ls-now">
			<div class="ls-figure">
				<span class="ls-num">{stats.now.streams}</span>
				<span class="ls-cap mono">streams now</span>
			</div>
			<div class="ls-figure">
				<span class="ls-num">{stats.now.people}</span>
				<span class="ls-cap mono">people now</span>
			</div>
			<div class="ls-figure">
				<span class="ls-num">{stats.now.members}</span>
				<span class="ls-cap mono">signed in</span>
			</div>
			<div class="ls-figure muted-figure">
				<span class="ls-num">{stats.server ? stats.server.total : '—'}</span>
				<span class="ls-cap mono">stream server total</span>
			</div>
		</div>

		{#if stats.airing}
			<p class="ls-airing mono">
				On air:
				{#if stats.airing.kind === 're-air' && stats.airing.broadcastId && stats.airing.showId}
					<a href={`/shows/${stats.airing.showId}/${stats.airing.broadcastId}`}>
						{stats.airing.title === stats.airing.showTitle
							? stats.airing.title
							: `${stats.airing.showTitle} · ${stats.airing.title}`}
					</a>
					<span class="tag">re-air</span>
				{:else}
					{stats.airing.title}
					<span class="tag">live</span>
				{/if}
			</p>
		{/if}

		<p class="ls-note">
			Stream-server total comes from AzuraCast and includes apps and its own recorder (ffmpeg);
			the website figures count only listeners of this site.
		</p>

		<div class="ls-grid">
			<div class="ls-panel">
				<h3 class="mono">By kind</h3>
				<ul class="ls-list">
					{#each Object.entries(stats.now.byKind) as [kind, count]}
						<li>
							<span>{kindLabel[kind] ?? kind}</span>
							<span class="mono">{count}</span>
						</li>
					{/each}
				</ul>
			</div>

			<div class="ls-panel">
				<h3 class="mono">Where</h3>
				{#if stats.now.byCountry.length === 0}
					<p class="ls-empty">Nobody listening right now.</p>
				{:else}
					<ul class="ls-list">
						{#each stats.now.byCountry.slice(0, 8) as row}
							<li>
								<span>
									{countryLabel(row.country)}{#if row.region}<span class="ls-region">
											· {row.region}</span
										>{/if}
								</span>
								<span class="mono">{row.streams}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<div class="ls-panel">
				<h3 class="mono">Devices</h3>
				{#if stats.now.byDevice.length === 0}
					<p class="ls-empty">—</p>
				{:else}
					<ul class="ls-list">
						{#each stats.now.byDevice as row}
							<li>
								<span>{row.device ?? 'unknown'}</span>
								<span class="mono">{row.streams}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</div>

		<div class="ls-panel wide">
			<h3 class="mono">Last 7 days — peak streams</h3>
			{#if stats.days.length === 0}
				<p class="ls-empty">No history yet.</p>
			{:else}
				<div class="ls-bars">
					{#each stats.days as day}
						<div class="ls-bar-col" title={`${day.day} · ${fmtMinutes(day.seconds)} listened`}>
							<span class="ls-bar-val mono">{day.peakStreams}</span>
							<div class="ls-bar-track">
								<div class="ls-bar" style:height={`${(day.peakStreams / dayMax) * 100}%`}></div>
							</div>
							<span class="ls-bar-label mono">{dayLabel(day.day)}</span>
							<span class="ls-bar-sub mono">{day.people}p</span>
						</div>
					{/each}
				</div>
			{/if}
		</div>

		<div class="ls-panel wide">
			<h3 class="mono">Hourly (last 24h) — peak streams</h3>
			{#if stats.hours.length === 0}
				<p class="ls-empty">No hourly samples yet.</p>
			{:else}
				<ul class="ls-hours">
					{#each stats.hours.slice(-24) as row}
						<li>
							<span class="ls-hour mono">{hourLabel(row.hour)}</span>
							<span class="ls-kind">{kindLabel[row.kind] ?? row.kind}</span>
							<span class="ls-hour-track">
								<span
									class="ls-hour-fill"
									class:live={row.kind === 'live'}
									class:reair={row.kind === 're-air'}
									style:width={`${(row.peakStreams / hourMax) * 100}%`}
								></span>
							</span>
							<span class="ls-hour-val mono">{row.peakStreams}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		<div class="ls-panel wide">
			<div class="ls-panel-head">
				<h3 class="mono">Replays</h3>
				<div class="ls-toggle">
					<button
						class="ls-tab mono"
						class:active={replayWindow === 'day'}
						onclick={() => (replayWindow = 'day')}>24h</button
					>
					<button
						class="ls-tab mono"
						class:active={replayWindow === 'week'}
						onclick={() => (replayWindow = 'week')}>7 days</button
					>
				</div>
			</div>

			{#if replays.length === 0}
				<p class="ls-empty">No replay listening recorded for this window.</p>
			{:else}
				<table class="ls-table">
					<thead>
						<tr>
							<th>Episode</th>
							<th>Plays</th>
							<th>Listened</th>
							<th>Peak</th>
						</tr>
					</thead>
					<tbody>
						{#each replays as row}
							<tr>
								<td>
									<a href={`/shows/${row.showId}/${row.broadcastId}`}>{row.showTitle}</a>
									<span class="ls-sub mono"
										>{#if row.title !== row.showTitle}{row.title} · {/if}{row.date}</span
									>
								</td>
								<td class="mono">{row.plays}</td>
								<td class="mono">
									{fmtMinutes(row.onDemandSeconds + row.reairSeconds)}
									<span class="ls-sub">{playSplit(row)}</span>
								</td>
								<td class="mono">{row.peak}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</div>
	{/if}
</div>

<style>
	.ls {
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
		padding: 1.25rem 1.5rem;
		margin-bottom: 1.5rem;
	}

	.ls-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.ls-head h2 {
		margin: 0;
		font-family: var(--vr-font-mono);
		font-size: 0.82rem;
		font-weight: 500;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.ls-actions {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.ls-hint {
		font-size: 0.68rem;
		color: var(--vr-faint);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.ls-refresh {
		background: none;
		border: 1px solid var(--vr-border);
		color: var(--vr-text);
		font-size: 0.68rem;
		padding: 0.3rem 0.6rem;
		cursor: pointer;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.ls-refresh:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.ls-error {
		color: var(--vr-red);
		font-size: 0.75rem;
	}

	.ls-now {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
		gap: 1rem;
		margin: 1rem 0 0.75rem;
	}

	.ls-figure {
		border: 1px solid var(--vr-line-muted);
		padding: 0.75rem 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.muted-figure {
		border-style: dashed;
	}

	.ls-num {
		font-family: var(--vr-font-headline);
		font-size: 2rem;
		line-height: 1;
	}

	.ls-cap {
		font-size: 0.65rem;
		color: var(--vr-faint);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.ls-airing {
		margin: 0.25rem 0 0;
		font-size: 0.8rem;
	}

	.ls-airing a {
		color: var(--vr-green);
	}

	.tag {
		margin-left: 0.4rem;
		border: 1px solid var(--vr-border);
		padding: 0.05rem 0.35rem;
		font-size: 0.6rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--vr-muted);
	}

	.ls-note {
		margin: 0.6rem 0 1.25rem;
		font-size: 0.72rem;
		color: var(--vr-faint);
		max-width: 70ch;
	}

	.ls-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 1rem;
	}

	.ls-panel {
		border: 1px solid var(--vr-line-muted);
		padding: 0.8rem 0.9rem;
		margin-bottom: 1rem;
	}

	.ls-panel.wide {
		grid-column: 1 / -1;
	}

	.ls-panel h3 {
		margin: 0 0 0.6rem;
		font-size: 0.68rem;
		font-weight: 500;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--vr-muted);
	}

	.ls-panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.ls-toggle {
		display: flex;
		gap: 0.25rem;
	}

	.ls-tab {
		background: none;
		border: 1px solid var(--vr-border);
		color: var(--vr-muted);
		font-size: 0.65rem;
		padding: 0.2rem 0.5rem;
		cursor: pointer;
	}

	.ls-tab.active {
		border-color: var(--vr-green);
		color: var(--vr-green);
	}

	.ls-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}

	.ls-list li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		font-size: 0.82rem;
	}

	.ls-region {
		color: var(--vr-faint);
	}

	.ls-empty {
		margin: 0;
		font-size: 0.78rem;
		color: var(--vr-faint);
	}

	.ls-bars {
		display: flex;
		align-items: flex-end;
		gap: 0.5rem;
		height: 140px;
	}

	.ls-bar-col {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-end;
		gap: 0.3rem;
		height: 100%;
	}

	.ls-bar-val {
		font-size: 0.68rem;
		color: var(--vr-muted);
	}

	.ls-bar-track {
		flex: 1;
		width: 100%;
		display: flex;
		align-items: flex-end;
	}

	.ls-bar {
		width: 100%;
		min-height: 2px;
		background: var(--vr-text);
	}

	.ls-bar-label {
		font-size: 0.62rem;
		color: var(--vr-muted);
		text-transform: uppercase;
	}

	.ls-bar-sub {
		font-size: 0.58rem;
		color: var(--vr-faint);
	}

	.ls-hours {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		max-height: 260px;
		overflow: auto;
	}

	.ls-hours li {
		display: grid;
		grid-template-columns: 3.2rem 5.5rem 1fr 1.5rem;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.72rem;
	}

	.ls-hour {
		color: var(--vr-muted);
	}

	.ls-kind {
		color: var(--vr-faint);
	}

	.ls-hour-track {
		height: 6px;
		background: var(--vr-surface-high);
		display: block;
	}

	.ls-hour-fill {
		display: block;
		height: 100%;
		min-width: 1px;
		background: var(--vr-muted);
	}

	.ls-hour-fill.live {
		background: var(--vr-green);
	}

	.ls-hour-fill.reair {
		background: var(--vr-text);
	}

	.ls-hour-val {
		text-align: right;
		color: var(--vr-muted);
	}

	.ls-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.8rem;
	}

	.ls-table th {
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

	.ls-table td {
		padding: 0.45rem 0.4rem;
		border-bottom: 1px solid var(--vr-surface-high);
		vertical-align: top;
	}

	.ls-table a {
		color: var(--vr-text);
	}

	.ls-sub {
		display: block;
		font-size: 0.65rem;
		color: var(--vr-faint);
		margin-top: 0.1rem;
	}

	@media (max-width: 640px) {
		.ls {
			padding: 1rem;
		}

		.ls-table th:nth-child(4),
		.ls-table td:nth-child(4) {
			display: none;
		}
	}
</style>
