<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import ArrowChip from '$lib/components/ArrowChip.svelte';
	import { formatTrackTime } from '$lib/trackTime';
	import { tagLabel } from '$lib/trackTags';
	import {
		presenceCheckpoint,
		setPresencePositionSource,
		setPresenceTarget
	} from '$lib/listener-presence';

	interface Mark {
		id: string;
		title: string;
		artist: string;
		markSeconds: number;
		/** Bandcamp page for this track, when it has one. */
		bandcampUrl: string | null;
		/** Tag ids (e.g. ['local']) — rendered as chips. */
		tags: string[];
	}

	interface Props {
		showId: string;
		showTitle: string;
		broadcastId: string;
		/** YYYY-MM-DD (station calendar date). */
		date: string;
		art: string;
		audio: string | null;
		playable: boolean;
		/** Tracklist rows that carry a timestamp (seek targets). */
		tracks: Mark[];
	}

	let { showId, showTitle, broadcastId, date, art, audio, playable, tracks }: Props = $props();

	let el: HTMLAudioElement | undefined = $state();
	let root: HTMLDivElement | undefined = $state();
	let playing = $state(false);
	let loading = $state(false);
	let current = $state(0);
	let duration = $state(0);
	let failed = $state(false);
	let artFailed = $state(false);
	let tracksOpen = $state(false);
	/** Local preview while dragging; seeking commits on release (Chrome's thumb
	 *  otherwise fights `timeupdate` and fires a range-request storm). */
	let scrub = $state<number | null>(null);
	/** Automatic error recovery attempts (one per successful start). */
	let errorRetries = 0;

	const noRecording = $derived(!playable);
	const playbackFailed = $derived(failed);
	const shown = $derived(scrub ?? current);
	const pct = $derived(duration > 0 ? Math.min(100, Math.max(0, (shown / duration) * 100)) : 0);
	const episodeHref = $derived(`/shows/${showId}/${broadcastId}`);

	const dateLabel = $derived(
		new Intl.DateTimeFormat('en-NZ', {
			day: '2-digit',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		})
			.format(new Date(`${date}T00:00:00Z`))
			.replace(/\s/g, ' ')
	);

	/** Last mark at or before the playhead — highlights the current track. */
	const activeIndex = $derived.by(() => {
		let index = -1;
		for (let i = 0; i < tracks.length; i++) {
			if (tracks[i].markSeconds <= current + 1) index = i;
		}
		return index;
	});

	// Listening from an embed counts exactly like listening on the episode page.
	$effect(() => {
		if (playing && playable) setPresenceTarget({ kind: 'on_demand', broadcastId });
		else setPresenceTarget(null);
	});

	onMount(() => {
		setPresencePositionSource(() => (el && Number.isFinite(el.duration) ? el.currentTime : null));
	});

	onDestroy(() => {
		setPresenceTarget(null);
		setPresencePositionSource(null);
	});

	/**
	 * The hosting page gives the iframe a fixed height. Report the card's real
	 * height so the snippet's listener can resize it when the tracklist opens.
	 */
	$effect(() => {
		if (!root) return;
		const report = () => {
			if (typeof window === 'undefined' || window.parent === window) return;
			window.parent.postMessage(
				{ vrHeight: Math.ceil(root!.getBoundingClientRect().height) },
				'*'
			);
		};
		const observer = new ResizeObserver(report);
		observer.observe(root);
		report();
		return () => observer.disconnect();
	});

	async function toggle() {
		if (!el || noRecording) return;
		if (el.paused) {
			loading = true;
			try {
				await el.play();
			} catch {
				loading = false;
			}
		} else {
			el.pause();
		}
	}

	function onLoaded() {
		if (!el) return;
		duration = Number.isFinite(el.duration) ? el.duration : 0;
		loading = false;
	}

	function onTime() {
		if (el) current = el.currentTime;
	}

	/** Drag preview only — touching currentTime here caused the Chrome bug. */
	function onScrub(event: Event) {
		scrub = (event.target as HTMLInputElement).valueAsNumber;
	}

	/** Seek once, on release/click/keyboard commit. */
	function commitSeek(event: Event) {
		const value = (event.target as HTMLInputElement).valueAsNumber;
		scrub = null;
		if (!el || !Number.isFinite(value)) return;
		el.currentTime = value;
		current = value;
		// Pin the new playhead so the stats server doesn't credit the jump.
		presenceCheckpoint();
	}

	/**
	 * A media error is not "no recording". Clear the spinner, retry once
	 * automatically at the same playhead, and only then surface a retry state.
	 */
	function onError() {
		loading = false;
		playing = false;
		if (!el) {
			failed = true;
			return;
		}
		if (errorRetries < 1) {
			errorRetries += 1;
			const resumeAt = current;
			el.load();
			if (resumeAt > 0) el.currentTime = resumeAt;
			el.play().catch(() => {
				loading = false;
			});
			return;
		}
		failed = true;
	}

	async function retry() {
		if (!el) return;
		failed = false;
		errorRetries = 0;
		loading = true;
		const resumeAt = current;
		el.load();
		if (resumeAt > 0) el.currentTime = resumeAt;
		try {
			await el.play();
		} catch {
			loading = false;
		}
	}

	/** Jump to a tracklist timestamp and keep playing. */
	async function seekToMark(seconds: number) {
		if (!el || noRecording) return;
		if (failed) {
			failed = false;
			errorRetries = 0;
		}
		el.currentTime = seconds;
		current = seconds;
		presenceCheckpoint();
		if (el.paused) {
			try {
				await el.play();
			} catch {
				/* autoplay refusal: the play button is still there */
			}
		}
	}
