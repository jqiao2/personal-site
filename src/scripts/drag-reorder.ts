// Drag to reorder the children of a list, used by /films/lists and /films/lists/[id].
//
// Items move as the drag passes over them, so the drop lands where the gap already
// is. Alt+arrow on a focused item does the same from the keyboard, which can't drag.

/**
 * `selector` matches the draggable items, direct children of `container`.
 * `onChange` runs once per finished move, and only when the order really changed.
 */
export function dragReorder(container: HTMLElement, selector: string, onChange: () => void): void {
	const items = () => [...container.querySelectorAll<HTMLElement>(selector)];

	const itemOf = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>(selector) : null);

	let dragging: HTMLElement | null = null;
	let before: HTMLElement[] = [];

	container.addEventListener('dragstart', (e) => {
		const item = itemOf(e);

		if (!item || !e.dataTransfer) return;
		dragging = item;
		before = items();
		e.dataTransfer.effectAllowed = 'move';
		// Firefox won't start a drag that carries no data.
		e.dataTransfer.setData('text/plain', '');
		item.classList.add('is-dragging');
	});

	container.addEventListener('dragover', (e) => {
		if (!dragging) return;
		e.preventDefault();
		const over = itemOf(e);

		if (!over || over === dragging) return;

		if (dragging.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING) over.after(dragging);
		else over.before(dragging);
	});

	container.addEventListener('drop', (e) => {
		if (dragging) e.preventDefault();
	});

	container.addEventListener('dragend', () => {
		if (!dragging) return;
		dragging.classList.remove('is-dragging');
		dragging = null;

		if (items().some((item, i) => item !== before[i])) onChange();
	});

	container.addEventListener('keydown', (e) => {
		const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';

		if (!e.altKey || !(back || e.key === 'ArrowDown' || e.key === 'ArrowRight')) return;
		const item = itemOf(e);

		if (!item) return;
		// Alt+Left is also the browser's Back.
		e.preventDefault();
		const neighbor = back ? item.previousElementSibling : item.nextElementSibling;

		if (!neighbor) return;
		const focused = document.activeElement;

		if (back) neighbor.before(item);
		else neighbor.after(item);

		// Moving a node drops its focus.
		if (focused instanceof HTMLElement) focused.focus();
		onChange();
	});
}
