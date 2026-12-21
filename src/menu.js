const SUBVIEWS = new Set(['help', 'settings']);

export class Menu {
  constructor(root, handlers) {
    this.root = root;
    this.views = [...root.querySelectorAll('[data-view]')];
    this.stack = [];
    root.addEventListener('click', (e) => {
      const button = e.target.closest('[data-action]');
      if (!button) return;
      const action = button.dataset.action;
      if (action === 'back') this.back();
      else if (SUBVIEWS.has(action)) this.push(action);
      else handlers[action]?.();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.repeat || root.inert || e.target !== document.body) return;
      if (this.view === 'main') handlers.start();
      if (this.view === 'pause') handlers.resume();
    });
    this.#render();
  }

  get open() {
    return this.stack.length > 0;
  }

  get view() {
    return this.stack[this.stack.length - 1] ?? null;
  }

  show(view) {
    this.stack = [view];
    this.#render();
  }

  push(view) {
    this.stack.push(view);
    this.#render();
  }

  back() {
    if (this.stack.length < 2) return false;
    const previous = this.stack.pop();
    this.#render();
    this.root.querySelector(`[data-view="${this.view}"] [data-action="${previous}"]`)?.focus();
    return true;
  }

  close() {
    this.stack = [];
    this.#render();
  }

  #render() {
    this.root.scrollTop = 0;
    this.root.classList.toggle('hidden', !this.open);
    this.root.dataset.view = this.view ?? '';
    for (const view of this.views) view.hidden = view.dataset.view !== this.view;
  }
}
