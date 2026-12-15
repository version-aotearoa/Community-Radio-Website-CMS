<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { slugify } from '$lib/slug';

	type PlaylistSort = 'newest' | 'oldest' | 'random';

	interface PlaylistRow {
		id: string;
		title: string;
		description: string;
		tags: string[];
		sort: PlaylistSort;
		published: boolean;
		image: string | null;
		count: number;
	}

	interface Tag {
		id: string;
		label: string;
	}

	interface ApiBody {
		error?: string;
		playlists?: PlaylistRow[];
		tags?: Tag[];
	}

	const SORTS: { id: PlaylistSort; label: string }[] = [
		{ id: 'newest', label: 'Newest episode date first' },
		{ id: 'oldest', label: 'Oldest episode date first' },
		{ id: 'random', label: 'Random (shuffle)' }
	];

	let playlists = $state<PlaylistRow[]>([]);
	let tags = $state<Tag[]>([]);
	let loading = $state(false);
	let busy = $state(false);
	let error = $state('');
	let notice = $state('');

	let editingId = $state<string | null>(null);
	let title = $state('');
	let slug = $state('');
	let slugTouched = $state(false);
	let description = $state('');
	let chosenTags = $state<string[]>([]);
	let sort = $state<PlaylistSort>('newest');
	let published = $state(true);
	let imageBusy = $state(false);

	const currentImage = $derived(playlists.find((p) => p.id === editingId)?.image ?? null);

	function tagLabel(id: string): string {
		return tags.find((t) => t.id === id)?.label ?? id;
	}

	async function load() {
		loading = true;
		try {
			const res = await fetch('/api/admin/playlists', { headers: { accept: 'application/json' } });
			const body = (await res.json().catch(() => null)) as ApiBody | null;
			if (!res.ok) throw new Error(body?.error ?? `${res.status}`);
			playlists = body?.playlists ?? [];
			tags = body?.tags ?? [];
			error = '';
		} catch (e) {
			error = e instanceof Error ? e.message : 'failed';
		} finally {
			loading = false;
		}
	}

	onMount(async () => {
		await load();
		const editId = page.url.searchParams.get('edit');
		if (!editId) return;
		const target = playlists.find((p) => p.id === editId);
		if (!target) return;
		startEdit(target);
		document.getElementById('pl-form')?.scrollIntoView({ block: 'start' });
	});

	function resetForm() {
		editingId = null;
		title = '';
		slug = '';
		slugTouched = false;
		description = '';
		chosenTags = [];
		sort = 'newest';
		published = true;
	}

	function startEdit(p: PlaylistRow) {
		editingId = p.id;
		title = p.title;
		slug = p.id;
		slugTouched = true;
		description = p.description;
		chosenTags = [...p.tags];
		sort = p.sort;
		published = p.published;
		error = '';
		notice = '';
	}

	function onTitleInput() {
		if (!slugTouched && !editingId) slug = slugify(title).slice(0, 40);
	}

	function toggleTag(id: string) {
		chosenTags = chosenTags.includes(id)
			? chosenTags.filter((t) => t !== id)
			: [...chosenTags, id];
	}

	async function save() {
		if (busy) return;
		busy = true;
		error = '';
		notice = '';
		try {
			const payload = {
				title,
				id: slug.trim(),
				description,
				tags: chosenTags,
				sort,
				published
			};
			const res = await fetch(
				editingId ? `/api/admin/playlists/${encodeURIComponent(editingId)}` : '/api/admin/playlists',
				{
					method: editingId ? 'PUT' : 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(payload)
				}
			);
			const body = (await res.json().catch(() => null)) as ApiBody | null;
			if (!res.ok) throw new Error(body?.error ?? `${res.status}`);
			if (body?.playlists) playlists = body.playlists;
			if (body?.tags) tags = body.tags;
			if (editingId) {
				notice = 'Playlist saved.';
			} else {
				resetForm();
				notice = 'Playlist created.';
			}
		} catch (e) {
			error = e instanceof Error ? e.message : 'failed';
		} finally {
			busy = false;
		}
	}

	const MAX_COVER_BYTES = 2 * 1024 * 1024;
	const MAX_COVER_EDGE = 1200;

	/** Encode a canvas to WebP, falling back to JPEG when WebP isn't available. */
	async function encodeCover(canvas: HTMLCanvasElement): Promise<Blob> {
		const webp = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/webp', 0.9)
		);
		if (webp && webp.size <= MAX_COVER_BYTES) return webp;
		const jpeg = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/jpeg', 0.8)
		);
		if (jpeg && jpeg.size <= MAX_COVER_BYTES) return jpeg;
		throw new Error('That image is too large — try a smaller image');
	}

	/**
	 * Prepare a cover without cropping: keep the full frame and its aspect ratio.
	 * Small files that already fit are uploaded untouched; anything taller/larger
	 * than 1200px on its longest edge is downscaled proportionally.
	 */
	async function prepareCover(file: File): Promise<{ blob: Blob; type: string }> {
		const url = URL.createObjectURL(file);
		try {
			const img = new Image();
			await new Promise<void>((resolve, reject) => {
				img.onload = () => resolve();
				img.onerror = () => reject(new Error('That file is not a readable image'));
				img.src = url;
			});
			const w = img.naturalWidth;
			const h = img.naturalHeight;
			const longest = Math.max(w, h);
			if (file.size <= MAX_COVER_BYTES && longest <= MAX_COVER_EDGE) {
				return { blob: file, type: file.type };
			}

			const scale = Math.min(MAX_COVER_EDGE / longest, 1);
			const W = Math.max(1, Math.round(w * scale));
			const H = Math.max(1, Math.round(h * scale));
			const canvas = document.createElement('canvas');
			canvas.width = W;
			canvas.height = H;
			const ctx = canvas.getContext('2d');
			if (!ctx) throw new Error('Could not process that image');
			ctx.clearRect(0, 0, W, H);
			ctx.drawImage(img, 0, 0, W, H);
			const blob = await encodeCover(canvas);
			return { blob, type: blob.type };
		} finally {
			URL.revokeObjectURL(url);
		}
	}

	async function onCoverPick(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || !editingId) return;
		error = '';
		notice = '';
		if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
			error = 'Pick a JPEG, PNG or WebP image';
			return;
		}
		imageBusy = true;
		try {
			const cover = await prepareCover(file);
			const res = await fetch(`/api/admin/playlists/${encodeURIComponent(editingId)}/image`, {
				method: 'POST',
				headers: { 'content-type': cover.type },
				body: cover.blob
			});
			const body = (await res.json().catch(() => null)) as ApiBody | null;
			if (!res.ok) throw new Error(body?.error ?? `${res.status}`);
			if (body?.playlists) playlists = body.playlists;
			notice = 'Cover image saved.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Upload failed';
		} finally {
			imageBusy = false;
		}
	}

	async function removeCover() {
		if (!editingId) return;
		imageBusy = true;
		error = '';
		notice = '';
		try {
			const res = await fetch(`/api/admin/playlists/${encodeURIComponent(editingId)}/image`, {
				method: 'DELETE'
			});
			const body = (await res.json().catch(() => null)) as ApiBody | null;
			if (!res.ok) throw new Error(body?.error ?? `${res.status}`);
			if (body?.playlists) playlists = body.playlists;
			notice = 'Cover image removed.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not remove the image';
		} finally {
			imageBusy = false;
		}
	}

	async function remove(p: PlaylistRow) {
		if (!confirm(`Delete the playlist “${p.title}”? The page /playlists/${p.id} will 404.`)) return;
		busy = true;
		error = '';
		notice = '';
		try {
			const res = await fetch(`/api/admin/playlists/${encodeURIComponent(p.id)}`, {
				method: 'DELETE'
			});
			const body = (await res.json().catch(() => null)) as ApiBody | null;
			if (!res.ok) throw new Error(body?.error ?? `${res.status}`);
			if (body?.playlists) playlists = body.playlists;
			if (editingId === p.id) resetForm();
			notice = `Deleted “${p.title}”.`;
		} catch (e) {
			error = e instanceof Error ? e.message : 'failed';
		} finally {
			busy = false;
		}
	}
