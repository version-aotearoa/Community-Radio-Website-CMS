<script lang="ts">
	import EmbedPlayer from '$lib/components/EmbedPlayer.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="embed-page">
	<EmbedPlayer
		showId={data.show.id}
		showTitle={data.show.title}
		broadcastId={data.broadcast.id}
		date={data.broadcast.date}
		art={data.art}
		audio={data.audio}
		playable={data.playable}
		tracks={data.tracks}
	/>
</div>

<style>
	.embed-page {
		/* Content-sized: the iframe reports its own height, so it must be able to
		   shrink when the tracklist closes (a 100vh min pinned it open). */
		display: block;
		background: var(--vr-bg-deep);
		color: var(--vr-text);
	}

	:global(body) {
		margin: 0;
		background: var(--vr-bg-deep);
	}
</style>
