<script lang="ts">
	import { page } from '$app/state';
	import { onMount, onDestroy } from 'svelte';
	import { invalidateAll, replaceState, goto } from '$app/navigation';
	import ShowActions from '$lib/components/ShowActions.svelte';
	import ArrowChip from '$lib/components/ArrowChip.svelte';
	import {
		clearPlayQueue,
		playback,
		playbackBlocked,
		playMedia,
		playerPosition,
		requestSeek,
		requestSetPlaying,
		startPlayQueue,
		streamPlaying
	} from '$lib/stores/player';
	import { formatTrackTime } from '$lib/trackTime';
	import { parseTags, tagLabel } from '$lib/trackTags';
	import PlayFromHere from '$lib/components/PlayFromHere.svelte';
	import ChatPanel from '$lib/components/ChatPanel.svelte';
	import EpisodeWaveform from '$lib/components/EpisodeWaveform.svelte';
	import CopyLinkIcon from '$lib/components/CopyLinkIcon.svelte';
	import type { ChatMessage } from '$lib/chat';
	import { bandcampArtUrl, isBandcampPageUrl } from '$lib/bandcamp';
	import { episodeArtOrDefault } from '$lib/azuracast';
	import { probeReplayAvailability, unavailableReplays } from '$lib/replayAvailability';
	import { artOnError } from '$lib/art';
	import Seo from '$lib/components/Seo.svelte';
	import type { TrackRow } from '$lib/server/shows';

	let { data } = $props();

	const show = $derived(data.show);
	const broadcast = $derived(data.broadcast);
	const tracks = $derived(data.tracks);
	/**
	 * Document/share title. The custom episode title is a fragment ("ft. local →
	 * Faulsk"), so the show always leads; the byline follows when there is one.
	 */
	const pageTitle = $derived(
		broadcast.title ? `${show.title} — ${broadcast.title}` : show.title
	);

	/* ---- Embed code (host this episode on another site) ---- */
	let embedOpen = $state(false);
	let embedCopied = $state(false);
	const embedSrc = $derived(`${page.url.origin}/embed/episode/${show.id}/${broadcast.id}`);
	const embedId = $derived(`vr-embed-${broadcast.id}`);
	const embedSnippet = $derived(
		`<iframe id="${embedId}" src="${embedSrc}" width="100%" height="170" style="border:0;width:100%;display:block" title="${`${show.title} — ${fmtDate(broadcast.date)}`.replace(/"/g, '&quot;')}" loading="lazy"><\/iframe>
<script>
(() => {
  const f = document.getElementById('${embedId}');
  if (!f) return;
  addEventListener('message', (e) => {
    if (e.source === f.contentWindow && e.data && e.data.vrHeight) {
      f.style.height = Math.min(e.data.vrHeight, 620) + 'px';
    }
  });
})();
<\/script>`
	);

	async function copyEmbed() {
		try {
			await navigator.clipboard.writeText(embedSnippet);
			embedCopied = true;
			setTimeout(() => (embedCopied = false), 1600);
		} catch {
			/* clipboard blocked — the code stays selectable in the textarea */
		}
	}
	// Episode art, defaulting to the show's (DJ) image when the episode has none.
	// Fallback chain for a failed artwork load: our show image, then the DJ
	// avatar. `artOnError` appends the general show image as the last resort.
	const artFallback = $derived([show.image, show.dj_image]);

	const artUrl = $derived(episodeArtOrDefault(broadcast.id, broadcast, show));

	/* ---- Episode admin actions: cancel/restore, delete (editors only) ---- */

	let episodeBusy = $state(false);
	let episodeError = $state('');

	async function toggleEpisodeCancelled() {
		episodeBusy = true;
		episodeError = '';
		const res = await fetch(`/api/admin/broadcasts/${broadcast.id}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ action: broadcast.cancelled ? 'restore' : 'cancel' })
		}).catch(() => null);
		episodeBusy = false;
		if (!res?.ok) {
			episodeError =
				res?.status === 403
					? "You don't have permission to change this episode."
					: "Couldn't update this episode.";
			return;
		}
		await invalidateAll();
	}

	async function deleteEpisode() {
		const ok = confirm(
			`Delete the ${fmtDate(broadcast.date)} episode for good?\n\nIts tracklist, bookmarks, favourites and saved cues are removed. This cannot be undone.`
		);
		if (!ok) return;
		episodeBusy = true;
		episodeError = '';
		const res = await fetch(`/api/admin/broadcasts/${broadcast.id}`, {
			method: 'DELETE'
		}).catch(() => null);
		episodeBusy = false;
		if (!res?.ok) {
			episodeError =
				res?.status === 403
					? "You don't have permission to delete this episode."
					: "Couldn't delete this episode.";
			return;
		}
		await goto(`/shows/${show.id}`);
	}

	/** Cue markers only do something when there's a recording to jump into. */
	const replayPlayable = $derived(
		!!broadcast.replay_url && !$unavailableReplays.has(broadcast.replay_url)
	);
	const hasMarks = $derived(tracks.some((t) => t.mark_seconds !== null));

	/**
	 * Position for a new episode comment: the live replay position when this
	 * episode is loaded, otherwise the start. Null when there is no replay.
	 */
	const chatPosition = $derived.by(() => {
		const url = broadcast.replay_url;
		if (!url) return null;
		const pos = $playerPosition;
		return pos.url === url ? Math.max(0, Math.floor(pos.seconds)) : 0;
	});

	const waveformDuration = $derived.by(() => {
		const url = broadcast.replay_url;
		if (!url) return null;
		const pos = $playerPosition;
		return pos.url === url && pos.duration > 0 ? pos.duration : null;
	});

	let commentMessages = $state<ChatMessage[]>([]);
	/** Set when the listener asked to comment at a specific waveform moment. */
	let pinnedCommentAt = $state<number | null>(null);
	let focusCommentsNonce = $state(0);
	let lastCommentRoom = '';

	/**
	 * Tracklist / comments tabs. Comments are mounted lazily: the Turnstile widget
	 * does not reliably solve inside a hidden panel, and most visits never open it.
	 */
	const initialTab =
		page.url.searchParams.get('tab') === 'comments' && !page.url.searchParams.get('t')
			? 'comments'
			: 'tracklist';
	let activeTab = $state<'tracklist' | 'comments'>(initialTab);
	let chatPanelMounted = $state(initialTab === 'comments');
	let commentsPanelEl: HTMLDivElement | undefined = $state();
	let replyRequest = $state<{ comment: { id: string; name: string }; nonce: number } | null>(null);
	let replyNonce = 0;

	const rootCommentCount = $derived(commentMessages.filter((m) => !m.parentId).length);

	function selectTab(tab: 'tracklist' | 'comments', syncUrl = true) {
		activeTab = tab;
		if (tab === 'comments') chatPanelMounted = true;
		// `replaceState` talks to the router root, which does not exist yet during
		// onMount — calling it there throws and aborts the rest of hydration. The
		// initial tab is therefore applied with plain state (see onMount).
		if (!syncUrl) return;
		const url = new URL(page.url);
		if (tab === 'comments') url.searchParams.set('tab', 'comments');
		else url.searchParams.delete('tab');
		replaceState(url, {});
	}

	function onTabKeydown(e: KeyboardEvent) {
		if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
		e.preventDefault();
		const next: 'tracklist' | 'comments' =
			e.key === 'Home' ? 'tracklist' : e.key === 'End' ? 'comments' : activeTab === 'tracklist' ? 'comments' : 'tracklist';
		selectTab(next);
		setTimeout(() => document.getElementById(`ep-tab-${next}`)?.focus(), 0);
	}

	/** Reply to a comment tapped on the waveform. */
	function replyToComment(comment: { id: string; name: string }) {
		selectTab('comments');
		replyNonce += 1;
		replyRequest = { comment, nonce: replyNonce };
		// The panel may have just mounted; scroll once it is in the DOM.
		setTimeout(() => {
			if (!commentsPanelEl) return;
			const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			commentsPanelEl.scrollIntoView({
				block: 'center',
				behavior: reduceMotion ? 'auto' : 'smooth'
			});
		}, 0);
	}
	$effect(() => {
		if (lastCommentRoom !== data.chatRoom) {
			lastCommentRoom = data.chatRoom;
			commentMessages = data.initialMessages ?? [];
			pinnedCommentAt = null;
		}
	});
	const commentPosition = $derived(pinnedCommentAt ?? chatPosition);

	function focusCommentComposer(seconds: number) {
		pinnedCommentAt = Math.max(0, Math.floor(seconds));
		selectTab('comments');
		focusCommentsNonce += 1;
	}

	function onCommentPosted() {
		pinnedCommentAt = null;
	}

	/**
	 * Row under the playback head: the last marked row at or before the current
	 * position. Active only while this episode's replay is loaded; pausing keeps
	 * the current row lit. Rows without marks stay inactive.
	 */
	const activeTrackId = $derived.by(() => {
		const url = broadcast.replay_url;
		if (!url) return null;
		const current = $playback;
		if (current.kind !== 'media' || current.url !== url) return null;
		const pos = $playerPosition;
		if (pos.url !== url) return null;

		let active: string | null = null;
		for (const t of tracks) {
			if (t.mark_seconds !== null && t.mark_seconds <= pos.seconds) active = t.id;
		}
		return active;
	});

	// Replay availability is probed after paint (never during render).
	onMount(() => {
		probeReplayAvailability([data.broadcast.replay_url]);
		// Deferred past the navigation's microtasks: an immediate invalidateAll
		// aborts the in-flight navigation before SvelteKit resets scroll to top.
		setTimeout(() => void invalidateAll(), 0);
		// Fill in name/artist/art for any not-yet-resolved Bandcamp rows.
		void prefetchMissing();

		// Deep link from a copied/saved cue: start the recording at that point
		// and bring its tracklist row into view.
		const t = Number(page.url.searchParams.get('t'));
		if (Number.isFinite(t) && t > 0) {
			const seconds = Math.floor(t);
			selectTab('tracklist', false);
			startDeepLink(seconds);
			scrollToDeepLinkRow(seconds);
		}

		// Comment permalink: same time, but open the comments tab and flash it.
		const commentParam = page.url.searchParams.get('comment');
		if (commentParam) {
			selectTab('comments', false);
			focusedCommentId = commentParam;
		}
	});

	/**
	 * Bring the shared cue's row into view. Deferred so SvelteKit's own
	 * navigation scroll reset has run and the tracklist is in the DOM; a link
	 * whose timestamp matches no row still starts playback, it just doesn't scroll.
	 */
	function scrollToDeepLinkRow(seconds: number) {
		setTimeout(() => {
			const row = document.querySelector<HTMLElement>(`[data-track-mark="${seconds}"]`);
			if (!row) return;
			const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			row.scrollIntoView({
				block: 'center',
				inline: 'nearest',
				behavior: reduceMotion ? 'auto' : 'smooth'
			});
		}, 0);
	}

	function fmtDate(dateStr: string) {
		return new Intl.DateTimeFormat('en-NZ', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(`${dateStr}T00:00:00Z`));
	}

	function fmtTime(mins: number) {
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
	}

	/** Compact archive date for the "More episodes" rows. */
	function fmtShortDate(dateStr: string) {
		return new Intl.DateTimeFormat('en-NZ', {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		})
			.format(new Date(`${dateStr}T00:00:00Z`))
			.replace(/\s/g, ' ');
	}

	function hostOf(url: string) {
		try {
			return new URL(url).hostname;
		} catch {
			return url;
		}
	}

	// Bandcamp rows play through the global player: clicking resolves the
	// signed stream URL (via /api/tracks/:id/stream) then hands off to
	// playMedia(), which is a single shared <audio> element — so only one
	// track ever plays, on every browser.
	let resolving = $state<Record<string, boolean>>({});
	let trackMeta = $state<
		Record<string, { title: string | null; artist: string | null; art: string | null }>
	>({});
	let trackError = $state<Record<string, string>>({});

	function trackCurrent(trackId: string): boolean {
		const current = $playback;
		return current.kind === 'media' && current.trackId === trackId;
	}

	function trackPlaying(trackId: string): boolean {
		return trackCurrent(trackId) && $streamPlaying;
	}

	interface ResolvedStream {
		streamUrl?: string;
		title?: string | null;
		artist?: string | null;
		art?: string | null;
		error?: string;
	}

	async function fetchStream(trackId: string): Promise<ResolvedStream | null> {
		const res = await fetch(`/api/tracks/${trackId}/stream`);
		return (await res.json().catch(() => null)) as ResolvedStream | null;
	}

	/** Hand a resolved stream to the global player (single shared <audio>). */
	function startTrack(
		t: { id: string; title: string; artist: string; url?: string | null },
		body: ResolvedStream
	) {
		if (!body.streamUrl) return;
		trackMeta[t.id] = {
			title: body.title ?? null,
			artist: body.artist ?? null,
			art: body.art ?? null
		};
		playMedia({
			url: body.streamUrl,
			title: body.title || t.title || 'Bandcamp',
			artist: body.artist || t.artist || null,
			// A Bandcamp track with no cover shows the Bandcamp mark rather than
			// borrowing the episode art, which read as "wrong artwork".
			art: body.art ?? trackArt(t) ?? artUrl ?? artFallback,
			show: { id: show.id, title: show.title },
			href: `/shows/${show.id}/${broadcast.id}`,
			broadcastId: broadcast.id,
			date: broadcast.date,
			trackId: t.id
		});
	}

	/** The ordered, playable Bandcamp rows — the player's auto-advance queue. */
	function buildQueue() {
		return tracks
			.filter((t) => t.url && isBandcampPageUrl(t.url))
			.map((t) => ({
				trackId: t.id,
				title: t.title,
				artist: t.artist || null,
				art: trackArt(t)
			}));
	}

	async function playTrack(t: { id: string; title: string; artist: string; url: string | null }) {
		if (!t.url) return;
		trackError[t.id] = '';

		if (trackCurrent(t.id)) {
			// Already the current track: pause explicitly, or resume/restart.
			if (trackPlaying(t.id)) {
				requestSetPlaying(false);
				return;
			}
			resolving[t.id] = true;
			try {
				// Re-resolve so a stream URL that expired mid-session is replaced;
				// otherwise resume in place.
				const body = await fetchStream(t.id);
				const currentUrl = $playback.kind === 'media' ? $playback.url : null;
				if (body?.streamUrl && body.streamUrl !== currentUrl) startTrack(t, body);
				else requestSetPlaying(true);
			} catch {
				requestSetPlaying(true);
			} finally {
				resolving[t.id] = false;
			}
			return;
		}

		resolving[t.id] = true;
		try {
			const body = await fetchStream(t.id);
			if (!body?.streamUrl) {
				trackError[t.id] = body?.error ?? "Couldn't start playback.";
				return;
			}
			// Set this tracklist as the player's queue so it auto-advances.
			startPlayQueue(buildQueue(), t.id);
			startTrack(t, body);
		} catch {
			trackError[t.id] = "Couldn't start playback.";
		} finally {
			resolving[t.id] = false;
		}
	}

	/**
	 * Artwork for a Bandcamp row: freshly-resolved meta → cached art id → the
	 * Bandcamp placeholder when the row is a Bandcamp track with no cover.
	 * Rows without a Bandcamp link get nothing (they aren't ours to badge).
	 */
	const BANDCAMP_PLACEHOLDER = '/bandcamp-placeholder.svg';

	function trackArt(t: { id: string; url?: string | null; stream_art_id?: string | null }): string | null {
		const art = trackMeta[t.id]?.art ?? bandcampArtUrl(t.stream_art_id ?? null);
		if (art) return art;
		return t.url && isBandcampPageUrl(t.url) ? BANDCAMP_PLACEHOLDER : null;
	}

	/** Artwork for a row: freshly-resolved meta, else the cached Bandcamp art id. */
	function rowArt(t: TrackRow): string | null {
		return trackArt(t);
	}

	/**
	 * Prefetch name/artist/art for Bandcamp rows that haven't been resolved yet
	 * (no persisted metadata). Runs once per page load, 2 at a time, and updates
	 * each row as results arrive. Resolved rows are cached in D1, so only the
	 * first visitor to a tracklist pays the fetch cost.
	 */
	async function prefetchMissing() {
		const pending = tracks.filter(
			(t) => t.url && isBandcampPageUrl(t.url) && (!t.title || !t.stream_art_id)
		);
		let cursor = 0;
		async function worker() {
			while (cursor < pending.length) {
				const t = pending[cursor++];
				if (trackMeta[t.id]?.title) continue;
				try {
					const res = await fetch(`/api/tracks/${t.id}/stream`);
					if (res.ok) {
						const body = (await res.json()) as {
							title?: string | null;
							artist?: string | null;
							art?: string | null;
						};
						trackMeta[t.id] = {
							title: body.title ?? null,
							artist: body.artist ?? null,
							art: body.art ?? null
						};
					}
				} catch {
					// best-effort prefetch
				}
				if (cursor < pending.length) await new Promise((r) => setTimeout(r, 200));
			}
		}
		await Promise.all([worker(), worker()]);
	}

	/** The replay as a player source, optionally starting at a cue marker. */
	function replaySource(startAt: number | null = null) {
		return {
			url: broadcast.replay_url!,
			title: show.title,
			subtitle: broadcast.title ?? null,
			artist: show.kind === 'event' ? null : (show.dj_name ?? null),
			art: artUrl,
			show: { id: show.id, title: show.title },
			href: `/shows/${show.id}/${broadcast.id}`,
			broadcastId: broadcast.id,
			date: broadcast.date,
			startAt
		};
	}

	function toggleReplay() {
		if (!broadcast.replay_url || $unavailableReplays.has(broadcast.replay_url)) return;
		if (replayActive()) {
			requestSetPlaying(false);
			return;
		}
		// Replay isn't the Bandcamp tracklist — stop auto-advancing that queue.
		clearPlayQueue();
		playMedia(replaySource());
	}

	/**
	 * Jump into the recording from a tracklist cue marker. If this replay is
	 * already loaded, seek in place (no reload); otherwise start it at the mark.
	 * `trackId` is null for deep links, where the row is found by its mark.
	 */
	function seekReplay(seconds: number) {
		const url = broadcast.replay_url;
		if (!url || $unavailableReplays.has(url)) return;
		const current = $playback;
		if (current.kind === 'media' && current.url === url) {
			requestSetPlaying(true);
			requestSeek(seconds);
			return;
		}
		clearPlayQueue();
		playMedia(replaySource(seconds));
	}

	/* ---- Saved cues ("Tracks" in My Version) + copy link ---- */

	let savedCues = $state<number[]>([]);
	$effect(() => {
		savedCues = data.savedCues ?? [];
	});

	let copiedCue = $state<number | null>(null);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	/** Absolute link that opens this episode at a cue position. */
	function cueHref(seconds: number): string {
		const origin = typeof location === 'undefined' ? '' : location.origin;
		return `${origin}/shows/${show.id}/${broadcast.id}?t=${seconds}`;
	}

	async function toggleCue(t: TrackRow) {
		const seconds = t.mark_seconds;
		if (seconds === null) return;
		if (!data.user) {
			loginHint = { show: true, kind: 'track' };
			return;
		}
		loginHint = null;
		const prev = savedCues;
		savedCues = prev.includes(seconds)
			? prev.filter((s) => s !== seconds)
			: [...prev, seconds];
		const res = await fetch(
			`/api/shows/${show.id}/broadcasts/${broadcast.id}/saved-track`,
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					markSeconds: seconds,
					title: t.title,
					artist: t.artist,
					album: t.album
				})
			}
		).catch(() => null);
		if (!res || !res.ok) {
			savedCues = prev;
			if (res?.status === 401) loginHint = { show: true, kind: 'track' };
			return;
		}
		const body = (await res.json().catch(() => null)) as { saved?: boolean } | null;
		const nowSaved = body?.saved ?? !prev.includes(seconds);
		savedCues = nowSaved
			? Array.from(new Set([...savedCues, seconds]))
			: savedCues.filter((s) => s !== seconds);
	}

	async function copyCue(seconds: number) {
		try {
			await navigator.clipboard.writeText(cueHref(seconds));
		} catch {
			return;
		}
		copiedCue = seconds;
		if (copyTimer) clearTimeout(copyTimer);
		copyTimer = setTimeout(() => (copiedCue = null), 1600);
	}

	/* ---- Comment permalinks: same link shape, plus the comment to highlight ---- */

	let copiedCommentId = $state<string | null>(null);
	let commentCopyTimer: ReturnType<typeof setTimeout> | null = null;
	let focusedCommentId = $state<string | null>(null);

	function commentHref(id: string, seconds: number): string {
		const origin = typeof location === 'undefined' ? '' : location.origin;
		const at = Math.max(0, Math.floor(seconds));
		return `${origin}/shows/${show.id}/${broadcast.id}?t=${at}&comment=${encodeURIComponent(id)}`;
	}

	async function copyCommentLink(id: string, seconds: number) {
		try {
			await navigator.clipboard.writeText(commentHref(id, seconds));
		} catch {
			return;
		}
		copiedCommentId = id;
		if (commentCopyTimer) clearTimeout(commentCopyTimer);
		commentCopyTimer = setTimeout(() => (copiedCommentId = null), 1600);
	}

	/* ---- Shared-link helper: "Play from here" when autoplay is blocked ---- */

	let deepLink = $state<{ seconds: number; track: TrackRow | null } | null>(null);
	let deepLinkPrompt = $state<{ seconds: number; track: TrackRow | null } | null>(null);
	let deepLinkTimer: ReturnType<typeof setTimeout> | null = null;
	/** "Not now" wins for the rest of this page view. */
	let deepLinkDismissed = $state(false);

	const replayUnavailable = $derived(
		!!broadcast.replay_url && $unavailableReplays.has(broadcast.replay_url)
	);

	/** Remember the shared moment, try to play it, and arm the fallback prompt. */
	function startDeepLink(seconds: number) {
		if (!broadcast.replay_url || replayUnavailable) return;
		deepLink = { seconds, track: tracks.find((t) => t.mark_seconds === seconds) ?? null };
		seekReplay(seconds);
		// A blocked browser either rejects play() (playbackBlocked) or silently
		// stays paused — this timer covers the silent case.
		if (deepLinkTimer) clearTimeout(deepLinkTimer);
		deepLinkTimer = setTimeout(() => {
			deepLinkTimer = null;
			if (deepLink && !$streamPlaying && !deepLinkDismissed) deepLinkPrompt = deepLink;
		}, 1500);
	}

	$effect(() => {
		// A definitive autoplay rejection can show the prompt straight away.
		if ($playbackBlocked && deepLink && !$streamPlaying && !deepLinkDismissed) {
			deepLinkPrompt = deepLink;
		}
	});

	$effect(() => {
		// Audio is playing: never leave the prompt covering it.
		if ($streamPlaying && deepLinkPrompt) deepLinkPrompt = null;
	});

	/** The prompt's confirm is a user gesture, so playback is allowed. */
	function playDeepLink() {
		const target = deepLinkPrompt ?? deepLink;
		deepLinkPrompt = null;
		deepLinkDismissed = true;
		if (!target) return;
		seekReplay(target.seconds);
	}

	function dismissDeepLink() {
		deepLinkDismissed = true;
		deepLinkPrompt = null;
	}

	onDestroy(() => {
		if (copyTimer) clearTimeout(copyTimer);
		if (commentCopyTimer) clearTimeout(commentCopyTimer);
		if (deepLinkTimer) clearTimeout(deepLinkTimer);
	});

	function replayActive(): boolean {
		const url = broadcast.replay_url;
		if (!url) return false;
		const current = $playback;
		return current.kind === 'media' && current.url === url && $streamPlaying;
	}

	let loginHint = $state<{ show: boolean; kind: 'follow' | 'save' | 'favourite' | 'track' } | null>(
		null
	);

	let lightboxOpen = $state(false);

	// Close the artwork lightbox on Esc; lock body scroll while open.
	$effect(() => {
		if (!lightboxOpen) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') lightboxOpen = false;
		};
		window.addEventListener('keydown', onKey);
		const prevOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			window.removeEventListener('keydown', onKey);
			document.body.style.overflow = prevOverflow;
		};
	});
</script>

<svelte:head>
	<title>{pageTitle} — {fmtDate(broadcast.date)} — Version Radio</title>
</svelte:head>

<Seo
	title={`${pageTitle} — ${fmtDate(broadcast.date)}`}
	description={show.pageContentText || show.description || undefined}
	image={artUrl ?? show.image}
	url={page.url.pathname}
/>

<svelte:window
	onkeydown={(e) => {
		if (embedOpen && e.key === 'Escape') embedOpen = false;
	}}
/>

{#snippet markCell(t: TrackRow)}
	{#if hasMarks}
		{#if t.mark_seconds !== null}
			{#if replayPlayable}
				<button
					class="mark"
					aria-label={`Play the recording from ${formatTrackTime(t.mark_seconds)}`}
					title={`Play the recording from ${formatTrackTime(t.mark_seconds)}`}
					onclick={() => seekReplay(t.mark_seconds!)}
				>
					{formatTrackTime(t.mark_seconds)}
				</button>
			{:else}
				<span class="mark plain" title="No recording to play from this mark">
					{formatTrackTime(t.mark_seconds)}
				</span>
			{/if}
		{:else}
			<span class="mark none" aria-hidden="true"></span>
		{/if}
	{/if}
{/snippet}

{#snippet cueCell(t: TrackRow)}
	{#if hasMarks}
		{@const sec = t.mark_seconds}
		{@const isSaved = sec !== null && savedCues.includes(sec)}
		<button
			class="cue-btn heart"
			class:active={isSaved}
			disabled={sec === null}
			aria-pressed={isSaved}
			aria-label={sec === null
				? 'No time mark for this track'
				: `${isSaved ? 'Remove' : 'Save'} ${formatTrackTime(sec)} ${isSaved ? 'from' : 'to'} My Version`}
			title={sec === null
				? 'No time mark for this track'
				: isSaved
					? 'Remove from My Version'
					: 'Save to My Version'}
			onclick={() => void toggleCue(t)}
		>
			<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
				<path
					d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"
					fill={isSaved ? 'currentColor' : 'none'}
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
		</button>
		<button
			class="cue-btn"
			disabled={sec === null}
			aria-label={sec === null
				? 'No time mark for this track'
				: copiedCue === sec
					? 'Copied'
					: `Copy link to ${formatTrackTime(sec)}`}
			title={sec === null
				? 'No time mark for this track'
				: copiedCue === sec
					? 'Copied'
					: 'Copy link to this point'}
			onclick={() => sec !== null && void copyCue(sec)}
		>
			<CopyLinkIcon copied={sec !== null && copiedCue === sec} />
		</button>
	{/if}
{/snippet}

<div class="page">
	<div class="page-head">
		<a class="back mono" href={`/shows/${show.id}`}><ArrowChip dir="left" /> {show.title}</a>
		{#if data.canEdit}
			<div class="head-actions">
				<a class="btn-outline" href={`/shows/${show.id}/${broadcast.id}/edit`}>Edit</a>
				<button class="btn-outline" disabled={episodeBusy} onclick={toggleEpisodeCancelled}>
					{broadcast.cancelled ? 'Restore' : 'Cancel'}
				</button>
				<button class="btn-outline danger" disabled={episodeBusy} onclick={deleteEpisode}>
					Delete
				</button>
			</div>
		{/if}
	</div>
	{#if episodeError}
		<p class="episode-error mono">{episodeError}</p>
	{/if}

	<h1 class="h-lg">{show.title}</h1>
	{#if broadcast.title}
		<p class="episode-byline">{broadcast.title}</p>
	{/if}
	<p class="meta mono">
		<strong>{fmtDate(broadcast.date)}</strong>
		· {fmtTime(broadcast.start_minutes)}–{fmtTime(
			broadcast.start_minutes + broadcast.duration_minutes
		)}
		{#if show.dj_name && show.kind !== 'event'}· with {show.dj_name}{/if}
	</p>

<section class="card">
	{#if broadcast.cancelled}
		<p class="cancelled-note">
			This episode was cancelled. <a href={`/shows/${show.id}`}>Back to {show.title}</a> to see
			what's on instead.
		</p>
	{:else}
	<div class="replay">
		{#if artUrl}
			<button
				class="art-btn"
				onclick={() => (lightboxOpen = true)}
				aria-label="View full artwork"
				title="View full artwork"
			>
				<img
					class="replay-art"
					src={artUrl}
					alt=""
					width="80"
					height="80"
					loading="lazy"
					onerror={(e) => artOnError(e, artFallback)}
				/>
			</button>
		{:else}
			<span class="replay-art replay-art-fallback" aria-hidden="true">
				<svg viewBox="0 0 80 70" fill="currentColor" width="36" height="31">
					<path
						fill-rule="evenodd"
						d="M0 0H40V40H50V0H80V45H70V60H55V70H25V60H10V45H0V5ZM10 5H5V40H15V55H30V65H50V55H65V40H75V5H55V45H35V5H15Z"
					/>
				</svg>
			</span>
		{/if}
		{#if broadcast.replay_url && $unavailableReplays.has(broadcast.replay_url)}
			<span
				class="replay-unavailable"
				title="This recording is no longer available"
				>No longer available</span
			>
		{:else if broadcast.replay_url}
			<div class="replay-controls">
				<button class="replay-btn" class:playing={replayActive()} onclick={toggleReplay}>
					{#if replayActive()}
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0zM15 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0z" fill="currentColor" /></svg>
						Pause
					{:else}
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.4v13.2a1 1 0 0 0 1.53.85l10.6-6.6a1 1 0 0 0 0-1.7L9.53 4.55A1 1 0 0 0 8 5.4z" fill="currentColor" /></svg>
						Replay
					{/if}
				</button>
				<button class="btn-outline embed-open" onclick={() => (embedOpen = true)}>Embed</button>
			</div>
		{/if}
		<div class="replay-actions">
			<ShowActions
				showId={show.id}
				showTitle={`${pageTitle} — ${fmtDate(broadcast.date)}`}
				followed={data.followed}
				user={data.user}
				episode={{ broadcastId: broadcast.id }}
				episodeSaved={data.savedEpisode}
				episodeFavourited={data.favourited}
				favouriteCount={data.favouriteCount}
				compact
				hintExternal
				onHintChange={(h) => (loginHint = h)}
			/>
			{#if loginHint?.show}
				<div class="login-hint hint-row">
					{loginHint.kind === 'follow'
						? 'Sign in to follow shows'
						: loginHint.kind === 'save'
							? 'Sign in to save broadcasts'
							: loginHint.kind === 'track'
								? 'Sign in to save tracks to My Version'
								: 'Sign in to favourite recordings'} — <a class="hint-link" href="/login">Sign in</a>
				</div>
			{/if}
		</div>
	</div>
	{#if replayPlayable}
		<EpisodeWaveform
			replayUrl={broadcast.replay_url}
			duration={waveformDuration}
			serverDuration={data.replayDuration}
			currentTime={chatPosition ?? 0}
			comments={commentMessages}
			seed={data.chatRoom}
			onSeek={(seconds) => seekReplay(seconds)}
			onComment={focusCommentComposer}
			onReply={replyToComment}
			onShare={(comment) => void copyCommentLink(comment.id, comment.at)}
		/>
	{/if}
	{#if broadcast.description}
		<div class="episode-desc">{@html broadcast.description}</div>
	{/if}
	<div class="panel-tabs" role="tablist" aria-label="Episode content">
		<button
			id="ep-tab-tracklist"
			class="panel-tab mono"
			class:active={activeTab === 'tracklist'}
			role="tab"
			aria-selected={activeTab === 'tracklist'}
			aria-controls="ep-panel-tracklist"
			tabindex={activeTab === 'tracklist' ? 0 : -1}
			onclick={() => selectTab('tracklist')}
			onkeydown={onTabKeydown}
		>
			Tracklist
			{#if tracks.length}<span class="tab-count">{tracks.length}</span>{/if}
		</button>
		<button
			id="ep-tab-comments"
			class="panel-tab mono"
			class:active={activeTab === 'comments'}
			role="tab"
			aria-selected={activeTab === 'comments'}
			aria-controls="ep-panel-comments"
			tabindex={activeTab === 'comments' ? 0 : -1}
			onclick={() => selectTab('comments')}
			onkeydown={onTabKeydown}
		>
			Comments
			{#if rootCommentCount}<span class="tab-count">{rootCommentCount}</span>{/if}
		</button>
	</div>
	<div
		id="ep-panel-tracklist"
		class="panel-body"
		role="tabpanel"
		aria-labelledby="ep-tab-tracklist"
		tabindex="0"
		hidden={activeTab !== 'tracklist'}
	>
	{#if tracks.length}
		<div class="tracklist-scroll">
			<ol class="tracklist">
			{#each tracks as t, i (t.id)}
				{#if t.url && isBandcampPageUrl(t.url)}
					<li
						class="track-row"
						class:active={activeTrackId === t.id}
						aria-current={activeTrackId === t.id ? 'true' : undefined}
						data-track-mark={t.mark_seconds}
					>
						<span class="num">{i + 1}</span>
						{@render cueCell(t)}
						{@render markCell(t)}
						{#if rowArt(t)}
							<img
								class="bc-art"
								src={rowArt(t)}
								alt=""
								width="28"
								height="28"
								loading="lazy"
								onerror={(e) => artOnError(e, BANDCAMP_PLACEHOLDER)}
							/>
						{/if}
						<button
							class="track-play"
							class:playing={trackPlaying(t.id)}
							disabled={resolving[t.id]}
							aria-label={`${trackPlaying(t.id) ? 'Pause' : 'Play'} ${t.title || `track ${i + 1}`}`}
							onclick={() => playTrack(t)}
						>
							{#if resolving[t.id]}
								<svg class="trace" viewBox="0 0 24 24" aria-hidden="true">
									<path
										class="trace-path"
										pathLength="100"
										d="M8 5.4v13.2a1 1 0 0 0 1.53.85l10.6-6.6a1 1 0 0 0 0-1.7L9.53 4.55A1 1 0 0 0 8 5.4z"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linejoin="round"
									/>
								</svg>
							{:else if trackPlaying(t.id)}
								<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0zM15 5.2a1 1 0 0 1 2 0v13.6a1 1 0 0 1-2 0z" fill="currentColor" /></svg>
							{:else}
								<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.4v13.2a1 1 0 0 0 1.53.85l10.6-6.6a1 1 0 0 0 0-1.7L9.53 4.55A1 1 0 0 0 8 5.4z" fill="currentColor" /></svg>
							{/if}
						</button>
						<span class="bc-title">{trackMeta[t.id]?.title || t.title || `Track ${i + 1}`}</span>
						{#if trackMeta[t.id]?.artist || t.artist}
							<span class="artist">{trackMeta[t.id]?.artist || t.artist}</span>
						{/if}
						{#if t.album}
							<span class="album">{t.album}</span>
						{/if}
						{#each parseTags(t.tags) as tag (tag)}
							<span class="tag-chip mono">{tagLabel(tag, data.tagLabels)}</span>
						{/each}
						{#if trackError[t.id]}
							<span class="track-err" title={trackError[t.id]}>{trackError[t.id]}</span>
						{/if}
						<a
							class="bc-link"
							href={t.url}
							target="_blank"
							rel="noopener noreferrer"
							title={`${trackMeta[t.id]?.title || t.title || 'Track'} on Bandcamp`}
							aria-label={`${trackMeta[t.id]?.title || t.title || 'Track'} on Bandcamp`}
						>
							<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
								<path fill="currentColor" d="M0 18.75l7.437-13.5H24l-7.438 13.5H0z" />
							</svg>
						</a>
					</li>
				{:else}
					<li
						class="track-row"
						class:active={activeTrackId === t.id}
						aria-current={activeTrackId === t.id ? 'true' : undefined}
						data-track-mark={t.mark_seconds}
					>
						<span class="num">{i + 1}</span>
						{@render cueCell(t)}
						{@render markCell(t)}
						{#if t.title}
							<span class="track-title">{t.title}</span>
						{/if}
						{#if t.artist}
							<span class="artist">{t.artist}</span>
						{/if}
						{#if t.album}
							<span class="album">{t.album}</span>
						{/if}
						{#each parseTags(t.tags) as tag (tag)}
							<span class="tag-chip mono">{tagLabel(tag, data.tagLabels)}</span>
						{/each}
						{#if t.url}
							<a class="url-fallback" href={t.url} target="_blank" rel="noopener noreferrer" title={t.url}>
								<span class="url-host">{hostOf(t.url)}</span>
								<ArrowChip dir="up-right" />
							</a>
						{/if}
					</li>
				{/if}
			{/each}
			</ol>
		</div>
	{:else}
		<p class="hint">No tracklist for this broadcast.</p>
	{/if}
	</div>
	<div
		id="ep-panel-comments"
		class="panel-body"
		role="tabpanel"
		aria-labelledby="ep-tab-comments"
		tabindex="0"
		hidden={activeTab !== 'comments'}
		bind:this={commentsPanelEl}
	>
		{#if chatPanelMounted}
			<div class="episode-chat">
				{#key data.chatRoom}
					<ChatPanel
						room={data.chatRoom}
						chatUrl={data.chatUrl}
						siteKey={data.siteKey}
						giphyKey={data.giphyKey}
						user={data.user}
						mode="comments"
						initialMessages={data.initialMessages}
						position={commentPosition}
						onseek={(seconds) => seekReplay(seconds)}
						onMessages={(messages) => (commentMessages = messages)}
						onPosted={onCommentPosted}
						focusNonce={focusCommentsNonce}
						replyRequest={replyRequest}
						onShare={(msg) => void copyCommentLink(msg.id, msg.atSeconds ?? 0)}
						focusCommentId={focusedCommentId}
						copiedCommentId={copiedCommentId}
					/>
				{/key}
				{#if data.isAdmin}
					<p class="admin-link mono">
						<a href={`/studio?tab=chat&room=${encodeURIComponent(data.chatRoom)}`}>
							Moderate these comments in Studio <span aria-hidden="true">→</span>
						</a>
					</p>
				{/if}
			</div>
		{/if}
	</div>
	{/if}
</section>

{#if data.recent.length > 0}
	<section class="more" aria-labelledby="more-episodes">
		<div class="more-head">
			<h2 id="more-episodes" class="h-md">More episodes</h2>
			<a class="more-all mono" href={`/shows/${show.id}`}>All episodes <ArrowChip dir="right" /></a>
		</div>
		<ul class="more-list">
			{#each data.recent as b (b.id)}
				{@const epArt = episodeArtOrDefault(b.id, b, show)}
				<li>
					<a class="more-row" href={`/shows/${show.id}/${b.id}`}>
						<span class="more-art">
							{#if epArt}
								<img
									src={epArt}
									alt=""
									loading="lazy"
									onerror={(e) => artOnError(e, artFallback)}
								/>
							{:else}
								<span class="more-art-fallback" aria-hidden="true">
									<svg viewBox="0 0 80 70" fill="currentColor" width="26" height="23">
										<path
											fill-rule="evenodd"
											d="M0 0H40V40H50V0H80V45H70V60H55V70H25V60H10V45H0V5ZM10 5H5V40H15V55H30V65H50V55H65V40H75V5H55V45H35V5H15Z"
										/>
									</svg>
								</span>
							{/if}
						</span>
						<span class="more-text">
							<span class="more-title">{show.title}</span>
							<span class="more-date mono">{fmtShortDate(b.date)}</span>
						</span>
						<ArrowChip dir="up-right" />
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if embedOpen}
	<div class="embed-backdrop">
		<div
			class="embed-dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="embed-title"
		>
			<h2 id="embed-title" class="h-sm">Embed this episode</h2>
			<p class="embed-lead">
				Paste this into your site or blog. The player streams the recording, can show the
				episode tracklist, and links back to this page.
			</p>
			<textarea class="embed-code mono" readonly rows="8">{embedSnippet}</textarea>
			<div class="embed-actions">
				<button class="btn-outline" onclick={copyEmbed}>
					{embedCopied ? 'Copied' : 'Copy code'}
				</button>
				<button class="btn-outline" onclick={() => (embedOpen = false)}>Close</button>
			</div>
		</div>
	</div>
{/if}

{#if deepLinkPrompt}
	<PlayFromHere
		seconds={deepLinkPrompt.seconds}
		title={deepLinkPrompt.track?.title || deepLinkPrompt.track?.artist || show.title}
		artist={deepLinkPrompt.track?.artist || null}
		meta={`${show.title} · ${fmtDate(broadcast.date)}`}
		art={artUrl}
		onplay={playDeepLink}
		ondismiss={dismissDeepLink}
	/>
{/if}

{#if lightboxOpen}
	<div
		class="lightbox"
		role="dialog"
		aria-modal="true"
		aria-label="Full artwork"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget) lightboxOpen = false;
		}}
		onkeydown={(e) => {
			if (e.key === 'Escape') lightboxOpen = false;
		}}
	>
		{#if artUrl}
			<img src={artUrl} alt="" onerror={(e) => artOnError(e, artFallback)} />
		{/if}
		<button class="lightbox-close" aria-label="Close" onclick={() => (lightboxOpen = false)}>
			<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
				<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
			</svg>
		</button>
	</div>
{/if}
</div>

<style>
	.page {
		padding: var(--vr-pad);
	}

	.page-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		margin-bottom: 1rem;
	}

	.head-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	/* Delete is destructive: red outline rather than the plain white one. */
	.head-actions :global(.btn-outline.danger) {
		border-color: var(--vr-red);
		color: var(--vr-red);
	}

	.head-actions :global(.btn-outline.danger:hover) {
		background: var(--vr-red);
		color: var(--vr-black);
	}

	.head-actions :global(.btn-outline:disabled) {
		opacity: 0.5;
		cursor: default;
		pointer-events: none;
	}

	.episode-error {
		margin: -0.25rem 0 1rem;
		color: var(--vr-red);
		font-size: 0.8rem;
	}

	.back {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
		cursor: pointer;
		color: var(--vr-muted);
		text-decoration: none;
		font-size: 0.82rem;
	}

	.back:hover {
		color: var(--vr-text);
		text-decoration: underline;
	}

	.episode-byline {
		margin: 0.4rem 0 0;
		font-size: clamp(1rem, 1.4vw, 1.25rem);
		color: var(--vr-muted);
		max-width: 60ch;
	}

	.meta {
		color: var(--vr-muted);
		margin: 0.75rem 0 1.75rem;
	}

	.card {
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
		padding: 1.25rem 1.5rem;
	}

	.tracklist {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.tracklist li {
		display: flex;
		align-items: baseline;
		gap: 0.6rem;
		padding: 0.45rem 0;
		border-bottom: 1px solid var(--vr-line-muted);
		font-size: 0.95rem;
	}

	.tracklist li:last-child {
		border-bottom: none;
	}

	.num {
		color: var(--vr-faint);
		font-family: var(--vr-font-mono);
		font-size: 0.78rem;
		width: 1.5rem;
		padding-left: 0.5em;
		flex-shrink: 0;
		font-variant-numeric: tabular-nums;
	}

	/* Cue marker in the recording: a button when the replay can play, plain
	   text when there's no recording (or it's gone). */
	.mark {
		flex-shrink: 0;
		min-width: 3.1rem;
		background: transparent;
		border: none;
		margin: 0;
		padding: 0;
		color: var(--vr-muted);
		font-family: var(--vr-font-mono);
		font-size: 0.78rem;
		font-variant-numeric: tabular-nums;
		text-align: left;
		cursor: pointer;
		text-decoration: underline;
		text-decoration-color: transparent;
		text-underline-offset: 0.2em;
	}

	.mark:hover {
		color: var(--vr-text);
		text-decoration-color: currentColor;
	}

	.mark.plain {
		color: var(--vr-faint);
		cursor: default;
		text-decoration: none;
	}

	.mark.none {
		visibility: hidden;
	}

	/* Heart (save cue to My Version) + copy-link, sized to sit inside a row. */
	.cue-btn {
		display: inline-grid;
		place-items: center;
		width: 24px;
		height: 24px;
		flex-shrink: 0;
		border: 1px solid transparent;
		background: transparent;
		color: var(--vr-muted);
		padding: 0;
		cursor: pointer;
	}

	.cue-btn:hover:not(:disabled) {
		border-color: var(--vr-line);
		color: var(--vr-text);
	}

	.cue-btn.heart.active {
		color: var(--vr-red);
	}

	.cue-btn:disabled {
		color: var(--vr-line-muted);
		cursor: default;
	}

	.cue-btn svg {
		display: block;
	}

	/* Row under the playback head: the whole row inverts. No accent bar — the
	   light band is the marker. Children set their own ink, so override them. */
	.tracklist li.active {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.tracklist li.active :is(.num, .artist, .album, .track-err) {
		color: var(--vr-black);
		opacity: 0.65;
	}

	.tracklist li.active :is(.mark, .track-title, .bc-title, .url-fallback, .url-host, .track-play, .cue-btn) {
		color: var(--vr-black);
	}

	.tracklist li.active .mark:hover {
		color: var(--vr-black);
	}

	.tracklist li.active .cue-btn:hover:not(:disabled) {
		border-color: var(--vr-black);
		color: var(--vr-black);
	}

	.tracklist li.active .cue-btn:disabled {
		color: var(--vr-black);
		opacity: 0.4;
	}

	.tracklist li.active .cue-btn.heart.active {
		color: var(--vr-red);
	}

	.tracklist li.active .track-play {
		border-color: var(--vr-black);
	}

	.tracklist li.active .track-play:hover,
	.tracklist li.active .track-play.playing {
		background: var(--vr-black);
		color: var(--vr-text);
		border-color: var(--vr-black);
	}

	.tracklist li.active .bc-art {
		border-color: var(--vr-black);
	}

	.tracklist li.active :is(button, a):focus-visible {
		outline-color: var(--vr-black);
	}

	.artist,
	.album {
		color: var(--vr-muted);
		font-size: 0.85rem;
	}

	.url-fallback {
		color: var(--vr-text);
		text-decoration: underline;
		font-size: 0.9rem;
		margin-left: 0.5rem;
	}

	/* Bandcamp mark, inline after the track text. */
	.bc-link {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
		margin-left: 0.35rem;
		color: var(--vr-muted);
		text-decoration: none;
	}

	.bc-link:hover {
		color: var(--vr-text);
	}

	.tracklist li.active .bc-link {
		color: var(--vr-black);
	}

	/* Track tag chips (Local, …). */
	.tag-chip {
		flex-shrink: 0;
		margin-left: 0.35rem;
		padding: 0 0.35rem;
		border: 1px solid var(--vr-green);
		color: var(--vr-green);
		font-size: 0.62rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		white-space: nowrap;
	}

	.tracklist li.active .tag-chip {
		border-color: var(--vr-black);
		color: var(--vr-black);
	}

	.tracklist li.track-row {
		align-items: center;
	}

	.bc-art {
		width: 28px;
		height: 28px;
		object-fit: cover;
		flex-shrink: 0;
		border: 1px solid var(--vr-line-muted);
	}

	.track-play {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		flex-shrink: 0;
		border: 1px solid var(--vr-line);
		background: transparent;
		color: var(--vr-text);
		cursor: pointer;
		padding: 0;
	}

	.track-play svg {
		width: 15px;
		height: 15px;
		display: block;
	}

	.track-play:hover,
	.track-play.playing {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.track-play:disabled {
		cursor: default;
		opacity: 0.7;
	}

	/* Same triangle-trace loading animation as the global player. */
	.track-play svg.trace .trace-path {
		stroke-dasharray: 34 66;
		animation: trace-loop 1.8s linear infinite;
	}

	@keyframes trace-loop {
		from {
			stroke-dashoffset: 0;
		}
		to {
			stroke-dashoffset: 100;
		}
	}

	.bc-title {
		font-weight: 500;
	}

	.track-err {
		color: var(--vr-muted);
		font-size: 0.8rem;
	}

	.hint {
		color: var(--vr-muted);
	}

	.cancelled-note {
		margin: 0;
		padding: 0.85rem 1rem;
		border: 1px dashed var(--vr-line);
		background: var(--vr-surface-low);
		color: var(--vr-muted);
		font-size: 0.9rem;
	}

	.cancelled-note a {
		color: var(--vr-text);
		text-decoration: underline;
	}

	.replay {
		display: grid;
		grid-template-columns: auto 1fr;
		grid-template-areas:
			'art actions'
			'art replay';
		align-items: start;
		column-gap: 0.75rem;
		row-gap: 0.5rem;
		margin-bottom: 0.25rem;
	}

	.replay > .art-btn,
	.replay > .replay-art {
		grid-area: art;
	}

	/* Actions sit above the replay control; alignment flips on phones. */
	.replay > .replay-actions {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.4rem;
		min-width: 0;
		grid-area: actions;
	}

	.replay > .replay-actions :global(.actions.compact) {
		margin-left: 0;
		align-items: flex-start;
	}

	.replay > .replay-unavailable {
		grid-area: replay;
		justify-self: start;
	}

	/* Replay + Embed sit inline under the actions column. */
	.replay-controls {
		grid-area: replay;
		justify-self: start;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.episode-desc {
		margin: 0 0 1rem;
		color: var(--vr-muted);
		line-height: 1.55;
	}

	.panel-tabs {
		display: flex;
		border-bottom: 1px solid var(--vr-line);
		margin-top: 0.5rem;
	}

	.panel-tab {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		background: transparent;
		border: none;
		border-bottom: 2px solid transparent;
		color: var(--vr-muted);
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		padding: 0.55rem 0.85rem;
		cursor: pointer;
	}

	.panel-tab:hover {
		color: var(--vr-text);
	}

	.panel-tab.active {
		color: var(--vr-text);
		border-bottom-color: var(--vr-text);
	}

	.panel-tab:focus-visible {
		outline: none;
		box-shadow: 0 0 0 2px var(--vr-bg), 0 0 0 3px var(--vr-text);
	}

	.tab-count {
		color: var(--vr-faint);
		font-variant-numeric: tabular-nums;
	}

	.panel-body {
		padding-top: 0.85rem;
	}

	.panel-body:focus-visible {
		outline: none;
	}

	.episode-chat {
		margin: 0 0 1rem;
	}

	.episode-chat :global(.chat-panel) {
		max-width: 100%;
	}

	.admin-link {
		margin: 0.6rem 0 0;
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}

	.admin-link a {
		color: var(--vr-muted);
		text-decoration: none;
	}

	.admin-link a:hover,
	.admin-link a:focus-visible {
		color: var(--vr-text);
		text-decoration: underline;
	}

	.episode-desc :global(p) {
		margin: 0 0 0.5rem;
	}

	.episode-desc :global(p:last-child) {
		margin-bottom: 0;
	}

	.episode-desc :global(a) {
		color: var(--vr-green);
		text-decoration: underline;
	}

	.episode-desc :global(ul),
	.episode-desc :global(ol) {
		margin: 0 0 0.5rem;
		padding-left: 1.25rem;
	}

	.episode-desc :global(h1),
	.episode-desc :global(h2),
	.episode-desc :global(h3),
	.episode-desc :global(h4) {
		color: var(--vr-text);
		margin: 0.75rem 0 0.4rem;
		font-size: 1.1rem;
	}

	.episode-desc :global(code) {
		font-family: var(--vr-font-mono);
		background: var(--vr-surface-high);
		padding: 0.1rem 0.3rem;
	}

	.episode-desc :global(pre) {
		background: var(--vr-surface-high);
		padding: 0.75rem;
		overflow-x: auto;
	}

	.episode-desc :global(blockquote) {
		margin: 0.5rem 0;
		padding-left: 0.75rem;
		border-left: 2px solid var(--vr-line);
	}

	.hint-row {
		flex-basis: 100%;
	}

	.login-hint {
		border: 1px solid var(--vr-line);
		background: var(--vr-surface-low);
		color: var(--vr-muted);
		padding: 0.5rem 0.7rem;
		font-size: 0.85rem;
		max-width: 100%;
	}

	.hint-link {
		color: var(--vr-text);
		text-decoration: underline;
		font-weight: 600;
	}

	.replay-art {
		width: 80px;
		height: 80px;
		object-fit: cover;
		border: 1px solid var(--vr-line-muted);
		flex-shrink: 0;
	}

	.replay-art-fallback {
		display: grid;
		place-items: center;
		background: #000;
		color: var(--vr-text);
	}

	.replay-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		border: 1px solid var(--vr-line);
		background: transparent;
		color: var(--vr-text);
		font-family: var(--vr-font-mono);
		font-size: 0.75rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		padding: 0.35rem 0.9rem;
		cursor: pointer;
	}

	.replay-btn svg {
		width: 13px;
		height: 13px;
		display: block;
		margin-top: 1px;
		flex-shrink: 0;
	}

	.replay-btn:hover {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.replay-btn.playing {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	/* Retired-server replay: state it plainly instead of a button that 404s. */
	.replay-unavailable {
		display: inline-flex;
		align-items: center;
		border: 1px dashed var(--vr-line-muted);
		color: var(--vr-faint);
		font-family: var(--vr-font-mono);
		font-size: 0.75rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		padding: 0.35rem 0.9rem;
		white-space: nowrap;
	}

	@media (max-width: 640px) {
		/* Right-align both lines of the actions column on phones. */
		.replay > .replay-actions {
			align-items: flex-end;
		}

		/* Editor buttons wrap under the back link instead of overflowing. */
		.page-head {
			flex-wrap: wrap;
		}

		.head-actions {
			justify-content: flex-start;
		}

		.replay-controls {
			justify-self: end;
		}

		.replay > .replay-unavailable {
			justify-self: end;
		}

		.card {
			margin-left: calc(-1 * var(--vr-pad));
			margin-right: calc(-1 * var(--vr-pad));
		}

		.tracklist-scroll {
			overflow-x: auto;
			-webkit-overflow-scrolling: touch;
			scrollbar-width: thin;
			margin: 0 -1.5rem;
			padding: 0 1.5rem;
		}

		.tracklist {
			width: max-content;
			min-width: 100%;
		}
	}

	.art-btn {
		border: none;
		padding: 0;
		background: none;
		line-height: 0;
		cursor: zoom-in;
		flex-shrink: 0;
	}

	.art-btn:hover .replay-art {
		box-shadow: 0 0 0 2px var(--vr-text);
	}

	.lightbox {
		position: fixed;
		inset: 0;
		z-index: 60;
		background: rgba(0, 0, 0, 0.9);
		display: grid;
		place-items: center;
		padding: 1.5rem;
	}

	.lightbox img {
		max-width: 92vw;
		max-height: 88vh;
		width: auto;
		height: auto;
		object-fit: contain;
		display: block;
		border: 1px solid var(--vr-line);
	}

	.lightbox-close {
		position: absolute;
		top: 1rem;
		right: 1rem;
		width: 40px;
		height: 40px;
		display: grid;
		place-items: center;
		border: 1px solid var(--vr-line);
		background: var(--vr-bg);
		color: var(--vr-text);
		cursor: pointer;
	}

	.lightbox-close:hover {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	/* "More episodes": the show's own archive, compact rows under the card. */
	.more {
		margin-top: 2.5rem;
		padding-top: 1.75rem;
		border-top: 1px solid var(--vr-line-muted);
	}

	.more-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.75rem;
	}

	.more-all {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		color: var(--vr-muted);
		text-decoration: none;
		font-size: 0.78rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		white-space: nowrap;
	}

	.more-all:hover {
		color: var(--vr-text);
	}

	.more-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.more-list li + li {
		border-top: 1px solid var(--vr-line-muted);
	}

	.more-row {
		display: grid;
		grid-template-columns: 52px minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.9rem;
		padding: 0.7rem 0.25rem;
		text-decoration: none;
		color: var(--vr-text);
	}

	.more-row:hover {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.more-row:hover .more-date {
		color: inherit;
	}

	.more-row:focus-visible {
		outline: 2px solid var(--vr-text);
		outline-offset: 2px;
	}

	.more-art {
		display: grid;
		place-items: center;
		width: 52px;
		height: 52px;
		overflow: hidden;
		background: var(--vr-surface-low);
	}

	.more-art img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.more-art-fallback {
		display: grid;
		place-items: center;
		color: var(--vr-muted);
	}

	.more-text {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
	}

	.more-title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.more-date {
		color: var(--vr-faint);
		font-size: 0.78rem;
	}

	.embed-open {
		/* Match the Replay button so the pair reads as one control group. */
		font-size: 0.75rem;
		padding: 0.35rem 0.9rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.embed-backdrop {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
		background: rgba(0, 0, 0, 0.72);
	}

	.embed-dialog {
		width: min(34rem, 100%);
		background: var(--vr-surface);
		border: 1px solid var(--vr-line);
		padding: 1.25rem 1.4rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.embed-dialog h2 {
		margin: 0;
	}

	.embed-lead {
		margin: 0;
		font-size: 0.82rem;
		color: var(--vr-muted);
	}

	.embed-code {
		width: 100%;
		box-sizing: border-box;
		resize: vertical;
		background: var(--vr-bg-deep);
		color: var(--vr-text);
		border: 1px solid var(--vr-border);
		padding: 0.6rem;
		font-size: 0.72rem;
		line-height: 1.5;
	}

	.embed-actions {
		display: flex;
		gap: 0.5rem;
		justify-content: flex-end;
	}
</style>
