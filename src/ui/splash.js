/**
 * splash.js
 *
 * The very first screen (design doc, section 17; roadmap Fase 1A.6-1A.8):
 * decides between resuming the saved hero ("Continue") or creating one
 * ("New Game"), and hosts How to play / Credits / Delete save. Owns
 * nothing about the dungeon itself — once a hero is chosen it hands
 * back to main.js via the `onStart(save)` callback and gets out of the
 * way; main.js/Input/Modal only start wiring the actual game after that.
 *
 * SCOPE NOTE: per the save-repository.js file header, today's save only
 * has a hero (name/level/XP/skills), not an in-progress floor. So
 * "Continue" here resumes the character, not the exact map/position —
 * the full "pick up exactly where you left off" behavior (roadmap
 * Appendix G test 12) arrives with Fase 2/8's serializable run state.
 * The copy below is written to stay true to that (no false promises).
 *
 * Reuses the .modal-backdrop/.modal-panel/.modal-btn shell (style.css)
 * for its secondary popups (confirm dialogs, How to play, Credits) —
 * those classes are generic/unscoped, not tied to ui/modal.js's own
 * #modal-root, so sharing them here doesn't couple the two modules.
 */

window.Game = window.Game || {};

(function () {
  let rootEl = null;
  let ctx = null; // { appRoot, loadSave, saveSave, deleteAll, defaultHero, onStart }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach((k) => {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach((c) => c && node.appendChild(c));
    return node;
  }

  /** A dismissable popup on top of the splash, in the shared modal shell. bodyEl: DOM node. buttons: [{label, primary, onClick}]. */
  function openPopup(titleText, bodyEl, buttons) {
    const closeBtn = el('button', { class: 'modal-close-x', text: '\u00D7' });
    const panel = el('div', { class: 'modal-panel' }, [
      el('div', { class: 'modal-header' }, [el('div', { class: 'modal-title', text: titleText }), closeBtn]),
      el('div', { class: 'modal-body' }, [bodyEl]),
    ]);
    if (buttons && buttons.length) {
      const footer = el('div', { class: 'modal-footer' });
      buttons.forEach((btn) => {
        const b = el('button', { class: 'modal-btn' + (btn.primary ? ' primary' : ''), text: btn.label });
        b.addEventListener('click', () => { closePopup(); if (btn.onClick) btn.onClick(); });
        footer.appendChild(b);
      });
      panel.appendChild(footer);
    }
    const backdrop = el('div', { class: 'modal-backdrop', id: 'splash-popup-backdrop' }, [panel]);
    closeBtn.addEventListener('click', closePopup);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closePopup(); });
    document.body.appendChild(backdrop);
  }

  function closePopup() {
    const backdrop = document.getElementById('splash-popup-backdrop');
    if (backdrop) backdrop.remove();
  }

  function logoNode() {
    return el('div', { class: 'splash-logo', html: window.Game.iconSvg('GiDungeonGate', 72) });
  }

  function openCredits() {
    const body = el('div', { class: 'splash-credits-text' }, [
      el('p', { text: 'Icons by game-icons.net contributors (including Lorc, Delapouite and others), used under the Creative Commons Attribution 3.0 license (CC BY 3.0).' }),
      el('p', {}, [
        el('a', { href: 'https://game-icons.net', target: '_blank', rel: 'noopener', text: 'game-icons.net' }),
        document.createTextNode(' — full list of authors. '),
        el('a', { href: 'https://creativecommons.org/licenses/by/3.0/', target: '_blank', rel: 'noopener', text: 'License text (CC BY 3.0)' }),
        document.createTextNode('.'),
      ]),
      el('p', { text: 'Icons are recolored for use in this game.' }),
      el('p', { text: 'Fonts: Cinzel (SIL Open Font License) and Roboto (Apache License 2.0), from Google Fonts.' }),
    ]);
    openPopup('Credits', body, [{ label: 'Close' }]);
  }

  function openHowToPlay() {
    // Kept strictly accurate to what the prototype actually does today
    // (single-tap move, no path preview/confirm yet — that's Fase 2;
    // no floors/stairs yet — that's Fase 3). Update this alongside
    // whichever phase changes the underlying interaction.
    const body = el('div', { class: 'splash-howto-text' }, [
      el('p', { text: 'Tap a highlighted cell to walk there.' }),
      el('p', { text: 'Tap an enemy to Attack or view Info. Tap yourself to check your Character sheet, Equip gear, or drink a Potion.' }),
      el('p', { text: 'Each turn gives you 6 seconds of actions — moving and attacking both cost time. Press End Turn to pass the rest.' }),
      el('p', { text: 'Dying doesn\u2019t end your game: you wake up again with your level and XP kept, gear and gold reset.' }),
    ]);
    openPopup('How to play', body, [{ label: 'Close' }]);
  }

  function confirmNewGame(onConfirm) {
    const body = el('div', {}, [
      el('p', { text: 'This will discard your current game \u2014 level, equipment and dungeon progress will be lost. Continue?' }),
    ]);
    openPopup('Start a new game?', body, [
      { label: 'Cancel' },
      { label: 'Start over', primary: true, onClick: onConfirm },
    ]);
  }

  function confirmDeleteSave(onConfirm) {
    const body = el('div', {}, [
      el('p', { text: 'This permanently erases your saved hero. This cannot be undone.' }),
    ]);
    openPopup('Delete save?', body, [
      { label: 'Cancel' },
      { label: 'Delete', primary: true, onClick: onConfirm },
    ]);
  }

  /** name field + New Game button, shared by the "no save" state and by "New Game" after a confirmed wipe. */
  function nameEntryBlock(onCreate) {
    const input = el('input', {
      id: 'splash-hero-name', class: 'splash-name-input',
      type: 'text', maxlength: '24', placeholder: 'Wanderer', autocomplete: 'off',
    });
    const startBtn = el('button', { class: 'splash-btn primary', text: 'New Game' });
    startBtn.addEventListener('click', () => onCreate(input.value));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') onCreate(input.value); });
    return el('div', { class: 'splash-name-block' }, [
      el('label', { class: 'splash-name-label', for: 'splash-hero-name', text: 'What is your hero\u2019s name?' }),
      input,
      startBtn,
    ]);
  }

  function createAndStart(rawName) {
    const save = { hero: ctx.defaultHero(rawName), dungeon: null };
    ctx.saveSave(save)
      .then((envelope) => beginWith(envelope))
      .catch((e) => {
        console.warn('Could not save the new hero — starting unsaved.', e);
        beginWith(save);
      });
  }

  /** `save`: `{ hero, dungeon }` — the new hero, or what Continue found in the save. */
  function beginWith(save) {
    rootEl.innerHTML = '';
    rootEl.classList.add('hidden');
    ctx.appRoot.style.display = '';
    ctx.onStart(save);
  }

  function renderLanding(save) {
    rootEl.innerHTML = '';

    const links = el('div', { class: 'splash-links' }, [
      (() => { const b = el('button', { class: 'splash-link-btn', text: 'How to play' }); b.addEventListener('click', openHowToPlay); return b; })(),
      (() => { const b = el('button', { class: 'splash-link-btn', text: 'Credits' }); b.addEventListener('click', openCredits); return b; })(),
    ]);

    const card = el('div', { class: 'splash-card' }, [
      logoNode(),
      el('h1', { class: 'splash-title', text: 'HEX DUNGEON' }),
      el('p', { class: 'splash-subtitle', text: 'Descend. Survive. Grow stronger.' }),
    ]);

    if (!save) {
      card.appendChild(el('p', { class: 'splash-flavor', text: 'Every hero begins somewhere.' }));
      card.appendChild(nameEntryBlock(createAndStart));
      card.appendChild(el('p', { class: 'splash-note', text: 'Your progress is saved locally in this browser.' }));
    } else {
      const hero = save.hero;
      card.appendChild(el('div', { class: 'splash-hero-summary' }, [
        el('div', { class: 'splash-hero-name', text: hero.name }),
        el('div', { class: 'splash-hero-level', text: `Level ${hero.level} \u00B7 ${hero.xp} XP` }),
      ]));

      const continueBtn = el('button', { class: 'splash-btn primary', text: 'Continue' });
      continueBtn.addEventListener('click', () => beginWith(save));

      const newGameBtn = el('button', { class: 'splash-btn', text: 'New Game' });
      newGameBtn.addEventListener('click', () => {
        confirmNewGame(() => {
          ctx.deleteAll()
            .catch((e) => console.warn('Could not clear the previous save.', e))
            .then(() => renderLanding(null));
        });
      });

      card.appendChild(continueBtn);
      card.appendChild(newGameBtn);

      const deleteBtn = el('button', { class: 'splash-link-btn splash-delete-btn', text: 'Delete save' });
      deleteBtn.addEventListener('click', () => {
        confirmDeleteSave(() => {
          ctx.deleteAll()
            .catch((e) => console.warn('Could not delete the save.', e))
            .then(() => renderLanding(null));
        });
      });
      card.appendChild(deleteBtn);
    }

    card.appendChild(links);
    rootEl.appendChild(card);
  }

  /**
   * `context`: { appRoot, loadSave, saveSave, deleteAll, defaultHero, onStart }
   * — loadSave/saveSave/deleteAll/defaultHero are SaveRepository's own
   * functions, passed in rather than read off window.Game.SaveRepository
   * directly, so this module only ever touches persistence through the
   * shape main.js hands it (same indirection style as ui/modal.js's
   * controller callbacks).
   */
  function show(rootElement, context) {
    rootEl = rootElement;
    ctx = context;
    ctx.appRoot.style.display = 'none';
    rootEl.classList.remove('hidden');

    ctx.loadSave().then((save) => renderLanding(save));
  }

  window.Game.Splash = { show };
})();
