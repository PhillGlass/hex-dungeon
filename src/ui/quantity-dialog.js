/**
 * quantity-dialog.js
 *
 * "How many?": the view that takes the place of the Equip screen's content when a pile of more than one unit is moved, dropped or put away (design-doc §10). A
 * slider with a horizontal rail: dragged left it lowers the number, right it raises it; it starts all the way to the right (the whole pile). With a single
 * unit there is nothing to ask and the answer is 1 at once. It only asks: what to do with the number is the caller's business.
 * Depends on: ui/modal.js (`el`).
 */

window.Game = window.Game || {};

(function () {
  /**
   * `max`: how many there are. `onConfirm(quantity)` is called with the chosen number (1..max). `title`: what is being done ("Put in quick slot"),
   * `subtitle`: of what ("Health Potion"). `show(view)` puts the view on the screen of the caller and `back()` takes it away: Cancel goes back and does nothing.
   * Optional: `confirmLabel` (default «Confirm»), `start` (the number it starts at, default `max`), `summary(quantity)`: a node under the scale, made again at
   * every change (a shop: the gold and the weight of that many, design-doc §5 «Negozi»).
   */
  function ask({ title, subtitle, max, onConfirm, show, back, confirmLabel, start, summary }) {
    if (max <= 1) { onConfirm(1); return; }
    const { el } = window.Game.Modal;
    const first = Math.max(1, Math.min(max, start || max));
    const readout = el('span', { class: 'quantity-readout', text: `${first} / ${max}` });
    const slider = el('input', { class: 'quantity-slider', type: 'range', min: '1', max: String(max), step: '1', value: String(first), 'aria-label': 'Quantity' });
    const extra = el('div', { class: 'quantity-summary' });
    const sync = () => {
      slider.style.setProperty('--fill', ((slider.value - 1) / (max - 1)) * 100 + '%');
      readout.textContent = `${slider.value} / ${max}`;
      if (summary) { extra.innerHTML = ''; extra.appendChild(summary(Number(slider.value))); }
    };
    slider.addEventListener('input', sync);
    sync();
    const body = el('div', { class: 'quantity-dialog' }, [
      el('div', { class: 'quantity-subtitle', text: subtitle }),
      slider,
      el('div', { class: 'quantity-scale' }, [el('span', { text: '1' }), readout, el('span', { text: String(max) })]),
      summary ? extra : null,
    ]);
    show({ title, body, footer: [
      { label: 'Cancel', onClick: back },
      { label: confirmLabel || 'Confirm', primary: true, onClick: () => { const q = Number(slider.value); back(); onConfirm(q); } },
    ] });
  }

  window.Game.QuantityDialog = { ask };
})();
