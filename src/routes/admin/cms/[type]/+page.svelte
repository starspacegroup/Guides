<!--
  Admin CMS Content Type Management

  Shows items for a specific content type with filtering, sorting,
  create/edit modals, and delete confirmation.
-->
<script lang="ts">
	import SaveError, { SIGNED_OUT } from '$lib/components/SaveError.svelte';
	import Dialog from '$lib/components/Dialog.svelte';
	import { goto } from '$app/navigation';
	import RichTextEditor from '$lib/components/RichTextEditor.svelte';
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import { holdWhile } from '$lib/updates/guards';
	import { onDestroy } from 'svelte';
	import type { PageData } from './$types';

	export let data: PageData;

	let contentType = data.contentType;
	let items: any[] = data.items || [];
	let tags: any[] = data.tags || [];
	let tagsFailed = data.tagsFailed;
	let totalItems = data.totalItems || 0;
	let totalPages = data.totalPages || 1;
	let currentPage = data.currentPage || 1;

	// Filters
	let statusFilter = data.filters?.status || '';
	let searchQuery = data.filters?.search || '';
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	// Only the answer to the newest list request is shown.
	let listRequest = 0;

	// The router loads new data for each page and filter.
	$: showLoaded(data);

	function showLoaded(loaded: PageData) {
		listRequest += 1;
		contentType = loaded.contentType;
		items = loaded.items || [];
		tags = loaded.tags || [];
		totalItems = loaded.totalItems || 0;
		totalPages = loaded.totalPages || 1;
		currentPage = loaded.currentPage || 1;
		// Do not overwrite what is still being typed.
		if (searchTimer === undefined) {
			statusFilter = loaded.filters?.status || '';
			searchQuery = loaded.filters?.search || '';
		}
		leavePastEnd();
	}

	function pageHref(page: number, status = statusFilter, search = searchQuery): string {
		const params = new URLSearchParams();
		if (status) params.set('status', status);
		if (search) params.set('search', search);
		if (page > 1) params.set('page', String(page));
		const query = params.toString();
		return `/admin/cms/${contentType.slug}${query ? `?${query}` : ''}`;
	}

	function showPage(page: number) {
		goto(pageHref(page), { replaceState: true, keepFocus: true, noScroll: true });
	}

	/** A page number past the end shows the last page, not an empty list. */
	function leavePastEnd() {
		if (typeof window !== 'undefined' && items.length === 0 && currentPage > totalPages) {
			showPage(totalPages);
		}
	}

	// UI state
	let showCreateModal = false;
	let showEditModal = false;
	let showDeleteConfirm = false;
	let editingItem: any = null;
	let deletingItem: any = null;
	let isLoading = false;
	let errors: Record<string, string> = {};
	let draggedIndex: number | null = null;
	let activeDropIndex: number | null = null;
	let isPointerDragging = false;
	let isSavingOrder = false;

	// Form fields
	let formTitle = '';
	let formSlug = '';
	let formStatus: 'draft' | 'published' | 'archived' = 'draft';
	let formFields: Record<string, any> = {};
	let formSeoTitle = '';
	let formSeoDescription = '';
	let formSeoImage = '';
	let formTagIds: string[] = [];

	// SEO section visibility
	let showSeoFields = false;

	function getSortedFields(contentType: any) {
		if (!contentType?.fields) return [];
		return [...contentType.fields].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
	}

	$: sortedFields = getSortedFields(contentType);

	function toggleMultiselectValue(fieldName: string, value: string) {
		const current: string[] = formFields[fieldName] || [];
		if (current.includes(value)) {
			formFields[fieldName] = current.filter((v: string) => v !== value);
		} else {
			formFields[fieldName] = [...current, value];
		}
	}

	function getDefaultFields(): Record<string, any> {
		const defaults: Record<string, any> = {};
		if (contentType?.fields) {
			for (const field of contentType.fields) {
				if (field.defaultValue !== undefined) {
					defaults[field.name] = field.defaultValue;
				} else if (field.type === 'boolean') {
					defaults[field.name] = false;
				} else if (field.type === 'multiselect') {
					defaults[field.name] = [];
				} else if (field.type === 'number') {
					defaults[field.name] = null;
				} else {
					defaults[field.name] = '';
				}
			}
		}
		return defaults;
	}

	function resetForm() {
		formTitle = '';
		formSlug = '';
		formStatus = 'draft';
		formFields = getDefaultFields();
		formSeoTitle = '';
		formSeoDescription = '';
		formSeoImage = '';
		formTagIds = [];
		showSeoFields = false;
		errors = {};
	}

	function openCreateModal() {
		resetForm();
		showCreateModal = true;
	}

	function openEditModal(item: any) {
		editingItem = item;
		formTitle = item.title || '';
		formSlug = item.slug || '';
		formStatus = item.status || 'draft';
		formFields = { ...getDefaultFields(), ...(item.fields || {}) };
		formSeoTitle = item.seoTitle || '';
		formSeoDescription = item.seoDescription || '';
		formSeoImage = item.seoImage || '';
		formTagIds = item.tags?.map((t: any) => t.id) || [];
		showSeoFields = !!(item.seoTitle || item.seoDescription || item.seoImage);
		errors = {};
		showEditModal = true;
	}

	function closeModals() {
		showCreateModal = false;
		showEditModal = false;
		showDeleteConfirm = false;
		editingItem = null;
		deletingItem = null;
	}

	async function refreshItems() {
		const request = ++listRequest;
		try {
			const qp = new URLSearchParams();
			if (currentPage > 1) qp.set('page', String(currentPage));
			if (statusFilter) qp.set('status', statusFilter);
			if (searchQuery) qp.set('search', searchQuery);
			qp.set('sortBy', 'sort_order');
			qp.set('sortDirection', 'asc');
			const qs = qp.toString() ? `?${qp.toString()}` : '';
			const res = await fetch(`/api/cms/${contentType.slug}${qs}`);
			if (res.ok) {
				const d = await res.json();
				if (request !== listRequest) return;
				items = d.items || [];
				totalItems = d.total || 0;
				totalPages = d.totalPages || 1;
				currentPage = d.page || 1;
				leavePastEnd();
			}
		} catch (err) {
			console.error('Failed to refresh items:', err);
		}
	}

	async function refreshTags() {
		if (!contentType.settings?.hasTags) return;
		try {
			const res = await fetch(`/api/cms/${contentType.slug}/tags`);
			if (res.ok) {
				const d = await res.json();
				tags = d.tags || [];
				tagsFailed = false;
			}
		} catch {
			// ignore
		}
	}

	async function handleCreate() {
		errors = {};

		if (!formTitle.trim()) {
			errors.title = 'Title is required';
			return;
		}

		isLoading = true;
		try {
			const body: any = {
				title: formTitle.trim(),
				status: formStatus,
				fields: formFields
			};
			if (formSlug.trim()) body.slug = formSlug.trim();
			if (formSeoTitle) body.seoTitle = formSeoTitle;
			if (formSeoDescription) body.seoDescription = formSeoDescription;
			if (formSeoImage) body.seoImage = formSeoImage;
			if (formTagIds.length > 0) body.tagIds = formTagIds;

			const res = await fetch(`/api/cms/${contentType.slug}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});

			if (res.status === 401) {
				errors.general = SIGNED_OUT;
				return;
			}
			if (!res.ok) {
				const errData = await res.json();
				errors.general = errData.message || 'Failed to create item';
				return;
			}

			closeModals();
			await refreshItems();
		} catch (err) {
			errors.general = 'An unexpected error occurred';
		} finally {
			isLoading = false;
		}
	}

	async function handleUpdate() {
		errors = {};

		if (!formTitle.trim()) {
			errors.title = 'Title is required';
			return;
		}
		if (!editingItem) return;

		isLoading = true;
		try {
			const body: any = {
				title: formTitle.trim(),
				slug: formSlug.trim(),
				status: formStatus,
				fields: formFields
			};
			if (contentType.settings?.hasSEO) {
				body.seoTitle = formSeoTitle || null;
				body.seoDescription = formSeoDescription || null;
				body.seoImage = formSeoImage || null;
			}
			if (contentType.settings?.hasTags) {
				body.tagIds = formTagIds;
			}

			const res = await fetch(`/api/cms/${contentType.slug}/${editingItem.id}`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});

			if (res.status === 401) {
				errors.general = SIGNED_OUT;
				return;
			}
			if (!res.ok) {
				const errData = await res.json();
				errors.general = errData.message || 'Failed to update item';
				return;
			}

			closeModals();
			await refreshItems();
		} catch (err) {
			errors.general = 'An unexpected error occurred';
		} finally {
			isLoading = false;
		}
	}

	function confirmDelete(item: any) {
		errors = {};
		deletingItem = item;
		showDeleteConfirm = true;
	}

	async function handleDelete() {
		if (!deletingItem) return;

		isLoading = true;
		try {
			const res = await fetch(`/api/cms/${contentType.slug}/${deletingItem.id}`, {
				method: 'DELETE'
			});

			if (res.status === 401) {
				errors.general = SIGNED_OUT;
				return;
			}
			if (!res.ok) {
				const errData = await res.json();
				errors.general = errData.message || 'Failed to delete item';
				return;
			}

			closeModals();
			await refreshItems();
		} catch (err) {
			errors.general = 'An unexpected error occurred';
		} finally {
			isLoading = false;
		}
	}

	function handleFilterChange(delay = 0) {
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			searchTimer = undefined;
			showPage(1);
		}, delay);
	}

	function handleStatusChange(event: Event) {
		statusFilter = (event.currentTarget as HTMLSelectElement).value;
		handleFilterChange();
	}

	onDestroy(() => clearTimeout(searchTimer));

	function clearReorderState() {
		draggedIndex = null;
		activeDropIndex = null;
		isPointerDragging = false;
	}

	function getInsertionIndex(fromIndex: number, dropIndex: number): number {
		return dropIndex > fromIndex ? dropIndex - 1 : dropIndex;
	}

	function moveItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
		const nextItems = [...list];
		const [movedItem] = nextItems.splice(fromIndex, 1);
		nextItems.splice(toIndex, 0, movedItem);
		return nextItems;
	}

	function beginReorder(index: number) {
		errors = { ...errors, general: '' };
		draggedIndex = index;
		activeDropIndex = index;
	}

	function handleDragStart(index: number) {
		beginReorder(index);
	}

	function handleDragEnd() {
		if (!isPointerDragging) {
			clearReorderState();
		}
	}

	function updateActiveDropIndex(index: number) {
		if (draggedIndex === null || isSavingOrder) {
			return;
		}

		activeDropIndex = index;
	}

	function findDropIndexFromPoint(clientX: number, clientY: number): number | null {
		const element = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
		const dropSlot = element?.closest('[data-drop-index]') as HTMLElement | null;
		if (!dropSlot?.dataset.dropIndex) {
			return null;
		}

		const parsedIndex = Number.parseInt(dropSlot.dataset.dropIndex, 10);
		return Number.isNaN(parsedIndex) ? null : parsedIndex;
	}

	function handleHandlePointerDown(event: PointerEvent, index: number) {
		if (event.pointerType === 'mouse' || isSavingOrder) {
			return;
		}

		event.preventDefault();
		beginReorder(index);
		isPointerDragging = true;
	}

	function handleWindowPointerMove(event: PointerEvent) {
		if (!isPointerDragging || draggedIndex === null) {
			return;
		}

		const nextDropIndex = findDropIndexFromPoint(event.clientX, event.clientY);
		if (nextDropIndex !== null) {
			activeDropIndex = nextDropIndex;
		}
	}

	async function persistItemOrder(nextItems: any[]) {
		const previousItems = items;
		isSavingOrder = true;
		items = nextItems.map((item, index) => ({ ...item, sortOrder: index }));

		try {
			const res = await holdWhile(fetch(`/api/cms/${contentType.slug}/reorder`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ itemIds: nextItems.map((item) => item.id) })
			}));

			if (!res.ok) {
				throw new Error(res.status === 401 ? SIGNED_OUT : 'Failed to update item order');
			}
		} catch (err) {
			items = previousItems;
			const signedOut = err instanceof Error && err.message === SIGNED_OUT;
			errors = { ...errors, general: signedOut ? SIGNED_OUT : 'Failed to update item order' };
		} finally {
			isSavingOrder = false;
			clearReorderState();
		}
	}

	async function commitReorder(dropIndex: number | null) {
		if (draggedIndex === null || dropIndex === null || isSavingOrder) {
			clearReorderState();
			return;
		}

		const insertionIndex = getInsertionIndex(draggedIndex, dropIndex);
		if (insertionIndex === draggedIndex) {
			clearReorderState();
			return;
		}

		const nextItems = moveItem(items, draggedIndex, insertionIndex);
		await persistItemOrder(nextItems);
	}

	async function handleWindowPointerUp(event: PointerEvent) {
		if (!isPointerDragging) {
			return;
		}

		const nextDropIndex = findDropIndexFromPoint(event.clientX, event.clientY) ?? activeDropIndex;
		await commitReorder(nextDropIndex);
	}

	function handleWindowPointerCancel() {
		if (isPointerDragging) {
			clearReorderState();
		}
	}

	function isDropSlotActive(index: number): boolean {
		if (draggedIndex === null || activeDropIndex !== index) {
			return false;
		}

		return getInsertionIndex(draggedIndex, index) !== draggedIndex;
	}

	$: canReorderItems = !statusFilter && !searchQuery && currentPage === 1 && totalPages === 1;

	function getPublicCollectionHref(): string {
		const routePrefix = contentType.settings?.routePrefix?.trim();
		if (routePrefix) {
			return routePrefix.startsWith('/') ? routePrefix : `/${routePrefix}`;
		}

		return `/${contentType.slug}`;
	}

	function getItemPublicHref(item: { slug?: string | null; }): string | null {
		if (contentType.settings?.isPublic === false || !item?.slug) {
			return null;
		}

		const baseHref = getPublicCollectionHref().replace(/\/$/, '');
		const normalizedSlug = item.slug.replace(/^\/+/, '');
		return `${baseHref}/${normalizedSlug}`;
	}

	function getStatusColor(status: string): string {
		switch (status) {
			case 'published':
				return 'var(--color-success-text)';
			case 'draft':
				return 'var(--color-warning-text)';
			case 'archived':
				return 'var(--color-text-secondary)';
			default:
				return 'var(--color-text-secondary)';
		}
	}

	function formatDate(dateStr: string | null): string {
		if (!dateStr) return '—';
		try {
			return new Date(dateStr).toLocaleDateString('en-US', {
				year: 'numeric',
				month: 'short',
				day: 'numeric'
			});
		} catch {
			return dateStr;
		}
	}

	function toggleTag(tagId: string) {
		if (formTagIds.includes(tagId)) {
			formTagIds = formTagIds.filter((id) => id !== tagId);
		} else {
			formTagIds = [...formTagIds, tagId];
		}
	}

	// Tag management
	let newTagName = '';
	let showTagManager = false;

	async function createTag() {
		if (!newTagName.trim()) return;
		try {
			const res = await fetch(`/api/cms/${contentType.slug}/tags`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name: newTagName.trim() })
			});
			if (res.ok) {
				newTagName = '';
				await refreshTags();
			}
		} catch {
			// ignore
		}
	}
</script>

<SharingMeta
	title="{contentType.name} - CMS Admin"
	noindex={true}
/>

<svelte:window
	on:pointermove={handleWindowPointerMove}
	on:pointerup={handleWindowPointerUp}
	on:pointercancel={handleWindowPointerCancel}
/>

<div class="cms-manage">
	<!-- Header -->
	<div class="page-header">
		<div class="page-header-left">
			<a href="/admin/cms" class="back-link">
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
				>
					<polyline points="15 18 9 12 15 6" />
				</svg>
				Back to CMS
			</a>
			<h1>{contentType.name}</h1>
			{#if contentType.description}
				<p class="page-description">{contentType.description}</p>
			{/if}
		</div>
		<div class="page-header-actions">
			{#if contentType.settings?.hasTags}
				<button class="btn btn-secondary" on:click={() => (showTagManager = !showTagManager)}>
					Tags
				</button>
			{/if}
			<a class="btn btn-primary" href="/admin/cms/{contentType.slug}/new">
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
				>
					<line x1="12" y1="5" x2="12" y2="19" />
					<line x1="5" y1="12" x2="19" y2="12" />
				</svg>
				New {contentType.name.replace(/s$/, '')}
			</a>
		</div>
	</div>

	<!-- Tag Manager -->
	{#if showTagManager && contentType.settings?.hasTags}
		<div class="tag-manager">
			<h3>Manage Tags</h3>
			<div class="tag-create-row">
				<input
					type="text"
					bind:value={newTagName}
					placeholder="New tag name..."
					aria-label="New tag name"
					on:keydown={(e) => e.key === 'Enter' && createTag()}
				/>
				<button class="btn btn-primary btn-sm" on:click={createTag}>Add</button>
			</div>
			{#if tags.length > 0}
				<div class="tag-list">
					{#each tags as tag}
						<span class="tag-chip">{tag.name}</span>
					{/each}
				</div>
			{:else if tagsFailed}
				<p class="tag-empty" role="alert">The tags could not be loaded. Reload to try again.</p>
			{:else}
				<p class="tag-empty">No tags yet</p>
			{/if}
		</div>
	{/if}

	{#if errors.general && !showCreateModal && !showEditModal && !showDeleteConfirm}
		<div class="error-banner page-error"><SaveError message={errors.general} /></div>
	{/if}

	<!-- Filters -->
	<div class="filters-bar">
		<div class="filters-left">
			<input
				type="text"
				class="search-input"
				placeholder="Search {contentType.name.toLowerCase()}..."
				aria-label="Search {contentType.name.toLowerCase()}"
				bind:value={searchQuery}
				on:input={() => handleFilterChange(250)}
			/>
			<select class="status-filter" aria-label="Filter by status" bind:value={statusFilter} on:change={handleStatusChange}>
				<option value="">All statuses</option>
				<option value="draft">Draft</option>
				<option value="published">Published</option>
				<option value="archived">Archived</option>
			</select>
		</div>
		<span class="items-count">{totalItems} item{totalItems !== 1 ? 's' : ''}</span>
	</div>

	{#if canReorderItems}
		<p class="reorder-hint">Drag a card by its handle. On touch devices, drag the handle until the drop line appears, then release to place it.</p>
	{:else}
		<p class="reorder-hint reorder-hint-muted">Clear filters and stay on the first page to reorder items.</p>
	{/if}

	<!-- Items List -->
	{#if items.length === 0}
		<div class="empty-state">
			<svg
				width="48"
				height="48"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
				<polyline points="14 2 14 8 20 8" />
			</svg>
			<h3>No items yet</h3>
			<p>Create your first {contentType.name.replace(/s$/, '').toLowerCase()} to get started.</p>
			<a class="btn btn-primary" href="/admin/cms/{contentType.slug}/new">
				Create {contentType.name.replace(/s$/, '')}
			</a>
		</div>
	{:else}
		<div class="items-list-wrap">
			<div class="items-list-head" aria-hidden="true">
				<span>Title</span>
				<span>Status</span>
				<span>Created</span>
				<span>Updated</span>
				<span class="items-list-head-actions">Actions</span>
			</div>
			<div class="items-list" role="list" aria-label="Sortable content items">
				{#each items as item, index (item.id)}
					<button
						type="button"
						class="drop-slot"
						class:active={canReorderItems && isDropSlotActive(index)}
						data-drop-index={index}
						aria-label={`Drop before ${item.title}`}
						disabled={!canReorderItems || isSavingOrder}
						on:dragenter|preventDefault={() => updateActiveDropIndex(index)}
						on:dragover|preventDefault={() => updateActiveDropIndex(index)}
						on:drop|preventDefault={() => commitReorder(index)}
						on:click={() => draggedIndex !== null && commitReorder(index)}
					>
						{#if canReorderItems && isDropSlotActive(index)}
							<span class="drop-slot-label">Drop here</span>
						{/if}
					</button>

					{@const publicHref = getItemPublicHref(item)}
					<article
						class="item-card"
						class:dragging={draggedIndex === index}
						class:reorder-disabled={!canReorderItems}
						role="listitem"
						data-sortable-item
						draggable={canReorderItems && !isSavingOrder}
						on:dragstart={() => handleDragStart(index)}
						on:dragend={handleDragEnd}
					>
						<div class="item-main">
							<button
								type="button"
								class="drag-handle"
								aria-label={`Reorder ${item.title}`}
								title="Drag to reorder"
								disabled={!canReorderItems || isSavingOrder}
								on:pointerdown={(event) => handleHandlePointerDown(event, index)}
							>
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<circle cx="9" cy="6" r="1.25" />
									<circle cx="15" cy="6" r="1.25" />
									<circle cx="9" cy="12" r="1.25" />
									<circle cx="15" cy="12" r="1.25" />
									<circle cx="9" cy="18" r="1.25" />
									<circle cx="15" cy="18" r="1.25" />
								</svg>
							</button>
							<div class="item-primary">
								{#if publicHref}
									<a class="item-title item-title-link" href={publicHref} target="_blank" rel="noreferrer">
										{item.title}
									</a>
									<a class="item-slug item-slug-link" href={publicHref} target="_blank" rel="noreferrer">
										{publicHref}
									</a>
								{:else}
									<span class="item-title">{item.title}</span>
									<span class="item-slug">{getPublicCollectionHref()}/{item.slug}</span>
									<span class="item-visibility-note">Private content</span>
								{/if}
							</div>
						</div>

						<div class="item-meta">
							<div class="item-meta-cell">
								<span class="item-meta-label">Status</span>
								<span class="status-badge" style="--badge-color: {getStatusColor(item.status)}">{item.status}</span>
							</div>
							<div class="item-meta-cell">
								<span class="item-meta-label">Created</span>
								<span class="td-date">{formatDate(item.createdAt)}</span>
							</div>
							<div class="item-meta-cell">
								<span class="item-meta-label">Updated</span>
								<span class="td-date">{formatDate(item.updatedAt)}</span>
							</div>
						</div>

						<div class="item-actions">
							{#if publicHref}
								<a
									class="btn-icon"
									href={publicHref}
									target="_blank"
									rel="noreferrer"
									aria-label={`View ${item.title}`}
									title="View live page"
								>
									<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
										<path d="M7 17 17 7" />
										<path d="M7 7h10v10" />
									</svg>
								</a>
							{/if}
							<a class="btn-icon" title="Edit" aria-label="Edit item" href="/admin/cms/{contentType.slug}/{item.id}">
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
									<path d="m18.5 2.5 3 3L12 15l-4 1 1-4 9.5-9.5z" />
								</svg>
							</a>
							<button class="btn-icon btn-icon-danger" title="Delete" on:click={() => confirmDelete(item)}>
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<polyline points="3 6 5 6 21 6" />
									<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
								</svg>
							</button>
						</div>
					</article>
				{/each}

				<button
					type="button"
					class="drop-slot"
					class:active={canReorderItems && isDropSlotActive(items.length)}
					data-drop-index={items.length}
					aria-label="Drop at end of list"
					disabled={!canReorderItems || isSavingOrder}
					on:dragenter|preventDefault={() => updateActiveDropIndex(items.length)}
					on:dragover|preventDefault={() => updateActiveDropIndex(items.length)}
					on:drop|preventDefault={() => commitReorder(items.length)}
					on:click={() => draggedIndex !== null && commitReorder(items.length)}
				>
					{#if canReorderItems && isDropSlotActive(items.length)}
						<span class="drop-slot-label">Drop here</span>
					{/if}
				</button>
			</div>
		</div>

		<!-- Pagination -->
		{#if totalPages > 1}
			<nav class="pagination" aria-label="Pagination">
				{#each Array(totalPages) as _, i}
					<a
						href={pageHref(i + 1, statusFilter, searchQuery)}
						class="pagination-btn"
						class:active={currentPage === i + 1}
						aria-label="Page {i + 1}"
						aria-current={currentPage === i + 1 ? 'page' : undefined}
					>
						{i + 1}
					</a>
				{/each}
			</nav>
		{/if}
	{/if}
</div>

<!-- Create/Edit Modal -->
{#if showCreateModal || showEditModal}
	<Dialog label="{showCreateModal ? 'Create' : 'Edit'} {contentType.name.replace(/s$/, '')}" onClose={closeModals}>
		<div
			class="modal"
			role="dialog"
			aria-modal="true"
			aria-label="{showCreateModal ? 'Create' : 'Edit'} {contentType.name.replace(/s$/, '')}"
		>
			<div class="modal-header">
				<h2>{showCreateModal ? 'Create' : 'Edit'} {contentType.name.replace(/s$/, '')}</h2>
				<button class="btn-close" on:click={closeModals} aria-label="Close modal">&times;</button>
			</div>
			<div class="modal-body">
				{#if errors.general}
					<div class="error-banner"><SaveError message={errors.general} /></div>
				{/if}

				<!-- Title -->
				<div class="form-group">
					<label for="form-title">Title <span class="required">*</span></label>
					<input
						id="form-title"
						type="text"
						bind:value={formTitle}
						class:error={errors.title}
						placeholder="Enter title..."
					/>
					{#if errors.title}<span class="error-message">{errors.title}</span>{/if}
				</div>

				<!-- Slug (optional override) -->
				<div class="form-group">
					<label for="form-slug">Slug</label>
					<input
						id="form-slug"
						type="text"
						bind:value={formSlug}
						placeholder="auto-generated-from-title"
					/>
					<span class="field-help">Leave empty to auto-generate from title</span>
				</div>

				<!-- Status -->
				{#if contentType.settings?.hasDrafts !== false}
					<div class="form-group">
						<label for="form-status">Status</label>
						<select id="form-status" bind:value={formStatus}>
							<option value="draft">Draft</option>
							<option value="published">Published</option>
							<option value="archived">Archived</option>
						</select>
					</div>
				{/if}

				<!-- Custom Fields -->
				{#if contentType.fields?.length}
					<div class="form-section">
						<h3>Content Fields</h3>
						{#each sortedFields as field}
							<div class="form-group">
								<label for="field-{field.name}">
									{field.label}
									{#if field.required}<span class="required">*</span>{/if}
								</label>

								{#if field.type === 'url'}
									<input
										id="field-{field.name}"
										type="url"
										bind:value={formFields[field.name]}
										placeholder={field.placeholder || ''}
									/>
								{:else if field.type === 'email'}
									<input
										id="field-{field.name}"
										type="email"
										bind:value={formFields[field.name]}
										placeholder={field.placeholder || ''}
									/>
								{:else if field.type === 'color'}
									<input id="field-{field.name}" type="color" bind:value={formFields[field.name]} />
								{:else if field.type === 'text'}
									<input
										id="field-{field.name}"
										type="text"
										bind:value={formFields[field.name]}
										placeholder={field.placeholder || ''}
									/>
								{:else if field.type === 'number'}
									<input
										id="field-{field.name}"
										type="number"
										bind:value={formFields[field.name]}
										placeholder={field.placeholder || ''}
										min={field.validation?.min}
										max={field.validation?.max}
									/>
								{:else if field.type === 'textarea'}
									<textarea
										id="field-{field.name}"
										bind:value={formFields[field.name]}
										placeholder={field.placeholder || ''}
										rows="3"
									></textarea>
								{:else if field.type === 'richtext'}
									<RichTextEditor
										label={field.label}
										bind:value={formFields[field.name]}
										placeholder={field.placeholder || 'Write the main content here...'}
										helpText={field.helpText || 'Compose in a full-page workspace with images, tables, links, and language-aware code blocks.'}
									/>
								{:else if field.type === 'boolean'}
									<label class="checkbox-label">
										<input
											id="field-{field.name}"
											type="checkbox"
											bind:checked={formFields[field.name]}
										/>
										<span>{field.helpText || 'Enable'}</span>
									</label>
								{:else if field.type === 'select'}
									<select id="field-{field.name}" bind:value={formFields[field.name]}>
										<option value="">Select...</option>
										{#each field.options || [] as opt}
											<option value={opt.value}>{opt.label}</option>
										{/each}
									</select>
								{:else if field.type === 'multiselect'}
									<div class="multiselect-group">
										{#each field.options || [] as opt}
											<label class="checkbox-label">
												<input
													type="checkbox"
													checked={formFields[field.name]?.includes(opt.value)}
													on:change={() => toggleMultiselectValue(field.name, opt.value)}
												/>
												<span>{opt.label}</span>
											</label>
										{/each}
									</div>
								{:else if field.type === 'date'}
									<input id="field-{field.name}" type="date" bind:value={formFields[field.name]} />
								{:else if field.type === 'datetime'}
									<input
										id="field-{field.name}"
										type="datetime-local"
										bind:value={formFields[field.name]}
									/>
								{:else if field.type === 'image'}
									<input
										id="field-{field.name}"
										type="url"
										bind:value={formFields[field.name]}
										placeholder={field.placeholder || 'https://example.com/image.jpg'}
									/>
								{:else if field.type === 'json'}
									<textarea
										id="field-{field.name}"
										bind:value={formFields[field.name]}
										placeholder={'{"key": "value"}'}
										rows="5"
										class="json-field"
									></textarea>
								{:else}
									<input
										id="field-{field.name}"
										type="text"
										bind:value={formFields[field.name]}
										placeholder={field.placeholder || ''}
									/>
								{/if}

								{#if field.helpText && field.type !== 'boolean' && field.type !== 'richtext'}
									<span class="field-help">{field.helpText}</span>
								{/if}
							</div>
						{/each}
					</div>
				{/if}

				<!-- Tags -->
				{#if contentType.settings?.hasTags && tags.length > 0}
					<div class="form-section">
						<h3>Tags</h3>
						<div class="tag-select">
							{#each tags as tag}
								<button
									class="tag-toggle"
									class:selected={formTagIds.includes(tag.id)}
									on:click={() => toggleTag(tag.id)}
									type="button"
								>
									{tag.name}
								</button>
							{/each}
						</div>
					</div>
				{/if}

				<!-- SEO Fields -->
				{#if contentType.settings?.hasSEO !== false}
					<div class="form-section">
						<button
							class="section-toggle"
							on:click={() => (showSeoFields = !showSeoFields)}
							type="button"
						>
							<svg
								width="16"
								height="16"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								style="transform: rotate({showSeoFields ? 90 : 0}deg); transition: transform 0.2s"
							>
								<polyline points="9 18 15 12 9 6" />
							</svg>
							SEO Settings
						</button>
						{#if showSeoFields}
							<div class="seo-fields">
								<div class="form-group">
									<label for="seo-title">SEO Title</label>
									<input
										id="seo-title"
										type="text"
										bind:value={formSeoTitle}
										placeholder="Page title for search engines"
									/>
								</div>
								<div class="form-group">
									<label for="seo-description">SEO Description</label>
									<textarea
										id="seo-description"
										bind:value={formSeoDescription}
										placeholder="Brief description for search engine results"
										rows="2"
									></textarea>
								</div>
								<div class="form-group">
									<label for="seo-image">SEO Image URL</label>
									<input
										id="seo-image"
										type="url"
										bind:value={formSeoImage}
										placeholder="https://example.com/og-image.jpg"
									/>
								</div>
							</div>
						{/if}
					</div>
				{/if}
			</div>
			<div class="modal-footer">
				<button class="btn btn-secondary" on:click={closeModals} disabled={isLoading}>
					Cancel
				</button>
				{#if showCreateModal}
					<button class="btn btn-primary" on:click={handleCreate} disabled={isLoading}>
						{isLoading ? 'Creating...' : 'Create'}
					</button>
				{:else}
					<button class="btn btn-primary" on:click={handleUpdate} disabled={isLoading}>
						{isLoading ? 'Saving...' : 'Save Changes'}
					</button>
				{/if}
			</div>
		</div>
	</Dialog>
{/if}

<!-- Delete Confirmation Modal -->
{#if showDeleteConfirm && deletingItem}
	<Dialog label="Confirm deletion" onClose={closeModals} closeOnBackdrop>
		<div class="modal modal-sm">
			<div class="modal-header">
				<h2>Delete {contentType.name.replace(/s$/, '')}</h2>
				<button class="btn-close" on:click={closeModals} aria-label="Close">&times;</button>
			</div>
			<div class="modal-body">
				<p>
					Are you sure you want to delete <strong>{deletingItem.title}</strong>? This action cannot
					be undone.
				</p>
				{#if errors.general}
					<div class="error-banner" role="alert"><SaveError message={errors.general} /></div>
				{/if}
			</div>
			<div class="modal-footer">
				<button class="btn btn-secondary" on:click={closeModals} disabled={isLoading}>Cancel</button
				>
				<button class="btn btn-danger" on:click={handleDelete} disabled={isLoading}>
					{isLoading ? 'Deleting...' : 'Delete'}
				</button>
			</div>
		</div>
	</Dialog>
{/if}

<style>
	/* Page Layout */
	.cms-manage {
		max-width: 1000px;
	}

	.page-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		margin-bottom: var(--spacing-xl);
		gap: var(--spacing-md);
	}

	.page-header-left {
		flex: 1;
	}

	.back-link {
		display: inline-flex;
		align-items: center;
		gap: var(--spacing-xs);
		color: var(--color-text-secondary);
		text-decoration: none;
		font-size: 0.8125rem;
		margin-bottom: var(--spacing-sm);
		transition: color var(--transition-fast);
	}

	.back-link:hover {
		color: var(--color-primary);
	}

	.page-header h1 {
		font-size: 1.75rem;
		font-weight: 700;
		color: var(--color-text);
		margin-bottom: var(--spacing-xs);
	}

	.page-description {
		color: var(--color-text-secondary);
		font-size: 0.875rem;
	}

	.page-header-actions {
		display: flex;
		gap: var(--spacing-sm);
		align-items: center;
		flex-shrink: 0;
		padding-top: var(--spacing-lg);
	}

	/* Tag Manager */
	.tag-manager {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--spacing-lg);
		margin-bottom: var(--spacing-lg);
	}

	.tag-manager h3 {
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--color-text);
		margin-bottom: var(--spacing-md);
	}

	.tag-create-row {
		display: flex;
		gap: var(--spacing-sm);
		margin-bottom: var(--spacing-md);
	}

	.tag-create-row input {
		flex: 1;
		padding: var(--spacing-xs) var(--spacing-sm);
		background: var(--color-background);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font-size: 0.875rem;
	}

	.tag-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-xs);
	}

	.tag-chip {
		display: inline-block;
		padding: 0.125rem var(--spacing-sm);
		background: var(--color-background);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		font-size: 0.75rem;
		color: var(--color-text-secondary);
	}

	.tag-empty {
		color: var(--color-text-secondary);
		font-size: 0.8125rem;
	}

	/* Filters */
	.filters-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--spacing-md);
		margin-bottom: var(--spacing-lg);
	}

	.filters-left {
		display: flex;
		gap: var(--spacing-sm);
		flex: 1;
	}

	.search-input {
		flex: 1;
		max-width: 320px;
		padding: var(--spacing-sm) var(--spacing-md);
		background: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font-size: 0.875rem;
	}

	.search-input:focus {
		border-color: var(--color-primary);
		outline: none;
	}

	.search-input::placeholder {
		color: var(--color-text-secondary);
	}

	.status-filter {
		padding: var(--spacing-sm) var(--spacing-md);
		background: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font-size: 0.875rem;
	}

	.items-count {
		color: var(--color-text-secondary);
		font-size: 0.8125rem;
		white-space: nowrap;
	}

	/* Empty State */
	.empty-state {
		text-align: center;
		padding: var(--spacing-2xl);
		border: 1px dashed var(--color-border);
		border-radius: var(--radius-lg);
		color: var(--color-text-secondary);
	}

	.empty-state svg {
		margin-bottom: var(--spacing-md);
		opacity: 0.4;
	}

	.empty-state h3 {
		font-size: 1.125rem;
		font-weight: 600;
		color: var(--color-text);
		margin-bottom: var(--spacing-sm);
	}

	.empty-state p {
		margin-bottom: var(--spacing-lg);
	}

	/* Items List */
	.page-error {
		margin-bottom: var(--spacing-lg);
	}

	.reorder-hint {
		margin-bottom: var(--spacing-md);
		font-size: 0.8125rem;
		color: var(--color-text-secondary);
	}

	.reorder-hint-muted {
		opacity: 0.85;
	}

	.items-list-wrap {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		background: var(--color-background);
	}

	.items-list-head {
		display: none;
		padding: var(--spacing-sm) var(--spacing-md);
		gap: var(--spacing-md);
		font-size: 0.75rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--color-text-secondary);
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-border);
	}

	.items-list-head-actions {
		text-align: right;
	}

	.items-list {
		padding: var(--spacing-sm);
	}

	.drop-slot {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 1rem;
		padding: 0;
		margin: 0;
		border: none;
		background: transparent;
		border-radius: var(--radius-sm);
		cursor: default;
	}

	.drop-slot::before {
		content: '';
		width: 100%;
		height: 2px;
		border-radius: 999px;
		background: transparent;
		transition: background-color var(--transition-fast), transform var(--transition-fast);
	}

	.drop-slot.active::before {
		background: var(--color-primary);
		transform: scaleY(1.5);
	}

	.drop-slot:disabled {
		cursor: not-allowed;
	}

	.drop-slot-label {
		position: absolute;
		padding: 0.125rem var(--spacing-xs);
		border-radius: var(--radius-sm);
		background: var(--color-background);
		color: var(--color-primary);
		font-size: 0.6875rem;
		font-weight: 600;
		opacity: 0;
		transform: translateY(-0.75rem);
		transition: opacity var(--transition-fast);
	}

	.drop-slot.active .drop-slot-label {
		opacity: 1;
	}

	.item-card {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--spacing-md);
		padding: var(--spacing-md);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		background: var(--color-background);
		transition: border-color var(--transition-fast), box-shadow var(--transition-fast), opacity var(--transition-fast);
	}

	.item-card + .drop-slot {
		margin-top: var(--spacing-xs);
	}

	.item-card.dragging {
		opacity: 0.45;
		border-color: var(--color-primary);
		box-shadow: var(--shadow-md);
	}

	.item-card.reorder-disabled .drag-handle {
		cursor: not-allowed;
		opacity: 0.55;
	}

	.item-main {
		display: flex;
		align-items: flex-start;
		gap: var(--spacing-sm);
	}

	.drag-handle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.25rem;
		height: 2.25rem;
		flex-shrink: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		color: var(--color-text-secondary);
		cursor: grab;
		touch-action: none;
	}

	.drag-handle:active {
		cursor: grabbing;
	}

	.item-primary {
		min-width: 0;
		flex: 1;
	}

	.item-title {
		display: block;
		font-weight: 500;
	}

	.item-title-link,
	.item-slug-link {
		text-decoration: none;
		transition:
			color var(--transition-fast),
			text-decoration-color var(--transition-fast);
	}

	.item-title-link {
		color: var(--color-text);
		text-decoration-color: transparent;
	}

	.item-title-link:hover,
	.item-title-link:focus-visible {
		color: var(--color-primary);
		text-decoration: underline;
	}

	.item-slug {
		display: block;
		font-size: 0.75rem;
		color: var(--color-text-secondary);
		margin-top: 0.125rem;
	}

	.item-slug-link:hover,
	.item-slug-link:focus-visible {
		color: var(--color-text);
		text-decoration: underline;
	}

	.item-visibility-note {
		display: inline-flex;
		margin-top: var(--spacing-xs);
		padding: 0.125rem var(--spacing-xs);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		font-size: 0.6875rem;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--color-text-secondary);
		background: var(--color-surface);
	}

	.td-date {
		white-space: nowrap;
		font-size: 0.8125rem;
		color: var(--color-text-secondary);
	}

	.item-meta {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--spacing-sm);
	}

	.item-meta-cell {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.1875rem;
		padding: var(--spacing-sm);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.item-meta-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--color-text-secondary);
	}

	.item-actions {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		gap: var(--spacing-xs);
	}

	@media (min-width: 760px) {
		.items-list-head {
			display: grid;
			grid-template-columns: minmax(0, 2.2fr) minmax(120px, 0.7fr) minmax(120px, 0.7fr) minmax(120px, 0.7fr) auto;
			align-items: center;
		}

		.item-card {
			grid-template-columns: minmax(0, 2.2fr) minmax(0, 2.1fr) auto;
			align-items: center;
		}

		.item-meta {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.item-meta-cell {
			background: transparent;
			padding: 0;
		}

		.item-actions {
			justify-content: flex-end;
		}
	}

	@media (max-width: 759px) {
		.page-header {
			flex-direction: column;
		}

		.page-header-actions,
		.filters-bar,
		.filters-left {
			width: 100%;
		}

		.filters-bar,
		.filters-left {
			flex-direction: column;
			align-items: stretch;
		}

		.search-input {
			max-width: none;
		}

		.item-meta {
			grid-template-columns: minmax(0, 1fr);
		}

		.item-actions {
			justify-content: flex-start;
		}
	}

	.status-badge {
		display: inline-block;
		padding: 0.125rem var(--spacing-sm);
		border-radius: var(--radius-sm);
		font-size: 0.75rem;
		font-weight: 500;
		text-transform: capitalize;
		color: var(--badge-color);
		background: color-mix(in srgb, var(--badge-color) 12%, transparent);
	}

	/* Pagination */
	.pagination {
		display: flex;
		gap: var(--spacing-xs);
		justify-content: center;
		margin-top: var(--spacing-lg);
	}

	.pagination-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border-radius: var(--radius-md);
		font-size: 0.875rem;
		text-decoration: none;
		color: var(--color-text);
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		transition: all 0.15s ease;
	}

	.pagination-btn:hover {
		border-color: var(--color-primary);
	}

	.pagination-btn.active {
		background: var(--color-primary);
		color: var(--color-background);
		border-color: var(--color-primary);
	}

	/* Buttons */
	.btn {
		display: inline-flex;
		align-items: center;
		gap: var(--spacing-xs);
		padding: var(--spacing-sm) var(--spacing-md);
		border-radius: var(--radius-md);
		font-size: 0.875rem;
		font-weight: 500;
		cursor: pointer;
		border: 1px solid transparent;
		transition: all 0.15s ease;
	}

	.btn:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.btn-primary {
		background: var(--color-primary);
		color: var(--color-background);
	}

	.btn-primary:hover:not(:disabled) {
		opacity: 0.9;
	}

	.btn-secondary {
		background: var(--color-surface);
		color: var(--color-text);
		border-color: var(--color-border);
	}

	.btn-secondary:hover:not(:disabled) {
		border-color: var(--color-primary);
	}

	.btn-danger {
		background: var(--color-error);
		color: var(--color-on-error);
	}

	.btn-danger:hover:not(:disabled) {
		opacity: 0.9;
	}

	.btn-sm {
		padding: var(--spacing-xs) var(--spacing-sm);
		font-size: 0.8125rem;
	}

	.btn-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border: none;
		background: transparent;
		color: var(--color-text-secondary);
		border-radius: var(--radius-sm);
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.btn-icon:hover {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.btn-icon-danger:hover {
		color: var(--color-error-text);
	}

	/* Modal */

	.modal {
		background: var(--color-background);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		width: 100%;
		max-width: 640px;
		box-shadow: var(--shadow-lg);
		margin-top: var(--spacing-xl);
	}

	.modal-sm {
		max-width: 440px;
	}

	.modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: var(--spacing-lg);
		border-bottom: 1px solid var(--color-border);
	}

	.modal-header h2 {
		font-size: 1.125rem;
		font-weight: 600;
		color: var(--color-text);
	}

	.btn-close {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border: none;
		background: transparent;
		color: var(--color-text-secondary);
		font-size: 1.25rem;
		cursor: pointer;
		border-radius: var(--radius-sm);
	}

	.btn-close:hover {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.modal-body {
		padding: var(--spacing-lg);
		max-height: 60vh;
		overflow-y: auto;
	}

	.modal-footer {
		display: flex;
		justify-content: flex-end;
		gap: var(--spacing-sm);
		padding: var(--spacing-lg);
		border-top: 1px solid var(--color-border);
	}

	/* Forms */
	.form-group {
		margin-bottom: var(--spacing-md);
	}

	.form-group label {
		display: block;
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--color-text);
		margin-bottom: var(--spacing-xs);
	}

	.form-group input[type='text'],
	.form-group input[type='url'],
	.form-group input[type='email'],
	.form-group input[type='number'],
	.form-group input[type='date'],
	.form-group input[type='datetime-local'],
	.form-group textarea,
	.form-group select {
		width: 100%;
		padding: var(--spacing-sm) var(--spacing-md);
		background: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font-size: 0.875rem;
		font-family: inherit;
	}

	.form-group input:focus,
	.form-group textarea:focus,
	.form-group select:focus {
		border-color: var(--color-primary);
		outline: none;
	}

	.form-group input.error {
		border-color: var(--color-error);
	}

	.form-group input::placeholder,
	.form-group textarea::placeholder {
		color: var(--color-text-secondary);
	}

	.form-group input[type='color'] {
		width: 48px;
		height: 36px;
		padding: 2px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		cursor: pointer;
	}

	.json-field {
		font-family: 'Courier New', monospace;
		font-size: 0.8125rem;
	}

	.field-help {
		display: block;
		font-size: 0.75rem;
		color: var(--color-text-secondary);
		margin-top: 0.25rem;
	}

	.required {
		color: var(--color-error-text);
	}

	.error-message {
		display: block;
		font-size: 0.75rem;
		color: var(--color-error-text);
		margin-top: 0.25rem;
	}

	.error-banner {
		background: color-mix(in srgb, var(--color-error) 10%, var(--color-surface));
		border: 1px solid var(--color-error);
		color: var(--color-error-text);
		padding: var(--spacing-sm) var(--spacing-md);
		border-radius: var(--radius-md);
		font-size: 0.875rem;
		margin-bottom: var(--spacing-md);
	}

	.form-section {
		margin-top: var(--spacing-lg);
		padding-top: var(--spacing-lg);
		border-top: 1px solid var(--color-border);
	}

	.form-section h3 {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--color-text);
		margin-bottom: var(--spacing-md);
	}

	.section-toggle {
		display: flex;
		align-items: center;
		gap: var(--spacing-sm);
		background: none;
		border: none;
		padding: 0;
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--color-text);
		cursor: pointer;
		margin-bottom: var(--spacing-md);
	}

	.section-toggle:hover {
		color: var(--color-primary);
	}

	.seo-fields {
		padding-left: var(--spacing-md);
	}

	.checkbox-label {
		display: inline-flex;
		align-items: center;
		gap: var(--spacing-sm);
		font-size: 0.875rem;
		color: var(--color-text);
		cursor: pointer;
	}

	.checkbox-label input[type='checkbox'] {
		width: 16px;
		height: 16px;
		accent-color: var(--color-primary);
	}

	.multiselect-group {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
	}

	/* Tag Selection */
	.tag-select {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-xs);
	}

	.tag-toggle {
		padding: 0.25rem var(--spacing-sm);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text-secondary);
		font-size: 0.8125rem;
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.tag-toggle:hover {
		border-color: var(--color-primary);
	}

	.tag-toggle.selected {
		background: var(--color-primary);
		color: var(--color-background);
		border-color: var(--color-primary);
	}

	/* Responsive */
	@media (max-width: 768px) {
		.page-header {
			flex-direction: column;
		}

		.page-header-actions {
			padding-top: 0;
		}

		.filters-bar {
			flex-direction: column;
			align-items: stretch;
		}

		.filters-left {
			flex-direction: column;
		}

		.search-input {
			max-width: none;
		}

		.modal {
			margin-top: var(--spacing-md);
		}

		.modal-body {
			max-height: 70vh;
		}
	}
</style>
