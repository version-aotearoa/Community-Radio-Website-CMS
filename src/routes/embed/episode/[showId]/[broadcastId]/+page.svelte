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
		min-height: 100vh;
		display: flex;
		align-items: stretch;
		box-sizing: border-box;
		padding: 0;
		background: var(--vr-bg-deep);
		color: var(--vr-text);
	}

	:global(body) {
		margin: 0;
		background: var(--vr-bg-deep);
	}
</style>
