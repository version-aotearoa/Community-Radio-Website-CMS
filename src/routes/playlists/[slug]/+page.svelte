<script lang="ts">
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import Seo from '$lib/components/Seo.svelte';
	import ArrowChip from '$lib/components/ArrowChip.svelte';
	import { bandcampArtUrl } from '$lib/bandcamp';
	import { tagLabel } from '$lib/trackTags';
	import {
		playback,
		playQueue,
		playQueueAt,
		requestSetPlaying,
		startPlayQueue,
		streamPlaying,
		type QueueItem
	} from '$lib/stores/player';

	interface Track {
		id: string;
		title: string;
		artist: string;
		album: string;
		url: string;
		tags: string;
		mark_seconds: number | null;
		art: string;
		show_id: string;
		show_title: string;
		broadcast_id: string;
		broadcast_date: string;
		stream_art_id: string | null;
	}

	let { data } = $props();

	const playlist = $derived(data.playlist);
	const tracks = $derived(data.tracks as Track[]);
	/** Visible sort: ?order=reverse flips the displayed list (and Play all order). */
	let reversed = $state(page.url.searchParams.get('order') === 'reverse');
	// Keep in step with the URL (back/forward across ?order=reverse states).
	$effect(() => {
		reversed = page.url.searchParams.get('order') === 'reverse';
	});
	const displayed = $derived(reversed ? [...tracks].reverse() : tracks);
	/** Which rows have their episode/date sub-row open, keyed by track id. */
	let expandedRows = $state<Record<string, boolean>>({});
	/** Why the last play attempt produced no audio (e.g. broken Bandcamp link). */
	let playError = $state('');
	/** Full-size cover viewer. */
	let coverDialog = $state<HTMLDialogElement | null>(null);
	const trackIds = $derived(new Set(tracks.map((t) => t.id)));

	const playingHere = $derived(
		$streamPlaying &&
			$playback.kind === 'media' &&
			$playback.trackId != null &&
			trackIds.has($playback.trackId)
	);
	const queuedHere = $derived(
		$playQueue.length > 0 && $playQueue.some((item) => trackIds.has(item.trackId))
	);

	const BANDCAMP_PLACEHOLDER = '/bandcamp-placeholder.svg';
	/** Freshly-resolved Bandcamp art per track (filled by the background prefetch). */
	let trackMeta = $state<Record<string, { art: string | null }>>({});

	function artFor(t: Track): string {
		return trackMeta[t.id]?.art ?? bandcampArtUrl(t.stream_art_id) ?? BANDCAMP_PLACEHOLDER;
	}

	function onArtError(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		if (!img.src.endsWith(BANDCAMP_PLACEHOLDER)) img.src = BANDCAMP_PLACEHOLDER;
	}

	/**
	 * Rows without a cached Bandcamp art id get resolved in the background
	 * (two at a time, capped), reusing the same endpoint the player uses — it
	 * caches title/art in D1, so only the first visitor pays the fetch.
	 */
	async function prefetchMissing() {
		const pending = tracks.filter((t) => !t.stream_art_id).slice(0, 30);
		if (pending.length === 0) return;
		let cursor = 0;
		async function worker() {
			while (cursor < pending.length) {
				const t = pending[cursor++];
				if (trackMeta[t.id]?.art) continue;
				try {
					const res = await fetch(`/api/tracks/${t.id}/stream`);
					if (res.ok) {
						const body = (await res.json()) as { art?: string | null };
						trackMeta[t.id] = { art: body.art ?? null };
					}
				} catch {
					// best-effort prefetch
				}
				if (cursor < pending.length) await new Promise((r) => setTimeout(r, 200));
			}
		}
		await Promise.all([worker(), worker()]);
	}

	onMount(() => {
		void prefetchMissing();
	});


	function currentTrackId(): string | null {
		return $playback.kind === 'media' ? ($playback.trackId ?? null) : null;
	}

	function fmtDate(dateStr: string): string {
		return new Intl.DateTimeFormat('en-NZ', {
			day: '2-digit',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		})
			.format(new Date(`${dateStr}T00:00:00Z`))
			.replace(/\s/g, ' ');
	}

	function shuffled<T>(items: T[]): T[] {
		const out = [...items];
		const rand = new Uint32Array(1);
		for (let i = out.length - 1; i > 0; i--) {
			crypto.getRandomValues(rand);
			const j = rand[0] % (i + 1);
			[out[i], out[j]] = [out[j], out[i]];
		}
		return out;
	}

	function queueItems(order: Track[]): QueueItem[] {
		return order.map((t) => ({
			trackId: t.id,
			title: t.title,
			artist: t.artist || null,
			art: bandcampArtUrl(t.stream_art_id) ?? t.art ?? null,
			show: { id: t.show_id, title: t.show_title },
			href: `/shows/${t.show_id}/${t.broadcast_id}`,
			broadcastId: t.broadcast_id,
			date: t.broadcast_date
		}));
	}

	function toggleRow(id: string) {
		expandedRows = { ...expandedRows, [id]: !expandedRows[id] };
	}

	function toggleReverse() {
		reversed = !reversed;
		const url = new URL(page.url);
		if (reversed) url.searchParams.set('order', 'reverse');
		else url.searchParams.delete('order');
		replaceState(url, {});
	}

	function showPlayFailure(result: { failedTitle: string | null; error: string | null }) {
		const base = `Couldn't play ${result.failedTitle ? `“${result.failedTitle}”` : 'this track'}`;
		playError = result.error ? `${base}: ${result.error}` : `${base}.`;
	}

	async function playAll(forceShuffle = false) {
		if (tracks.length === 0) return;
		if (playingHere) {
			requestSetPlaying(false);
			return;
		}
		playError = '';
		const order =
			forceShuffle || playlist.sort === 'random' ? shuffled(displayed) : [...displayed];
		startPlayQueue(queueItems(order), order[0].id);
		const result = await playQueueAt(0);
		if (!result.ok) showPlayFailure(result);
	}

	async function playRow(index: number) {
		const track = displayed[index];
		if (!track) return;
		if (currentTrackId() === track.id) {
			if ($streamPlaying) requestSetPlaying(false);
			else requestSetPlaying(true);
			return;
		}
		playError = '';
		startPlayQueue(queueItems(displayed), track.id);
		const result = await playQueueAt(index);
		if (!result.ok) showPlayFailure(result);
	}
