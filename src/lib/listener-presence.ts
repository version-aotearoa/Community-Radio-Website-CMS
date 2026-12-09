import { PRESENCE_INTERVAL_MS, type PresenceKind } from '$lib/presence';

/**
 * Listener presence beats for the admin stats tab.
 *
 * One beat a minute while audio is actually rendering, plus an immediate beat
 * whenever the target changes (live → re-air → a different episode) and a final
 * `playing: false` beat that credits the tail of the listen and clears the
 * session so "now" stays honest.
 *
 * The player is mounted once in +layout.svelte, so this controller can hold
 * module state for the tab's lifetime.
 */

export interface PresenceTarget {
	kind: PresenceKind;
	/** Episode id when the player knows it (archive pages, homepage tiles). */
	broadcastId?: string | null;
	/** AzuraCast track id when only the recording is known (live re-air). */
	recordingId?: string | null;
}

const SESSION_KEY = 'vr-presence-session';
const DEVICE_KEY = 'vr-presence-device';

let sessionId = '';
let deviceId = '';
let timer: ReturnType<typeof setInterval> | null = null;
let target: PresenceTarget | null = null;
let positionSource: (() => number | null) | null = null;
let chain: Promise<void> = Promise.resolve();

function randomId(): string {
	try {
		if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
	} catch {
		/* fall through */
	}
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function stored(key: string, store: 'session' | 'local'): string {
	try {
		const area = store === 'session' ? sessionStorage : localStorage;
		const existing = area.getItem(key);
		if (existing) return existing;
		const created = randomId();
		area.setItem(key, created);
		return created;
	} catch {
		return randomId();
	}
}

function ensureIds() {
	if (typeof window === 'undefined') return;
	if (!sessionId) sessionId = stored(SESSION_KEY, 'session');
	if (!deviceId) deviceId = stored(DEVICE_KEY, 'local');
}

/** Current playhead in seconds (recordings only; null while live). */
function position(): number | null {
	try {
		const value = positionSource?.();
		return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
	} catch {
		return null;
	}
}

function body(snapshot: PresenceTarget, playing: boolean): string {
	return JSON.stringify({
		sessionId,
		deviceId,
		playing,
		kind: snapshot.kind,
		broadcastId: snapshot.broadcastId ?? null,
		recordingId: snapshot.recordingId ?? null,
		position: position()
	});
}

function post(snapshot: PresenceTarget, playing: boolean): Promise<void> {
	return fetch('/api/presence', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: body(snapshot, playing),
		keepalive: true
	})
		.then(() => undefined)
		.catch(() => undefined);
}

function queue(work: () => Promise<void>) {
	chain = chain.then(work).catch(() => undefined);
}

function sameTarget(a: PresenceTarget | null, b: PresenceTarget | null): boolean {
	if (!a || !b) return a === b;
	return (
		a.kind === b.kind &&
		(a.broadcastId ?? null) === (b.broadcastId ?? null) &&
		(a.recordingId ?? null) === (b.recordingId ?? null)
	);
}

function startTimer() {
	if (timer) return;
	timer = setInterval(() => {
		if (!target) return;
		const snapshot = target;
		queue(() => post(snapshot, true));
	}, PRESENCE_INTERVAL_MS);
}

function stopTimer() {
	if (!timer) return;
	clearInterval(timer);
	timer = null;
}

/** Where the playhead comes from (the player registers a getter). */
export function setPresencePositionSource(fn: (() => number | null) | null) {
	positionSource = fn;
}

/**
 * Tell the controller what is playing. Pass null when nothing is playing (or
 * when the playback is not stat-worthy, e.g. a Bandcamp queue track).
 */
export function setPresenceTarget(next: PresenceTarget | null) {
	if (sameTarget(target, next)) return;

	const previous = target;
	target = next;

	if (!next) {
		stopTimer();
		if (previous) queue(() => post(previous, false));
		return;
	}

	ensureIds();
	startTimer();
	// Starting, or switching kind/episode: tell the server immediately so the
	// admin "now" panel doesn't lag a full interval behind.
	queue(() => post(next, true));
}

/** Force a beat (e.g. after a seek) without waiting for the interval. */
export function presenceCheckpoint() {
	if (!target) return;
	const snapshot = target;
	queue(() => post(snapshot, true));
}

if (typeof window !== 'undefined') {
	// `pagehide` is the reliable one on iOS (`unload` is not). A single stop
	// beacon carries everything the server needs to credit the tail.
	window.addEventListener('pagehide', () => {
		if (!target) return;
		ensureIds();
		try {
			navigator.sendBeacon(
				'/api/presence',
				new Blob([body(target, false)], { type: 'application/json' })
			);
		} catch {
			/* nothing else to do while the page is going away */
		}
	});
}
