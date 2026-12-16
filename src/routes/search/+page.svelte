<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import Seo from '$lib/components/Seo.svelte';
	import TagPicker from '$lib/components/TagPicker.svelte';
	import { fetchReplayLengths, replayMinutes } from '$lib/replayLengths';

	let { data } = $props();

	let episodeShow = $state('all');
	let episodeYear = $state('all');

	// Start with the scheduled length (SSR), then hydrate with real recording
	// lengths from AzuraCast after paint.
	let replayLengths = $state<Record<string, number>>({});
	let replayLengthsRequested = false;
	$effect(() => {
		if (replayLengthsRequested) return;
		replayLengthsRequested = true;
		void fetchReplayLengths().then((lengths) => (replayLengths = lengths));
	});

	const episodes = $derived(data.episodes ?? []);

	const episodeShows = $derived(
		[...new Map(episodes.map((e) => [e.show_id, e.show_title])).entries()]
			.map(([id, title]) => ({ id, title }))
			.sort((a, b) => a.title.localeCompare(b.title))
	);

	const episodeYears = $derived(
		[...new Set(episodes.map((e) => e.date.slice(0, 4)))].sort().reverse()
	);

	const visibleEpisodes = $derived(
		episodes.filter(
			(e) =>
				(episodeShow === 'all' || e.show_id === episodeShow) &&
				(episodeYear === 'all' || e.date.startsWith(episodeYear))
		)
	);

	const searchPlaceholder = $derived(
		data.trackTotal > 0
			? `Search ${data.trackTotal} track${data.trackTotal === 1 ? '' : 's'}/artist${
					data.trackTotal === 1 ? '' : 's'
				}`
			: 'Search tracks/artists'
	);

	/** Compact list date: YYYY-MM-DD → DD-MM-YY. */
	function fmtCardDate(dateStr: string) {
		const [y, m, d] = dateStr.split('-');
		return `${d}-${m}-${y.slice(2)}`;
	}

	function fmtDuration(mins: number) {
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		if (h === 0) return `${m} min`;
		return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
	}

	// ---- Search: autocomplete over tracks/artists, episode results ----
	type Suggestion = { kind: 'artist' | 'track'; value: string; sub: string };

	let searchInput = $state('');
	let selectedTags = $state<string[]>(untrack(() => [...(data.selectedTags ?? [])]));
	let suggestions = $state<{
		artists: Array<{ name: string; count: number }>;
		tracks: Array<{ title: string; artist: string }>;
	}>({ artists: [], tracks: [] });
	let suggestionsOpen = $state(false);
	let activeSuggestion = $state(-1);
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let suggestTimer: ReturnType<typeof setTimeout> | null = null;
	let suggestController: AbortController | null = null;

	const flatSuggestions = $derived<Suggestion[]>([
		...suggestions.artists.map((a) => ({
			kind: 'artist' as const,
			value: a.name,
			sub: `${a.count} track${a.count === 1 ? '' : 's'}`
		})),
		...suggestions.tracks.map((t) => ({
			kind: 'track' as const,
			value: t.title,
			sub: t.artist
		}))
	]);

	// Keep the field in step with the URL (back/forward, cleared search).
	$effect(() => {
		searchInput = data.q ?? '';
		selectedTags = data.selectedTags ?? [];
	});

	function applySearch(value: string, tags: string[] = selectedTags) {
		const params = new URLSearchParams();
		const q = value.trim();
		if (q) params.set('q', q);
		if (tags.length > 0) params.set('tags', tags.join(','));
		const qs = params.toString();
		void goto(qs ? `/search?${qs}` : '/search', {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	function onTagsChange(next: string[]) {
		selectedTags = next;
		applySearch(searchInput, next);
		if (searchInput.trim().length >= 2) void loadSuggestions();
	}

	function onSearchInput() {
		suggestionsOpen = true;
		activeSuggestion = -1;
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => applySearch(searchInput), 300);
		if (suggestTimer) clearTimeout(suggestTimer);
		suggestTimer = setTimeout(() => void loadSuggestions(), 150);
	}

	async function loadSuggestions() {
		const q = searchInput.trim();
		if (q.length < 2) {
			suggestions = { artists: [], tracks: [] };
			return;
		}
		suggestController?.abort();
		suggestController = new AbortController();
		try {
			const tagsParam = selectedTags.length
				? `&tags=${encodeURIComponent(selectedTags.join(','))}`
				: '';
			const res = await fetch(
				`/api/search/suggest?q=${encodeURIComponent(q)}${tagsParam}`,
				{
					signal: suggestController.signal
				}
			);
			if (!res.ok) return;
			suggestions = (await res.json()) as typeof suggestions;
		} catch {
			// aborted by a newer keystroke
		}
	}

	function pickSuggestion(index: number) {
		const picked = flatSuggestions[index];
		if (!picked) return;
		searchInput = picked.value;
		suggestionsOpen = false;
		applySearch(picked.value);
	}

	function clearSearch() {
		searchInput = '';
		suggestions = { artists: [], tracks: [] };
		suggestionsOpen = false;
		applySearch('');
	}

	function onSearchKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			suggestionsOpen = false;
			return;
		}
		if (!suggestionsOpen || flatSuggestions.length === 0) {
			if (e.key === 'Enter') {
				e.preventDefault();
				applySearch(searchInput);
				suggestionsOpen = false;
			}
			return;
		}
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			activeSuggestion = (activeSuggestion + 1) % flatSuggestions.length;
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			activeSuggestion = activeSuggestion <= 0 ? flatSuggestions.length - 1 : activeSuggestion - 1;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (activeSuggestion >= 0) pickSuggestion(activeSuggestion);
			else {
				applySearch(searchInput);
				suggestionsOpen = false;
			}
		}
	}