</script>

<svelte:head>
	<title>{playlist.title} — Playlists — Version Radio</title>
</svelte:head>

<Seo
	title={`${playlist.title} — Playlists — Version Radio`}
	description={playlist.description || 'A playlist from the Version Radio archive.'}
	image={playlist.image ?? undefined}
	url={`/playlists/${playlist.id}`}
/>

<div class="page">
	<header class="head">
		<div class="head-top">
			<p class="back mono"><a href="/playlists"><ArrowChip dir="left" /> Playlists</a></p>
			{#if data.canEdit}
				<a class="edit-link mono" href={`/studio?tab=playlists&edit=${encodeURIComponent(playlist.id)}`}>
					Edit playlist
				</a>
			{/if}
		</div>
		{#if playlist.image}
			<button
				type="button"
				class="cover-btn"
				title="View full size"
				aria-label="View full cover image"
				onclick={() => coverDialog?.showModal()}
			>
				<img class="cover" src={playlist.image} alt="" />
			</button>
		{/if}
		<h1 class="h-lg">{playlist.title}</h1>
		{#if playlist.description}
			<p class="desc">{playlist.description}</p>
		{/if}
		<div class="meta">
			{#each playlist.tags as tag (tag)}
				<span class="tag-chip mono">{tagLabel(tag, data.tagLabels)}</span>
			{/each}
			<span class="count mono">{tracks.length} track{tracks.length === 1 ? '' : 's'}</span>
		</div>
	</header>

	{#if tracks.length === 0}
		<p class="empty mono">No playable tracks tagged yet.</p>
	{:else}
		<div class="actions">
			<button class="play-btn" onclick={() => playAll(false)}>
				{#if playingHere}
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0zM15 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0z" fill="currentColor" /></svg>
					Pause
				{:else}
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5.4v13.2a1 1 0 0 0 1.53.85l10.6-6.6a1 1 0 0 0 0-1.7L9.53 4.55A1 1 0 0 0 8 5.4z" fill="currentColor" /></svg>
					Play all
				{/if}
			</button>
			<button class="play-btn ghost" onclick={() => playAll(true)} disabled={tracks.length < 2}>
				Shuffle
			</button>
			<button
				class="play-btn ghost"
				class:active={reversed}
				aria-pressed={reversed}
				title={reversed ? 'Show the default order' : 'Show the list in reverse order'}
				onclick={toggleReverse}
				disabled={tracks.length < 2}
			>
				{reversed ? '↑ Default order' : '↓ Reverse order'}
			</button>
			{#if queuedHere}
				<span class="queue-note mono">Queue is this playlist</span>
			{/if}
		</div>

		{#if playError}
			<p class="play-error mono" role="alert">{playError}</p>
		{/if}

		<ol class="tracklist">
			{#each displayed as t, i (t.id)}
				{@const active = currentTrackId() === t.id}
				{@const playing = active && $streamPlaying}
				<li class:active>
					<span class="num mono">{i + 1}</span>
					<button
						class="row-play"
						onclick={() => playRow(i)}
						aria-label={`${playing ? 'Pause' : 'Play'} ${t.title || `track ${i + 1}`}`}
					>
						{#if playing}
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0zM15 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0z" fill="currentColor" /></svg>
						{:else}
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.4v13.2a1 1 0 0 0 1.53.85l10.6-6.6a1 1 0 0 0 0-1.7L9.53 4.55A1 1 0 0 0 8 5.4z" fill="currentColor" /></svg>
						{/if}
					</button>
					<a
						class="row-art-link"
						href={t.url}
						target="_blank"
						rel="noopener noreferrer"
						title={`${t.title || 'Track'} on Bandcamp`}
						aria-label={`${t.title || 'Track'} on Bandcamp`}
					>
						<img class="row-art" src={artFor(t)} alt="" loading="lazy" onerror={onArtError} />
					</a>
					<span class="row-main">
						<a
							class="row-title"
							href={t.url}
							target="_blank"
							rel="noopener noreferrer"
							title={`${t.title || 'Track'} on Bandcamp`}
						>
							{t.title || 'Untitled'}
						</a>
						{#if t.artist}<span class="row-artist">{t.artist}</span>{/if}
					</span>
					<button
						type="button"
						class="row-toggle"
						class:open={expandedRows[t.id]}
						aria-expanded={!!expandedRows[t.id]}
						aria-controls={`row-ep-${t.id}`}
						aria-label={`${expandedRows[t.id] ? 'Hide' : 'Show'} episode and date for ${t.title || 'Track'}`}
						title={expandedRows[t.id] ? 'Hide episode and date' : 'Show episode and date'}
						onclick={() => toggleRow(t.id)}
					>
						<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
							<path
								d="M6 9l6 6 6-6"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					</button>
					<div id={`row-ep-${t.id}`} class="row-sub" hidden={!expandedRows[t.id]}>
						<a
							class="row-episode mono"
							href={`/shows/${t.show_id}/${t.broadcast_id}${t.mark_seconds !== null ? `?t=${t.mark_seconds}` : ''}`}
						>
							{t.show_title} · {fmtDate(t.broadcast_date)}
						</a>
					</div>
				</li>
			{/each}
		</ol>
	{/if}

	{#if playlist.image}
		<dialog
			bind:this={coverDialog}
			class="cover-dialog"
			aria-label={`${playlist.title} cover`}
			onclick={(e) => {
				if (e.target === coverDialog) coverDialog?.close();
			}}
		>
			<img src={playlist.image} alt={playlist.title} />
			<button type="button" class="cover-close mono" onclick={() => coverDialog?.close()}>
				Close
			</button>
		</dialog>
	{/if}
</div>

<style>
	.page {
		padding: var(--vr-pad);
		max-width: 60rem;
	}

	.head {
		margin-bottom: 1.25rem;
	}

	.head-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin: 0 0 0.6rem;
	}

	.back {
		margin: 0;
		font-size: 0.72rem;
	}

	.edit-link {
		font-size: 0.68rem;
		color: var(--vr-muted);
		text-decoration: none;
		border: 1px solid var(--vr-line);
		padding: 0.18rem 0.5rem;
		white-space: nowrap;
	}

	.edit-link:hover {
		color: var(--vr-text);
		border-color: var(--vr-text);
	}

	.back a {
		color: var(--vr-muted);
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.back a:hover {
		color: var(--vr-text);
	}

	.cover-btn {
		display: block;
		width: fit-content;
		max-width: 22rem;
		padding: 0;
		margin: 0 0 1rem;
		border: 1px solid var(--vr-line);
		background: none;
		cursor: zoom-in;
		line-height: 0;
	}

	.cover-btn:hover {
		border-color: var(--vr-text);
	}

	.cover {
		display: block;
		width: auto;
		height: auto;
		max-width: 100%;
		max-height: 14rem;
	}

	.cover-dialog {
		position: fixed;
		inset: 0;
		margin: auto;
		width: fit-content;
		height: fit-content;
		max-width: none;
		max-height: none;
		padding: 0;
		border: 0;
		background: transparent;
		overflow: visible;
		color: var(--vr-text);
	}

	.cover-dialog img {
		display: block;
		width: auto;
		height: auto;
		max-width: min(92vw, 72rem);
		max-height: 86vh;
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
	}

	.cover-dialog::backdrop {
		background: rgb(0 0 0 / 0.82);
	}

	.cover-close {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		padding: 0.25rem 0.55rem;
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
		color: var(--vr-text);
		font-size: 0.68rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		cursor: pointer;
	}

	.cover-close:hover {
		border-color: var(--vr-text);
	}

	.desc {
		margin: 0.5rem 0 0;
		color: var(--vr-muted);
		line-height: 1.5;
		max-width: 60ch;
	}

	.meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.45rem;
		margin-top: 0.75rem;
	}

	.count {
		font-size: 0.68rem;
		color: var(--vr-faint);
	}

	.tag-chip {
		border: 1px solid var(--vr-green);
		color: var(--vr-green);
		padding: 0 0.35rem;
		font-size: 0.6rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		white-space: nowrap;
	}

	.empty {
		color: var(--vr-faint);
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin-bottom: 1rem;
		flex-wrap: wrap;
	}

	.play-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		border: 1px solid var(--vr-text);
		background: transparent;
		color: var(--vr-text);
		font-family: var(--vr-font-mono);
		font-size: 0.75rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		padding: 0.45rem 0.95rem;
		cursor: pointer;
	}

	.play-btn:hover:not(:disabled) {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.play-btn.ghost {
		border-color: var(--vr-line-muted);
		color: var(--vr-muted);
	}

	.play-btn.ghost.active {
		border-color: var(--vr-green);
		color: var(--vr-green);
	}

	.play-btn:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.play-error {
		margin: -0.25rem 0 1rem;
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--vr-red);
		color: var(--vr-red);
		font-size: 0.72rem;
		line-height: 1.4;
	}

	.queue-note {
		font-size: 0.62rem;
		color: var(--vr-faint);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}

	.tracklist {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.tracklist li {
		display: grid;
		grid-template-columns: auto auto auto minmax(0, 1fr) auto;
		align-items: center;
		column-gap: 0.6rem;
		padding: 0.45rem 0.3rem;
		border-bottom: 1px solid var(--vr-line-muted);
		font-size: 0.92rem;
	}

	.tracklist li.active {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.tracklist li.active .num,
	.tracklist li.active .row-artist,
	.tracklist li.active .row-episode {
		color: var(--vr-black);
		border-color: var(--vr-black);
	}

	.tracklist li.active .row-art {
		border-color: var(--vr-black);
	}

	.num {
		flex: 0 0 auto;
		width: 1.6rem;
		color: var(--vr-faint);
		font-size: 0.72rem;
		text-align: right;
	}

	.row-play {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.9rem;
		height: 1.9rem;
		border: 1px solid currentColor;
		border-radius: 50%;
		background: none;
		color: inherit;
		cursor: pointer;
	}

	.row-play svg {
		width: 12px;
		height: 12px;
	}

	.row-art-link {
		flex: 0 0 auto;
		display: block;
		line-height: 0;
	}

	.row-art {
		display: block;
		width: 36px;
		height: 36px;
		object-fit: cover;
		border: 1px solid var(--vr-line-muted);
		background: var(--vr-surface-high);
	}

	.row-art-link:hover .row-art {
		border-color: var(--vr-text);
	}

	.row-main {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-width: 0;
	}

	.row-title {
		min-width: 0;
		font-weight: 600;
		color: inherit;
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row-title:hover {
		text-decoration: underline;
	}

	.tracklist li.active .row-art-link .row-art {
		border-color: var(--vr-black);
	}

	.row-artist {
		min-width: 0;
		font-size: 0.76rem;
		color: var(--vr-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.row-toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.7rem;
		height: 1.7rem;
		padding: 0;
		border: 1px solid var(--vr-line-muted);
		background: none;
		color: var(--vr-muted);
		cursor: pointer;
		flex-shrink: 0;
	}

	.row-toggle svg {
		transition: transform 0.15s ease;
	}

	.row-toggle:hover,
	.row-toggle.open {
		color: var(--vr-text);
		border-color: var(--vr-text);
	}

	.row-toggle.open svg {
		transform: rotate(180deg);
	}

	.tracklist li.active .row-toggle {
		color: var(--vr-black);
		border-color: var(--vr-black);
	}

	.row-sub {
		grid-column: 4 / 6;
		min-width: 0;
		padding-top: 0.15rem;
	}

	.row-episode {
		display: inline-block;
		max-width: 100%;
		min-width: 0;
		font-size: 0.7rem;
		color: var(--vr-muted);
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		vertical-align: top;
	}

	.row-episode:hover {
		text-decoration: underline;
	}

	@media (max-width: 640px) {
		/* Single-row grid: number · play · art · title / secondary line · toggle. */
		.tracklist li {
			column-gap: 0.45rem;
		}

		.num {
			width: 1.15rem;
		}

		.row-art {
			width: 30px;
			height: 30px;
		}

		.row-toggle {
			width: 1.5rem;
			height: 1.5rem;
		}

		.cover-btn {
			max-width: 100%;
		}

		.cover {
			max-height: 11rem;
		}
	}
</style>