</script>

<div class="pl">
	<div class="pl-head">
		<h2>Playlists</h2>
		<span class="pl-hint mono">tag-driven pages · public at /playlists</span>
	</div>

	{#if error}
		<p class="pl-msg bad mono">{error}</p>
	{/if}
	{#if notice}
		<p class="pl-msg ok mono">{notice}</p>
	{/if}

	{#if loading && playlists.length === 0}
		<p class="pl-empty">Loading…</p>
	{:else if playlists.length === 0}
		<p class="pl-empty">No playlists yet.</p>
	{:else}
		<ul class="pl-list">
			{#each playlists as p (p.id)}
				<li class="pl-row">
					<span class="pl-info">
						{#if p.image}
							<img class="pl-thumb" src={p.image} alt="" loading="lazy" />
						{/if}
						<a class="pl-title" href={`/playlists/${p.id}`} target="_blank" rel="noopener">
							{p.title}
						</a>
						<span class="pl-slug mono">/{p.id}</span>
						<span class="pl-tags">
							{#each p.tags as t (t)}
								<span class="pl-chip mono">{tagLabel(t)}</span>
							{/each}
						</span>
						<span class="pl-meta mono">
							{p.count} track{p.count === 1 ? '' : 's'} · {SORTS.find((s) => s.id === p.sort)
								?.label ?? p.sort}
							{#if !p.published}· unpublished{/if}
						</span>
					</span>
					<span class="pl-buttons">
						<button class="pl-btn" disabled={busy} onclick={() => startEdit(p)}>Edit</button>
						<button class="pl-btn danger" disabled={busy} onclick={() => remove(p)}>Delete</button>
					</span>
				</li>
			{/each}
		</ul>
	{/if}

	<form
		id="pl-form"
		class="pl-form"
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<h3 class="pl-form-title mono">{editingId ? `Edit playlist · ${editingId}` : 'New playlist'}</h3>

		<div class="pl-fields">
			<label class="pl-field">
				<span class="mono">Title</span>
				<input
					class="pl-input"
					type="text"
					maxlength="80"
					bind:value={title}
					oninput={onTitleInput}
					placeholder="e.g. Local producers"
				/>
			</label>
			<label class="pl-field">
				<span class="mono">Slug</span>
				<input
					class="pl-input mono"
					type="text"
					maxlength="40"
					bind:value={slug}
					oninput={() => (slugTouched = true)}
					disabled={!!editingId}
					placeholder="local-producers"
				/>
			</label>
		</div>

		<label class="pl-field">
			<span class="mono">Description</span>
			<textarea
				class="pl-input"
				rows="2"
				maxlength="400"
				bind:value={description}
				placeholder="Short blurb under the title"
			></textarea>
		</label>

		<div class="pl-field">
			<span class="mono">Tags (tracks matching any)</span>
			{#if tags.length === 0}
				<p class="pl-empty">
					No tags yet — create them in the <a href="/studio?tab=tags">Tags</a> tab.
				</p>
			{:else}
				<div class="pl-checks">
					{#each tags as t (t.id)}
						<label class="pl-check mono">
							<input
								type="checkbox"
								checked={chosenTags.includes(t.id)}
								onchange={() => toggleTag(t.id)}
							/>
							{t.label} <span class="pl-id">{t.id}</span>
						</label>
					{/each}
				</div>
			{/if}
		</div>

		<div class="pl-fields">
			<label class="pl-field">
				<span class="mono">Playback order</span>
				<select class="pl-input mono" bind:value={sort}>
					{#each SORTS as s (s.id)}
						<option value={s.id}>{s.label}</option>
					{/each}
				</select>
			</label>
			<label class="pl-check mono">
				<input type="checkbox" bind:checked={published} />
				Published
			</label>
		</div>

		<div class="pl-field">
			<span class="mono">Cover image <span class="pl-id">used for link share previews</span></span>
			{#if editingId}
				{#if currentImage}
					<img class="pl-cover" src={currentImage} alt="Playlist cover" />
				{/if}
				<div class="pl-cover-actions">
					<label class="pl-btn" class:disabled={imageBusy}>
						{imageBusy ? 'Working…' : currentImage ? 'Replace image' : 'Upload image'}
						<input
							class="pl-file"
							type="file"
							accept="image/jpeg,image/png,image/webp"
							disabled={imageBusy}
							onchange={onCoverPick}
						/>
					</label>
					{#if currentImage}
						<button
							type="button"
							class="pl-btn danger"
							disabled={imageBusy}
							onclick={removeCover}
						>
							Remove
						</button>
					{/if}
					<span class="pl-id">Full image, downscaled to max 1200px — no crop · max 2 MB</span>
				</div>
			{:else}
				<p class="pl-empty">Save the playlist first to add a cover image.</p>
			{/if}
		</div>

		<div class="pl-actions">
			<button class="pl-btn" type="submit" disabled={busy || !title.trim() || chosenTags.length === 0}>
				{editingId ? 'Save' : 'Create'}
			</button>
			{#if editingId}
				<button class="pl-btn ghost" type="button" disabled={busy} onclick={resetForm}>
					Cancel
				</button>
			{/if}
		</div>
	</form>
</div>

<style>
	.pl {
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
		padding: 1.25rem 1.5rem;
		margin-bottom: 1.5rem;
	}

	.pl-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 0.75rem;
	}

	.pl-head h2 {
		margin: 0;
		font-family: var(--vr-font-mono);
		font-size: 0.82rem;
		font-weight: 500;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.pl-hint {
		font-size: 0.65rem;
		color: var(--vr-faint);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.pl-msg {
		margin: 0.25rem 0 0.75rem;
		font-size: 0.72rem;
	}
	.pl-msg.bad {
		color: var(--vr-red);
	}
	.pl-msg.ok {
		color: var(--vr-green);
	}

	.pl-empty {
		margin: 0.5rem 0;
		font-size: 0.74rem;
		color: var(--vr-faint);
	}

	.pl-empty a {
		color: var(--vr-text);
	}

	.pl-list {
		list-style: none;
		margin: 0 0 1rem;
		padding: 0;
		display: flex;
		flex-direction: column;
	}

	.pl-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.6rem 0;
		border-bottom: 1px solid var(--vr-line-muted);
		flex-wrap: wrap;
	}

	.pl-info {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
		min-width: 0;
	}

	.pl-thumb {
		width: 64px;
		height: 34px;
		object-fit: contain;
		background: var(--vr-surface-high);
		border: 1px solid var(--vr-line-muted);
		flex-shrink: 0;
	}

	.pl-title {
		color: var(--vr-text);
		font-weight: 600;
		font-size: 0.9rem;
	}

	.pl-slug {
		font-size: 0.68rem;
		color: var(--vr-faint);
	}

	.pl-tags {
		display: inline-flex;
		gap: 0.3rem;
	}

	.pl-chip {
		border: 1px solid var(--vr-green);
		color: var(--vr-green);
		padding: 0 0.3rem;
		font-size: 0.58rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.pl-meta {
		font-size: 0.66rem;
		color: var(--vr-muted);
	}

	.pl-buttons {
		display: inline-flex;
		gap: 0.4rem;
	}

	.pl-form {
		border-top: 1px solid var(--vr-line-muted);
		padding-top: 0.85rem;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.pl-form-title {
		margin: 0;
		font-size: 0.68rem;
		color: var(--vr-muted);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.pl-fields {
		display: flex;
		gap: 0.75rem;
		flex-wrap: wrap;
		align-items: flex-end;
	}

	.pl-field {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		flex: 1 1 12rem;
		min-width: 0;
	}

	.pl-field > span {
		font-size: 0.62rem;
		color: var(--vr-faint);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.pl-input {
		background: var(--vr-bg-deep);
		color: var(--vr-text);
		border: 1px solid var(--vr-border);
		padding: 0.4rem 0.5rem;
		font-family: var(--vr-font-body);
		font-size: 0.84rem;
		width: 100%;
		box-sizing: border-box;
	}

	.pl-input:disabled {
		opacity: 0.6;
	}

	.pl-checks {
		display: flex;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.pl-check {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.7rem;
		color: var(--vr-muted);
		cursor: pointer;
	}

	.pl-check input {
		accent-color: var(--vr-green);
	}

	.pl-id {
		color: var(--vr-faint);
		font-size: 0.6rem;
	}

	.pl-cover {
		display: block;
		width: 100%;
		max-width: 24rem;
		height: auto;
		border: 1px solid var(--vr-line-muted);
	}

	.pl-cover-actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.pl-file {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
		overflow: hidden;
	}

	.pl-btn:has(.pl-file) {
		position: relative;
		display: inline-flex;
		align-items: center;
	}

	.pl-btn.disabled {
		opacity: 0.5;
		cursor: default;
	}

	.pl-actions {
		display: flex;
		gap: 0.5rem;
	}

	.pl-btn {
		background: none;
		border: 1px solid var(--vr-border);
		color: var(--vr-text);
		font-family: var(--vr-font-mono);
		font-size: 0.68rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		padding: 0.35rem 0.7rem;
		cursor: pointer;
	}

	.pl-btn:hover:not(:disabled) {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.pl-btn:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.pl-btn.danger {
		border-color: var(--vr-red);
		color: var(--vr-red);
	}

	.pl-btn.danger:hover:not(:disabled) {
		background: var(--vr-red);
		color: var(--vr-black);
	}

	.pl-btn.ghost {
		border-color: var(--vr-line-muted);
		color: var(--vr-muted);
	}

	@media (max-width: 640px) {
		.pl {
			padding: 1rem;
		}
	}
</style>