</script>

<svelte:head>
	<title>Search — Version Radio</title>
</svelte:head>

<Seo
	title="Search — Version Radio"
	description="Search Version Radio episodes by track, artist or tag."
	url="/search"
/>

<div class="page">
	<header class="head">
		<h1 class="h-lg">Search</h1>
		<p class="subtitle mono">Search episodes by track, artist or tag.</p>
	</header>

	<div class="toolbar">
		<div class="search-wrap">
			<input
				class="search-input"
				type="text"
				placeholder={searchPlaceholder}
				bind:value={searchInput}
				oninput={onSearchInput}
				onkeydown={onSearchKeydown}
				onfocus={() => (suggestionsOpen = true)}
				onblur={() => setTimeout(() => (suggestionsOpen = false), 150)}
				role="combobox"
				aria-expanded={suggestionsOpen && flatSuggestions.length > 0}
				aria-controls="episode-suggestions"
				aria-autocomplete="list"
				aria-activedescendant={activeSuggestion >= 0
					? `episode-suggestion-${activeSuggestion}`
					: undefined}
			/>
			{#if searchInput}
				<button class="search-clear" type="button" onclick={clearSearch} aria-label="Clear search"
					>×</button
				>
			{/if}
			{#if suggestionsOpen && flatSuggestions.length > 0}
				<ul class="suggestions" id="episode-suggestions" role="listbox">
					{#each flatSuggestions as s, i (s.kind + s.value + i)}
						<li
							id={`episode-suggestion-${i}`}
							role="option"
							aria-selected={activeSuggestion === i}
							class:active={activeSuggestion === i}
						>
							<button
								type="button"
								class="suggestion"
								onmousedown={(e) => {
									e.preventDefault();
									pickSuggestion(i);
								}}
							>
								<span class="sug-tag mono">{s.kind === 'artist' ? 'Artist' : 'Track'}</span>
								<span class="sug-value">{s.value}</span>
								{#if s.sub}<span class="sug-sub mono">{s.sub}</span>{/if}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
		<div class="filter-stack">
			<div class="sort-control">
				<label class="sort-label mono" for="episode-show">Show</label>
				<select id="episode-show" class="sort-select" bind:value={episodeShow}>
					<option value="all">All shows</option>
					{#each episodeShows as s (s.id)}
						<option value={s.id}>{s.title}</option>
					{/each}
				</select>
			</div>
			<div class="sort-control">
				<label class="sort-label mono" for="episode-year">Year</label>
				<select id="episode-year" class="sort-select" bind:value={episodeYear}>
					<option value="all">All years</option>
					{#each episodeYears as y (y)}
						<option value={y}>{y}</option>
					{/each}
				</select>
			</div>
			<div class="sort-control">
				<span class="sort-label mono">Tags</span>
				<TagPicker tags={data.tags} selected={selectedTags} onchange={onTagsChange} />
			</div>
		</div>
		<span class="empty mono">
			{#if data.q}
				{visibleEpisodes.length} matching episode{visibleEpisodes.length === 1 ? '' : 's'}
			{:else}
				{visibleEpisodes.length} episode{visibleEpisodes.length === 1 ? '' : 's'}
			{/if}
		</span>
	</div>

	{#if visibleEpisodes.length === 0}
		<p class="empty mono">
			{data.q ? `No episodes contain “${data.q}”.` : 'No episodes yet.'}
		</p>
	{:else}
		<ul class="episode-list">
			{#each visibleEpisodes as e (e.id)}
				{@const episodeHref = `/shows/${e.show_id}/${e.id}${
					e.count === 1 && typeof e.markSeconds === 'number' && e.markSeconds > 0
						? `?t=${e.markSeconds}`
						: ''
				}`}
				<li>
					<a class="episode-row" href={episodeHref}>
						<span class="ep-date mono">{fmtCardDate(e.date)}</span>
						<span class="ep-show mono">{e.show_title}</span>
						<span class="ep-main">
							<span class="ep-title">{e.episode_title ?? e.show_title}</span>
							{#if e.count}
								<span class="ep-match mono"
									>{e.count} matching track{e.count === 1 ? '' : 's'} · {e.labels?.join(
										' · '
									)}</span
								>
							{/if}
						</span>
						<span class="ep-meta mono">
							{#if e.replay_url}▶ Replay · {/if}{fmtDuration(
								replayMinutes(e.replay_url, replayLengths, e.duration_minutes)
							)}
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.page {
		padding: var(--vr-pad);
	}

	.head {
		margin: 0 0 1.5rem;
		border-bottom: 1px solid var(--vr-line);
		padding-bottom: 1rem;
	}

	.head h1 {
		margin: 0;
	}

	.subtitle {
		margin: 0.5rem 0 0;
		color: var(--vr-muted);
	}

	.empty {
		color: var(--vr-muted);
	}

	.toolbar {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1.5rem;
		flex-wrap: wrap;
		margin: 0 0 1.5rem;
	}

	.filter-stack {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.sort-control {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.sort-label {
		color: var(--vr-muted);
		font-size: 0.72rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.sort-select {
		background: var(--vr-surface-low);
		color: var(--vr-text);
		border: 1px solid var(--vr-line);
		padding: 0.35rem 0.5rem;
		font-family: var(--vr-font-mono);
		font-size: 0.72rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		cursor: pointer;
	}

	.sort-select option {
		background: var(--vr-surface);
	}

	.episode-list {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--vr-line);
	}

	.episode-list li {
		border-bottom: 1px solid var(--vr-line-muted);
	}

	.episode-row {
		display: grid;
		grid-template-columns: 6.5rem 15rem minmax(0, 1fr) auto;
		gap: 1rem;
		align-items: baseline;
		padding: 0.85rem 0.5rem;
		color: inherit;
		text-decoration: none;
	}

	.episode-row:hover {
		background: var(--vr-surface-low);
	}

	.ep-date {
		color: var(--vr-muted);
		font-variant-numeric: tabular-nums;
	}

	.ep-show {
		color: var(--vr-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ep-title {
		font-weight: 600;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ep-main {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-width: 0;
	}

	.ep-match {
		color: var(--vr-muted);
		font-size: 0.72rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ep-meta {
		color: var(--vr-muted);
		white-space: nowrap;
		text-align: right;
	}

	/* ---- Search: input + autocomplete ---- */
	.search-wrap {
		position: relative;
		flex: 1 1 20rem;
		min-width: 15rem;
		max-width: 32rem;
	}

	.search-input {
		width: 100%;
		box-sizing: border-box;
		background: var(--vr-surface-low);
		color: var(--vr-text);
		border: 1px solid var(--vr-line);
		padding: 0.5rem 2rem 0.5rem 0.6rem;
		font-family: var(--vr-font-mono);
		font-size: 0.75rem;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.search-input::placeholder {
		color: var(--vr-faint);
		text-transform: none;
		letter-spacing: 0;
	}

	.search-input:focus {
		outline: none;
		border-color: var(--vr-text);
	}

	.search-clear {
		position: absolute;
		top: 50%;
		right: 0.35rem;
		transform: translateY(-50%);
		background: none;
		border: none;
		color: var(--vr-muted);
		font-size: 1.1rem;
		line-height: 1;
		cursor: pointer;
		padding: 0.15rem 0.3rem;
	}

	.search-clear:hover {
		color: var(--vr-text);
	}

	.suggestions {
		position: absolute;
		z-index: 20;
		top: calc(100% + 0.25rem);
		left: 0;
		right: 0;
		margin: 0;
		padding: 0.25rem 0;
		list-style: none;
		background: var(--vr-surface);
		border: 1px solid var(--vr-line);
		max-height: 16rem;
		overflow-y: auto;
		box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35);
	}

	.suggestions li.active,
	.suggestions li:hover {
		background: var(--vr-surface-high);
	}

	.suggestion {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		width: 100%;
		box-sizing: border-box;
		padding: 0.45rem 0.6rem;
		background: none;
		border: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.sug-tag {
		flex-shrink: 0;
		color: var(--vr-faint);
		font-size: 0.65rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		width: 3.2rem;
	}

	.sug-value {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	.sug-sub {
		flex-shrink: 0;
		color: var(--vr-muted);
		font-size: 0.72rem;
		max-width: 45%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	@media (max-width: 640px) {
		.episode-row {
			grid-template-columns: 1fr auto;
			grid-template-areas:
				'date meta'
				'title title'
				'show show';
			column-gap: 0.5rem;
			row-gap: 0.15rem;
		}

		.ep-date {
			grid-area: date;
		}

		.ep-meta {
			grid-area: meta;
		}

		.ep-main {
			grid-area: title;
		}

		.ep-title {
			white-space: normal;
		}

		.ep-show {
			grid-area: show;
		}

		.search-wrap {
			flex: 1 1 100%;
			max-width: none;
			min-width: 0;
		}

		/* A field under 16px makes phones auto-zoom on focus. Pin the search
		   field to 1rem so tapping it never magnifies the page, and ease the
		   mono tracking so the uppercase text still fits. */
		.search-input {
			font-size: 1rem;
			letter-spacing: 0.02em;
		}
	}
</style>
