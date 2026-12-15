<script lang="ts">
	import { onMount } from 'svelte';
	import { slugifyTag } from '$lib/trackTags';

	interface TagRow {
		id: string;
		label: string;
		position: number;
		tracks: number;
	}

	interface ApiBody {
		error?: string;
		tags?: TagRow[];
		removedFrom?: number;
	}

	let tags = $state<TagRow[]>([]);
	let loading = $state(false);
	let busy = $state(false);
	let error = $state('');
	let notice = $state('');

	let newLabel = $state('');
	let newId = $state('');
	let idTouched = $state(false);

	let renameId = $state<string | null>(null);
	let renameLabel = $state('');

	async function load() {
		loading = true;
		try {
			const res = await fetch('/api/admin/track-tags', { headers: { accept: 'application/json' } });
			const body = (await res.json().catch(() => null)) as ApiBody | null;
			if (!res.ok) throw new Error(body?.error ?? `${res.status}`);
			tags = (body?.tags ?? []) as TagRow[];
			error = '';
		} catch (e) {
			error = e instanceof Error ? e.message : 'failed';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void load();
	});

	async function post(payload: Record<string, unknown>, okMessage: string): Promise<boolean> {
		busy = true;
		error = '';
		notice = '';
		try {
			const res = await fetch('/api/admin/track-tags', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const body = (await res.json().catch(() => null)) as ApiBody | null;
			if (!res.ok) throw new Error(body?.error ?? `${res.status}`);
			if (Array.isArray(body?.tags)) tags = body.tags as TagRow[];
			if (payload.action === 'delete' && typeof body?.removedFrom === 'number') {
				notice = `${okMessage} Removed from ${body.removedFrom} track${body.removedFrom === 1 ? '' : 's'}.`;
			} else {
				notice = okMessage;
			}
			return true;
		} catch (e) {
			error = e instanceof Error ? e.message : 'failed';
			return false;
		} finally {
			busy = false;
		}
	}

	function onNewLabelInput() {
		if (!idTouched) newId = slugifyTag(newLabel);
	}

	async function addTag() {
		const label = newLabel.trim();
		if (!label) return;
		const ok = await post(
			{ action: 'create', id: newId.trim() || slugifyTag(label), label },
			'Tag added.'
		);
		if (ok) {
			newLabel = '';
			newId = '';
			idTouched = false;
		}
	}

	function startRename(tag: TagRow) {
		renameId = tag.id;
		renameLabel = tag.label;
		error = '';
		notice = '';
	}

	async function saveRename() {
		if (!renameId) return;
		const label = renameLabel.trim();
		if (!label) return;
		const ok = await post({ action: 'rename', id: renameId, label }, 'Tag renamed.');
		if (ok) renameId = null;
	}

	async function move(tag: TagRow, dir: 'up' | 'down', index: number) {
		if (dir === 'up' && index === 0) return;
		if (dir === 'down' && index === tags.length - 1) return;
		await post({ action: 'move', id: tag.id, dir }, '');
	}

	async function remove(tag: TagRow) {
		const used = tag.tracks > 0;
		const message = used
			? `Delete “${tag.label}”? It is used by ${tag.tracks} track${tag.tracks === 1 ? '' : 's'} and will be removed from them.`
			: `Delete “${tag.label}”?`;
		if (!confirm(message)) return;
		await post({ action: 'delete', id: tag.id }, `Deleted “${tag.label}”.`);
	}
</script>

<div class="ta">
	<div class="ta-head">
		<h2>Track tags</h2>
		<span class="ta-hint mono">shown as chips on tracklists · filter: Local</span>
	</div>

	{#if error}
		<p class="ta-msg bad mono">{error}</p>
	{/if}
	{#if notice}
		<p class="ta-msg ok mono">{notice}</p>
	{/if}

	{#if loading && tags.length === 0}
		<p class="ta-empty">Loading…</p>
	{:else if tags.length === 0}
		<p class="ta-empty">No tags yet.</p>
	{:else}
		<ul class="ta-list">
			{#each tags as tag, i (tag.id)}
				<li class="ta-row">
					<div class="ta-order">
						<button
							class="ta-icon"
							disabled={busy || i === 0}
							onclick={() => move(tag, 'up', i)}
							aria-label={`Move ${tag.label} up`}
							title="Move up">↑</button
						>
						<button
							class="ta-icon"
							disabled={busy || i === tags.length - 1}
							onclick={() => move(tag, 'down', i)}
							aria-label={`Move ${tag.label} down`}
							title="Move down">↓</button
						>
					</div>

					{#if renameId === tag.id}
						<input
							class="ta-input"
							type="text"
							maxlength="40"
							bind:value={renameLabel}
							onkeydown={(e) => {
								if (e.key === 'Enter') void saveRename();
								if (e.key === 'Escape') renameId = null;
							}}
							aria-label={`Label for ${tag.id}`}
						/>
						<button class="ta-btn" disabled={busy} onclick={saveRename}>Save</button>
						<button class="ta-btn ghost" disabled={busy} onclick={() => (renameId = null)}>
							Cancel
						</button>
					{:else}
						<span class="ta-label">{tag.label}</span>
						<span class="ta-id mono">{tag.id}</span>
						<span class="ta-count mono"
							>{tag.tracks} track{tag.tracks === 1 ? '' : 's'}</span
						>
						<button class="ta-btn" disabled={busy} onclick={() => startRename(tag)}>
							Rename
						</button>
						<button class="ta-btn danger" disabled={busy} onclick={() => remove(tag)}>
							Delete
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<form
		class="ta-add"
		onsubmit={(e) => {
			e.preventDefault();
			void addTag();
		}}
	>
		<label class="ta-field">
			<span class="mono">Label</span>
			<input
				class="ta-input"
				type="text"
				maxlength="40"
				placeholder="e.g. Guest mix"
				bind:value={newLabel}
				oninput={onNewLabelInput}
			/>
		</label>
		<label class="ta-field">
			<span class="mono">Id</span>
			<input
				class="ta-input mono"
				type="text"
				maxlength="24"
				placeholder="guest-mix"
				bind:value={newId}
				oninput={() => (idTouched = true)}
			/>
		</label>
		<button class="ta-btn" type="submit" disabled={busy || !newLabel.trim()}>Add tag</button>
	</form>
	<p class="ta-note">
		Ids are stored on tracks and stay fixed when a label is renamed. Deleting a tag removes it from
		every track that uses it. The episode search “Local” filter matches the <code>local</code> id.
	</p>
</div>

<style>
	.ta {
		border: 1px solid var(--vr-line);
		background: var(--vr-surface);
		padding: 1.25rem 1.5rem;
		margin-bottom: 1.5rem;
	}

	.ta-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 0.75rem;
	}

	.ta-head h2 {
		margin: 0;
		font-family: var(--vr-font-mono);
		font-size: 0.82rem;
		font-weight: 500;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.ta-hint {
		font-size: 0.65rem;
		color: var(--vr-faint);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.ta-msg {
		margin: 0.25rem 0 0.75rem;
		font-size: 0.72rem;
	}
	.ta-msg.bad {
		color: var(--vr-red);
	}
	.ta-msg.ok {
		color: var(--vr-green);
	}

	.ta-empty,
	.ta-note {
		margin: 0.5rem 0 0;
		font-size: 0.74rem;
		color: var(--vr-faint);
	}

	.ta-note code {
		font-family: var(--vr-font-mono);
		color: var(--vr-muted);
	}

	.ta-list {
		list-style: none;
		margin: 0 0 1rem;
		padding: 0;
		display: flex;
		flex-direction: column;
	}

	.ta-row {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--vr-line-muted);
		flex-wrap: wrap;
	}

	.ta-order {
		display: inline-flex;
		gap: 0.2rem;
	}

	.ta-icon {
		background: none;
		border: 1px solid var(--vr-border);
		color: var(--vr-muted);
		width: 1.6rem;
		height: 1.6rem;
		cursor: pointer;
		line-height: 1;
	}

	.ta-icon:disabled {
		opacity: 0.35;
		cursor: default;
	}

	.ta-label {
		font-size: 0.9rem;
		color: var(--vr-text);
		min-width: 7rem;
	}

	.ta-id {
		font-size: 0.7rem;
		color: var(--vr-muted);
	}

	.ta-count {
		font-size: 0.7rem;
		color: var(--vr-faint);
		margin-left: auto;
	}

	.ta-input {
		background: var(--vr-bg-deep);
		color: var(--vr-text);
		border: 1px solid var(--vr-border);
		padding: 0.35rem 0.5rem;
		font-family: var(--vr-font-body);
		font-size: 0.82rem;
		min-width: 9rem;
	}

	.ta-btn {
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

	.ta-btn:hover:not(:disabled) {
		background: var(--vr-text);
		color: var(--vr-black);
	}

	.ta-btn:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.ta-btn.danger {
		border-color: var(--vr-red);
		color: var(--vr-red);
	}

	.ta-btn.danger:hover:not(:disabled) {
		background: var(--vr-red);
		color: var(--vr-black);
	}

	.ta-btn.ghost {
		border-color: var(--vr-line-muted);
		color: var(--vr-muted);
	}

	.ta-add {
		display: flex;
		align-items: flex-end;
		gap: 0.6rem;
		flex-wrap: wrap;
		padding-top: 0.75rem;
		border-top: 1px solid var(--vr-line-muted);
	}

	.ta-field {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.ta-field span {
		font-size: 0.62rem;
		color: var(--vr-faint);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	@media (max-width: 640px) {
		.ta {
			padding: 1rem;
		}
	}
</style>
