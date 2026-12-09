/**
 * Shared presence contract between the player and /api/presence.
 *
 * The player beats once a minute while audio is actually rendering; the server
 * credits listening time from the gap between beats (live) or from the reported
 * playhead (recordings, so seeks cannot inflate minutes).
 */

/** How often the player beats while playing. */
export const PRESENCE_INTERVAL_MS = 60_000;

/**
 * A listener counts as "live" for this many seconds after their last beat —
 * three intervals, so one dropped beat doesn't drop the listener.
 */
export const PRESENCE_LIVE_WINDOW_S = 180;

/** Ignore beats closer together than this (abuse / duplicate tabs). */
export const PRESENCE_MIN_GAP_S = 10;

/** Never credit more than this per beat (two intervals). */
export const PRESENCE_MAX_CREDIT_S = 120;

export type PresenceKind = 'live' | 're-air' | 'on_demand';

export const PRESENCE_KINDS: readonly PresenceKind[] = ['live', 're-air', 'on_demand'];

export interface PresencePayload {
	sessionId: string;
	deviceId?: string | null;
	playing: boolean;
	kind: PresenceKind;
	/** Resolved episode id, when the client already knows it. */
	broadcastId?: string | null;
	/** AzuraCast 24-hex recording id, else resolved server-side. */
	recordingId?: string | null;
	/** Playhead in seconds (recordings only). */
	position?: number | null;
}