</script>

<div class="card" class:unavailable={noRecording} bind:this={root}>
	<div class="top">
		<div class="art-wrap">
			{#if art && !artFailed}
				<img class="art" src={art} alt="" loading="lazy" onerror={() => (artFailed = true)} />
			{:else}
				<span class="art-fallback" aria-hidden="true">
					<svg viewBox="0 0 80 70" fill="currentColor" width="32" height="28">
						<path
							fill-rule="evenodd"
							d="M0 0H40V40H50V0H80V45H70V60H55V70H25V60H10V45H0V5ZM10 5H5V40H15V55H30V65H50V55H65V40H75V5H55V45H35V5H15Z"
						/>
					</svg>
				</span>
			{/if}
		</div>

		<div class="body">
			<a class="station mono" href="https://versionradio.live" target="_blank" rel="noopener">
				Version Radio
			</a>
			<a class="title" href={episodeHref} target="_blank" rel="noopener">{showTitle}</a>
			<span class="date mono">{dateLabel}</span>

			<div class="player">
				<button
					class="play"
					onclick={toggle}
					disabled={noRecording}
					aria-label={playing ? 'Pause' : 'Play episode'}
					title={noRecording ? 'Recording unavailable' : playing ? 'Pause' : 'Play'}
				>
					{#if loading}
						<svg class="spinner" viewBox="0 0 24 24" aria-hidden="true">
							<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="40 16" />
						</svg>
					{:else if playing}
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d="M7 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0zM15 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0z" fill="currentColor" />
						</svg>
					{:else}
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d="M8 5.4v13.2a1 1 0 0 0 1.53.85l10.6-6.6a1 1 0 0 0 0-1.7L9.53 4.55A1 1 0 0 0 8 5.4z" fill="currentColor" />
						</svg>
					{/if}
				</button>

				{#if noRecording}
					<span class="time mono">Recording unavailable</span>
				{:else if playbackFailed}
					<button class="retry mono" onclick={retry}>Retry</button>
					<span class="time mono">Playback failed</span>
				{:else}
					<input
						class="seek"
						type="range"
						min="0"
						max={duration || 0}
						step="1"
						value={shown}
						style:--p={`${pct}%`}
						oninput={onScrub}
						onchange={commitSeek}
						aria-label="Seek"
					/>
					<span class="time mono">
						{formatTrackTime(shown)}{#if duration > 0} / {formatTrackTime(duration)}{/if}
					</span>
				{/if}
			</div>
		</div>

		<a class="open" href={episodeHref} target="_blank" rel="noopener" title="Open on Version Radio">
			<ArrowChip dir="up-right" />
		</a>
	</div>

	{#if tracks.length > 0 && playable}
		<button
			class="toggle mono"
			aria-expanded={tracksOpen}
			aria-controls="embed-tracklist"
			onclick={() => (tracksOpen = !tracksOpen)}
		>
			{tracksOpen ? 'Hide tracklist' : `Tracklist (${tracks.length})`}
			<span class="chev" class:open={tracksOpen} aria-hidden="true">▾</span>
		</button>

		{#if tracksOpen}
			<ul id="embed-tracklist" class="tracks">
				{#each tracks as track, i (track.id)}
					<li class="track-row" class:active={i === activeIndex}>
						<button
							class="track-main"
							onclick={() => seekToMark(track.markSeconds)}
							aria-label={`Play from ${formatTrackTime(track.markSeconds)}`}
						>
							<span class="mark mono">{formatTrackTime(track.markSeconds)}</span>
							<span class="label">
								{#if track.artist}<span class="artist">{track.artist} — </span>{/if}{track.title}
							</span>
							{#each track.tags as tag (tag)}
								<span class="tag-chip mono">{tagLabel(tag)}</span>
							{/each}
						</button>
						{#if track.bandcampUrl}
							<a
								class="bc-link"
								href={track.bandcampUrl}
								target="_blank"
								rel="noopener noreferrer"
								title="Listen on Bandcamp"
								aria-label={`${track.title || 'Track'} on Bandcamp`}
							>
								<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
									<path fill="currentColor" d="M0 18.75l7.437-13.5H24l-7.438 13.5H0z" />
								</svg>
							</a>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{/if}

	{#if audio && playable}
		<!-- Range-capable; same-origin so seeking works without CORS -->
		<audio
			bind:this={el}
			src={audio}
			preload="metadata"
			onplay={() => (playing = true)}
			onpause={() => (playing = false)}
			onended={() => (playing = false)}
			onwaiting={() => (loading = true)}
			onplaying={() => {
				loading = false;
				errorRetries = 0;
			}}
			onloadedmetadata={onLoaded}
			ontimeupdate={onTime}
			onerror={onError}
		></audio>
	{/if}
</div>

<style>
	.card {
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		min-width: 0;
		padding: 0.75rem;
		background: var(--vr-surface);
		color: var(--vr-text);
		border: 1px solid var(--vr-line-muted);
		box-sizing: border-box;
		font-family: var(--vr-font-body);
	}

	.card.unavailable {
		opacity: 0.7;
	}

	.top {
		display: flex;
		align-items: stretch;
		gap: 0.9rem;
		min-width: 0;
	}

	.art-wrap {
		align-self: stretch;
		flex: 0 0 auto;
		/* Square, sized from the row height so it fills the column without
		   cropping the artwork. min-width is the old fixed size (fallback). */
		width: auto;
		aspect-ratio: 1;
		min-width: 92px;
		max-width: 132px;
		background: var(--vr-surface-high);
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
	}

	.art {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.art-fallback {
		color: var(--vr-faint);
	}

	.body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.station {
		font-size: 0.6rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--vr-faint);
		text-decoration: none;
	}

	.station:hover {
		color: var(--vr-muted);
	}

	.title {
		font-weight: 600;
		font-size: 0.95rem;
		line-height: 1.2;
		color: var(--vr-text);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.title:hover {
		text-decoration: underline;
	}

	.date {
		font-size: 0.68rem;
		color: var(--vr-muted);
	}

	.player {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin-top: 0.35rem;
		min-width: 0;
	}

	.retry {
		flex: 0 0 auto;
		border: 1px solid var(--vr-text);
		background: transparent;
		color: var(--vr-text);
		font-size: 0.65rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		padding: 0.25rem 0.6rem;
		cursor: pointer;
	}

	.retry:hover {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.play {
		flex: 0 0 auto;
		width: 34px;
		height: 34px;
		border-radius: 50%;
		border: 1px solid var(--vr-text);
		background: transparent;
		color: var(--vr-text);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.play svg {
		width: 16px;
		height: 16px;
	}

	.play:disabled {
		cursor: default;
		border-color: var(--vr-line-muted);
		color: var(--vr-faint);
	}

	.spinner {
		animation: spin 0.9s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.seek {
		-webkit-appearance: none;
		appearance: none;
		flex: 1;
		min-width: 0;
		height: 16px;
		margin: 0;
		background: transparent;
		cursor: pointer;
	}

	/* Track + progress fill (WebKit — Chrome/Safari) */
	.seek::-webkit-slider-runnable-track {
		height: 4px;
		border: 1px solid var(--vr-line-muted);
		background: linear-gradient(
			to right,
			var(--vr-text) 0,
			var(--vr-text) var(--p),
			transparent var(--p),
			transparent 100%
		);
	}

	.seek::-webkit-slider-thumb {
		-webkit-appearance: none;
		appearance: none;
		width: 10px;
		height: 10px;
		margin-top: -4px;
		background: var(--vr-text);
		border: 1px solid var(--vr-text);
	}

	/* Track + progress fill (Firefox) */
	.seek::-moz-range-track {
		height: 4px;
		border: 1px solid var(--vr-line-muted);
		background: transparent;
	}

	.seek::-moz-range-progress {
		height: 4px;
		background: var(--vr-text);
	}

	.seek::-moz-range-thumb {
		width: 10px;
		height: 10px;
		background: var(--vr-text);
		border: 1px solid var(--vr-text);
		border-radius: 0;
	}

	.seek:focus-visible {
		outline: 1px solid var(--vr-text);
		outline-offset: 2px;
	}

	.time {
		flex: 0 0 auto;
		font-size: 0.65rem;
		color: var(--vr-muted);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.open {
		flex: 0 0 auto;
		color: var(--vr-faint);
		text-decoration: none;
		align-self: flex-start;
		padding: 0.1rem;
	}

	.open:hover {
		color: var(--vr-text);
	}

	.toggle {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		width: 100%;
		margin-top: 0.15rem;
		padding: 0.35rem 0.1rem 0;
		border: 0;
		border-top: 1px solid var(--vr-line-muted);
		background: none;
		color: var(--vr-muted);
		font-size: 0.65rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		cursor: pointer;
		text-align: left;
	}

	.toggle:hover {
		color: var(--vr-text);
	}

	.chev {
		display: inline-block;
		transition: transform 0.15s ease;
	}

	.chev.open {
		transform: rotate(180deg);
	}

	.tracks {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 240px;
		overflow: auto;
		border-top: 1px solid var(--vr-surface-high);
	}

	.tracks li {
		margin: 0;
	}

	.track-row {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 0.4rem;
		padding: 0 0.1rem;
	}

	.track-row:hover {
		background: var(--vr-surface-high);
	}

	.track-main {
		display: grid;
		grid-template-columns: 3.4rem 1fr auto;
		gap: 0.6rem;
		width: 100%;
		padding: 0.3rem 0;
		border: 0;
		background: none;
		color: var(--vr-muted);
		font: inherit;
		font-size: 0.74rem;
		text-align: left;
		cursor: pointer;
		align-items: baseline;
	}

	.track-row.active .track-main {
		color: var(--vr-text);
	}

	.bc-link {
		justify-self: end;
		display: inline-flex;
		align-items: center;
		color: var(--vr-faint);
		padding: 0 0.2rem;
	}

	.bc-link:hover {
		color: var(--vr-text);
	}

	.track-row.active .bc-link {
		color: var(--vr-text);
	}

	.tag-chip {
		flex-shrink: 0;
		padding: 0 0.3rem;
		border: 1px solid var(--vr-green);
		color: var(--vr-green);
		font-size: 0.55rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		white-space: nowrap;
	}

	.mark {
		color: var(--vr-faint);
		font-size: 0.66rem;
		font-variant-numeric: tabular-nums;
	}

	.track-row.active .mark {
		color: var(--vr-green);
	}

	.label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.artist {
		color: var(--vr-faint);
	}

	@media (max-width: 430px) {
		.art-wrap {
			min-width: 68px;
			max-width: 88px;
		}

		.time {
			display: none;
		}
	}

	@media (hover: none) {
		.open {
			display: none;
		}
	}
</style>
