<script lang="ts">
	import Seo from '$lib/components/Seo.svelte';
	import ArrowChip from '$lib/components/ArrowChip.svelte';
	import { tagLabel } from '$lib/trackTags';

	let { data } = $props();
</script>

<svelte:head>
	<title>Playlists — Version Radio</title>
</svelte:head>

<Seo
	title="Playlists — Version Radio"
	description="Tag-driven playlists from the Version Radio archive — local producers and more."
	url="/playlists"
/>

<div class="page">
	<header class="head">
		<h1 class="h-lg">Playlists</h1>
		<p class="subtitle mono">Track lists built from the archive by tag.</p>
	</header>

	{#if data.playlists.length === 0}
		<p class="empty mono">No playlists yet.</p>
	{:else}
		<ul class="cards">
			{#each data.playlists as playlist (playlist.id)}
				<li class="card-item">
					<a class="card" href={`/playlists/${playlist.id}`}>
						{#if playlist.image}
							<img class="card-art" src={playlist.image} alt="" loading="lazy" />
						{/if}
						<span class="card-body">
						<span class="card-top">
							<span class="card-title">{playlist.title}</span>
							<ArrowChip dir="right" />
						</span>
						{#if playlist.description}
							<span class="card-desc">{playlist.description}</span>
						{/if}
						<span class="card-meta mono">
							{#each playlist.tags as tag (tag)}
								<span class="tag-chip">{tagLabel(tag, data.tagLabels)}</span>
							{/each}
							<span>{playlist.count} track{playlist.count === 1 ? '' : 's'}</span>
						</span>
						</span>
					</a>
					{#if data.canEdit}
						<a
							class="card-edit mono"
							href={`/studio?tab=playlists&edit=${encodeURIComponent(playlist.id)}`}
						>
							Edit
						</a>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.page {
		padding: var(--vr-pad);
		max-width: 60rem;
	}

	.head {
		margin-bottom: 1.75rem;
	}

	.subtitle {
		margin: 0.5rem 0 0;
		color: var(--vr-muted);
	}

	.empty {
		color: var(--vr-faint);
	}

	.cards {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
		gap: 1rem;
	}

	.card-item {
		position: relative;
		display: flex;
	}

	.card-item > .card {
		flex: 1;
	}

	.card-edit {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		font-size: 0.62rem;
		color: var(--vr-text);
		text-decoration: none;
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
		padding: 0.16rem 0.45rem;
		z-index: 1;
	}

	.card-edit:hover {
		border-color: var(--vr-text);
	}

	.card {
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
		color: var(--vr-text);
		text-decoration: none;
		display: flex;
		flex-direction: column;
		min-height: 100%;
		box-sizing: border-box;
		overflow: hidden;
	}

	.card-art {
		display: block;
		width: 100%;
		height: auto;
		border-bottom: 1px solid var(--vr-line-muted);
	}

	.card-body {
		padding: 1rem 1.1rem;
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
		flex: 1;
		min-width: 0;
	}

	.card:hover {
		border-color: var(--vr-text);
	}

	.card-top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		min-width: 0;
	}

	.card-top :global(svg),
	.card-top :global(span:last-child) {
		flex-shrink: 0;
	}

	.card-title {
		font-family: var(--vr-font-body);
		font-weight: 600;
		font-size: 1.05rem;
	}

	.card-desc {
		font-size: 0.82rem;
		color: var(--vr-muted);
		line-height: 1.4;
	}

	.card-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.4rem;
		font-size: 0.68rem;
		color: var(--vr-faint);
		margin-top: auto;
		padding-top: 0.4rem;
	}

	.tag-chip {
		border: 1px solid var(--vr-green);
		color: var(--vr-green);
		padding: 0 0.35rem;
		font-size: 0.6rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	@media (max-width: 640px) {
		/* Two cards per row on phones, with tighter type so ~150px columns
		   stay readable. */
		.cards {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 0.6rem;
		}

		.card-body {
			padding: 0.6rem 0.65rem 0.75rem;
			gap: 0.3rem;
		}

		.card-title {
			font-size: 0.95rem;
			line-height: 1.15;
			display: -webkit-box;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			-webkit-box-orient: vertical;
			overflow: hidden;
			overflow-wrap: anywhere;
		}

		.card-desc {
			font-size: 0.75rem;
			display: -webkit-box;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			-webkit-box-orient: vertical;
			overflow: hidden;
		}

		.card-meta {
			font-size: 0.6rem;
			gap: 0.3rem;
			padding-top: 0.3rem;
		}

		.tag-chip {
			font-size: 0.55rem;
			padding: 0 0.25rem;
		}

		.card-edit {
			top: 0.3rem;
			right: 0.3rem;
			padding: 0.1rem 0.35rem;
			font-size: 0.58rem;
		}
	}
</style>
