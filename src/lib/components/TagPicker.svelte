<script lang="ts">
	/**
	 * Multi-select tag filter: selected tags render as removable buttons inside
	 * the field; typing filters the vocabulary in a dropdown (Enter / click adds).
	 */
	let {
		tags,
		selected,
		onchange
	}: {
		tags: { id: string; label: string }[];
		selected: string[];
		onchange: (next: string[]) => void;
	} = $props();

	let query = $state('');
	let open = $state(false);
	let active = $state(-1);

	const selectedSet = $derived(new Set(selected));
	const matches = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return tags.filter(
			(t) =>
				!selectedSet.has(t.id) &&
				(!q || t.label.toLowerCase().includes(q) || t.id.toLowerCase().includes(q))
		);
	});
	const showDropdown = $derived(open && matches.length > 0);

	function labelOf(id: string): string {
		return tags.find((t) => t.id === id)?.label ?? id;
	}

	function add(id: string) {
		if (selectedSet.has(id)) return;
		onchange([...selected, id]);
		query = '';
		active = -1;
		open = true;
	}

	function remove(id: string) {
		onchange(selected.filter((t) => t !== id));
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			open = false;
			return;
		}
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			open = true;
			active = matches.length > 0 ? (active + 1) % matches.length : -1;
			return;
		}
		if (e.key === 'ArrowUp') {
			e.preventDefault();
			open = true;
			active = matches.length > 0 ? (active <= 0 ? matches.length - 1 : active - 1) : -1;
			return;
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			const pick = matches[active] ?? matches[0];
			if (pick) add(pick.id);
			return;
		}
		if (e.key === 'Backspace' && query === '' && selected.length > 0) {
			remove(selected[selected.length - 1]);
		}
	}
</script>

{#if tags.length > 0}
	<div class="tp">
		<div class="tp-box" class:open>
			{#each selected as id (id)}
				<button
					type="button"
					class="tp-pill mono"
					onclick={() => remove(id)}
					aria-label={`Remove ${labelOf(id)}`}
				>
					{labelOf(id)} <span aria-hidden="true">×</span>
				</button>
			{/each}
			<input
				class="tp-input mono"
				type="text"
				placeholder={selected.length ? '' : 'Filter by tag…'}
				bind:value={query}
				oninput={() => {
					open = true;
					active = -1;
				}}
				onkeydown={onKeydown}
				onfocus={() => (open = true)}
				onblur={() => setTimeout(() => (open = false), 150)}
				role="combobox"
				aria-expanded={showDropdown}
				aria-controls="tag-picker-list"
				aria-autocomplete="list"
				aria-label="Filter episodes by tag"
				aria-activedescendant={active >= 0 && matches[active] ? `tag-option-${active}` : undefined}
			/>
		</div>

		{#if showDropdown}
			<ul class="tp-list" id="tag-picker-list" role="listbox" aria-label="Tags">
				{#each matches as t, i (t.id)}
					<li id={`tag-option-${i}`} role="option" aria-selected={active === i}>
						<button
							type="button"
							class="tp-option"
							class:active={active === i}
							onmousedown={(e) => {
								e.preventDefault();
								add(t.id);
							}}
						>
							<span>{t.label}</span>
							<span class="tp-id mono">{t.id}</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}

<style>
	.tp {
		position: relative;
		min-width: 14rem;
	}

	.tp-box {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.3rem;
		background: var(--vr-surface-low);
		border: 1px solid var(--vr-line);
		padding: 0.25rem 0.4rem;
		min-height: 2.05rem;
		box-sizing: border-box;
	}

	.tp-box.open {
		border-color: var(--vr-text);
	}

	.tp-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		border: 1px solid var(--vr-green);
		color: var(--vr-green);
		background: none;
		font-size: 0.62rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		padding: 0.1rem 0.35rem;
		cursor: pointer;
	}

	.tp-pill:hover {
		background: var(--vr-green);
		color: var(--vr-black);
	}

	.tp-input {
		flex: 1 1 5rem;
		min-width: 4rem;
		background: none;
		border: 0;
		outline: none;
		color: var(--vr-text);
		font-size: 0.72rem;
		padding: 0.2rem 0.15rem;
	}

	.tp-input::placeholder {
		color: var(--vr-faint);
	}

	.tp-list {
		position: absolute;
		z-index: 20;
		top: calc(100% + 2px);
		left: 0;
		right: 0;
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--vr-surface);
		border: 1px solid var(--vr-line);
		max-height: 14rem;
		overflow: auto;
	}

	.tp-option {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		width: 100%;
		background: none;
		border: 0;
		color: var(--vr-text);
		font-family: var(--vr-font-body);
		font-size: 0.8rem;
		text-align: left;
		padding: 0.4rem 0.6rem;
		cursor: pointer;
	}

	.tp-option:hover,
	.tp-option.active {
		background: var(--vr-surface-high);
	}

	.tp-id {
		font-size: 0.62rem;
		color: var(--vr-faint);
	}
</style>
