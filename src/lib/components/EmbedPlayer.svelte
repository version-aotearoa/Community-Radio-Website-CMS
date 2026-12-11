<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import ArrowChip from '$lib/components/ArrowChip.svelte';
	import { formatTrackTime } from '$lib/trackTime';
	import {
		presenceCheckpoint,
		setPresencePositionSource,
		setPresenceTarget
	} from '$lib/listener-presence';

	interface Props {
		showId: string;
		showTitle: string;
		broadcastId: string;
		/** YYYY-MM-DD (station calendar date). */
		date: string;
		art: string;
		audio: string | null;
		playable: boolean;
	}

	let { showId, showTitle, broadcastId, date, art, audio, playable }: Props = $props();

	let el: HTMLAudioElement | undefined = $state();
	let playing = $state(false);
	let loading = $state(false);
	let current = $state(0);
	let duration = $state(0);
	let failed = $state(false);
	let artFailed = $state(false);

	const unavailable = $derived(!playable || failed);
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

	// Listening from an embed counts exactly like listening on the episode page.
	$effect(() => {
		if (playing && !unavailable) setPresenceTarget({ kind: 'on_demand', broadcastId });
		else setPresenceTarget(null);
	});

	onMount(() => {
		setPresencePositionSource(() => (el && Number.isFinite(el.duration) ? el.currentTime : null));
	});

	onDestroy(() => {
		setPresenceTarget(null);
		setPresencePositionSource(null);
	});

	async function toggle() {
		if (!el || unavailable) return;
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

	function seekTo(event: Event) {
		if (!el || !duration) return;
		const value = Number((event.target as HTMLInputElement).value);
		if (Number.isFinite(value)) el.currentTime = value;
		current = value;
		// Pin the new playhead so the stats server doesn't credit the jump.
		presenceCheckpoint();
	}
</script>

<div class="card" class:unavailable>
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
				disabled={unavailable}
				aria-label={playing ? 'Pause' : 'Play episode'}
				title={unavailable ? 'Recording unavailable' : playing ? 'Pause' : 'Play'}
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

			{#if unavailable}
				<span class="time mono">Recording unavailable</span>
			{:else}
				<input
					class="seek"
					type="range"
					min="0"
					max={duration || 0}
					step="1"
					value={current}
					oninput={seekTo}
					aria-label="Seek"
				/>
				<span class="time mono">
					{formatTrackTime(current)}{#if duration > 0} / {formatTrackTime(duration)}{/if}
				</span>
			{/if}
		</div>
	</div>

	<a class="open" href={episodeHref} target="_blank" rel="noopener" title="Open on Version Radio">
		<ArrowChip dir="up-right" />
	</a>

	{#if audio && !unavailable}
		<!-- Range-capable; same-origin so seeking works without CORS -->
		<audio
			bind:this={el}
			src={audio}
			preload="metadata"
			onplay={() => (playing = true)}
			onpause={() => (playing = false)}
			onended={() => (playing = false)}
			onwaiting={() => (loading = true)}
			onplaying={() => (loading = false)}
			onloadedmetadata={onLoaded}
			ontimeupdate={onTime}
			onerror={() => {
				failed = true;
				playing = false;
			}}
		></audio>
	{/if}
</div>

<style>
	.card {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 0.9rem;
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

	.art-wrap {
		flex: 0 0 auto;
		width: 92px;
		height: 92px;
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
		flex: 1;
		min-width: 0;
		accent-color: var(--vr-green);
		height: 4px;
		cursor: pointer;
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

	@media (max-width: 430px) {
		.art-wrap {
			width: 68px;
			height: 68px;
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
