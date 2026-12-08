/**
 * A polite screen-reader live region for short in-play words (Phase 15: the
 * advanced drills' "Tell" and outcome words). One hidden node, made on first
 * use; nothing is rendered by React, so play doesn't re-render for it.
 */
let node: HTMLElement | null = null;
let flip = false;

export function announce(text: string) {
  if (typeof document === 'undefined') return;
  if (!node) {
    node = document.createElement('div');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('data-testid', 'sr-live');
    node.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0';
    document.body.appendChild(node);
  }
  // A trailing no-break space alternates so the same word twice is still announced.
  flip = !flip;
  node.textContent = flip ? text : `${text} `;
}
