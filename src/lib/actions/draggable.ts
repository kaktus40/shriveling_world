/** Options controlling the draggable panel action. */
export type DraggableOptions = {
	readonly handleSelector?: string;
};

const DEFAULT_HANDLE_SELECTOR = '[data-drag-handle]';

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

export function draggablePanel(node: HTMLElement, options: DraggableOptions = {}) {
	const handleSelector = options.handleSelector ?? DEFAULT_HANDLE_SELECTOR;
	let handle = node.querySelector(handleSelector) as HTMLElement | null;
	let pointerId: number | null = null;
	let startX = 0;
	let startY = 0;
	let originLeft = 0;
	let originTop = 0;

	function ensurePosition(): void {
		const computed = window.getComputedStyle(node);
		if (computed.position !== 'fixed') {
			node.style.position = 'fixed';
		}
		if (!node.style.left || !node.style.top) {
			const rect = node.getBoundingClientRect();
			node.style.left = `${rect.left}px`;
			node.style.top = `${rect.top}px`;
		}
	}

	function onPointerDown(event: PointerEvent): void {
		if (event.button !== 0 || pointerId !== null) {
			return;
		}
		const target = event.target as Element | null;
		if (target?.closest('[data-panel-close]')) {
			return;
		}
		const currentHandle = handle ?? (node.querySelector(handleSelector) as HTMLElement | null);
		if (currentHandle && !currentHandle.contains(target)) {
			return;
		}

		ensurePosition();
		pointerId = event.pointerId;
		const rect = node.getBoundingClientRect();
		startX = event.clientX;
		startY = event.clientY;
		originLeft = rect.left;
		originTop = rect.top;
		node.setPointerCapture(pointerId);
		node.classList.add('is-dragging');
		event.preventDefault();
	}

	function onPointerMove(event: PointerEvent): void {
		if (pointerId !== event.pointerId) {
			return;
		}
		const nextLeft = originLeft + (event.clientX - startX);
		const nextTop = originTop + (event.clientY - startY);
		const maxLeft = Math.max(0, window.innerWidth - node.offsetWidth);
		const maxTop = Math.max(0, window.innerHeight - node.offsetHeight);
		node.style.left = `${clamp(nextLeft, 0, maxLeft)}px`;
		node.style.top = `${clamp(nextTop, 0, maxTop)}px`;
	}

	function onPointerUp(event: PointerEvent): void {
		if (pointerId !== event.pointerId) {
			return;
		}
		try {
			node.releasePointerCapture(pointerId);
		} catch {}
		pointerId = null;
		node.classList.remove('is-dragging');
	}

	function attach(): void {
		handle?.removeEventListener('pointerdown', onPointerDown);
		handle = node.querySelector(handleSelector) as HTMLElement | null;
		handle?.addEventListener('pointerdown', onPointerDown);
		node.addEventListener('pointermove', onPointerMove);
		node.addEventListener('pointerup', onPointerUp);
		node.addEventListener('pointercancel', onPointerUp);
	}

	function detach(): void {
		handle?.removeEventListener('pointerdown', onPointerDown);
		node.removeEventListener('pointermove', onPointerMove);
		node.removeEventListener('pointerup', onPointerUp);
		node.removeEventListener('pointercancel', onPointerUp);
	}

	attach();

	return {
		update(nextOptions: DraggableOptions) {
			detach();
			options = nextOptions;
			handle = node.querySelector(options.handleSelector ?? DEFAULT_HANDLE_SELECTOR) as HTMLElement | null;
			attach();
		},
		destroy() {
			detach();
		},
	};
}
