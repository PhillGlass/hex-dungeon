/**
 * sheet.js
 *
 * The panels of the navigation bar (design-doc §10, "Barra di navigazione"): Equip, Char, and later Ability and Journey. A panel is a SHEET that rises from
 * just above the tab bar (the bar itself is never dimmed: its active tab is lit and the others at half opacity) up to a maximum height, over the dimmed game.
 * It holds a STACK OF VIEWS: the main view of the tab and, over it, sub-views (an item's card, a quantity, a hand to choose, a comparison) that REPLACE what
 * is shown instead of opening a window over it; the cross of a sub-view, and its Cancel, go back to the previous view (with its tab, filter and scroll as
 * they were) without closing the panel; the cross of the main view closes it, and so does a tap on the dimmed game outside it or on the active tab; tapping another tab swaps the
 * content in place. It rises from under the tab bar and goes back down under it when it closes (the sheet area ends where the bar begins and clips what moves below it).
 *
 * A STATION is a screen opened from the map rather than from the bar (a shop, the stash: design-doc §5 «Negozi»): no tab is lit; the panels of the bar
 * open over it and, when they close, the station comes back (drawn again); only its own cross closes it, never a tap outside. `close({ all: true })`
 * (a centred window, the splash) closes everything.
 * A view is `{ title: string | Node, body: Node, footer?: [{ label, primary, disabled, extra?: Node, onClick }] }`. The sheet owns no game state and never changes it: the modules
 * that fill it (equip-panel.js, char-panel.js) do, through the controller of main.js. The centred windows (loot, the report of a death, the enemy sheet)
 * are not sheets: they stay in ui/modal.js.
 * Depends on: ui/modal.js (`Modal.el`, to build nodes; a centred window closes the sheet and the other way round), data/rules-data.js (`ui.sheetAnimationMs`).
 */

window.Game = window.Game || {};

(function () {
  const TAB_BUTTONS = { equip: 'tab-equip', ability: 'tab-ability', char: 'tab-char', journey: 'tab-journey' };
  let root = null;
  let tabBar = null;
  let panel = null; // the open sheet's element, null when closed
  let header = null;
  let body = null;
  let activeTab = null;
  let views = []; // the main view first, then the sub-views: [{ title, body, footer, scroll }]
  let leavingTimer = null; // the panel that is closing is still on the screen until this fires
  let station = null; // { key, build }: the screen opened from the map that the panels of the bar leave under them, or null

  const el = (tag, attrs, children) => window.Game.Modal.el(tag, attrs, children);

  function init(rootElement, tabBarElement) {
    root = rootElement;
    tabBar = tabBarElement;
    root.addEventListener('click', (event) => { if (event.target === root && !(station && activeTab === null)) close(); }); // a tap outside the panel, on the dimmed game (never on a station)
    window.addEventListener('resize', () => { if (panel) measureTabBar(); });
  }

  const isOpen = () => panel !== null;
  const current = () => activeTab;
  const depth = () => Math.max(0, views.length - 1);

  /** The sheet ends where the tab bar begins, whatever height that has on this screen. */
  function measureTabBar() {
    root.style.setProperty('--tab-bar-h', tabBar.offsetHeight + 'px');
  }

  function setActiveTab(tab) {
    activeTab = tab;
    tabBar.classList.toggle('sheet-open', tab !== null);
    Object.keys(TAB_BUTTONS).forEach((id) => {
      const button = document.getElementById(TAB_BUTTONS[id]);
      if (button) button.classList.toggle('active', id === tab);
    });
  }

  function build_() {
    const closeButton = el('button', { class: 'modal-close-x', text: '\u00D7' });
    closeButton.addEventListener('click', () => (views.length > 1 ? pop() : close()));
    header = el('div', { class: 'modal-header' }, [el('div'), closeButton]);
    body = el('div', { class: 'modal-body' });
    panel = el('div', { class: 'modal-panel sheet-panel' }, [header, body]);
    root.innerHTML = '';
    root.appendChild(panel);
  }

  /** Draws the view on top of the stack: its title, its body (at the scroll it had) and its footer, if it has one. */
  function show() {
    const view = views[views.length - 1];
    header.replaceChild(typeof view.title === 'string' ? el('div', { class: 'modal-title', text: view.title }) : view.title, header.firstChild);
    body.innerHTML = '';
    body.appendChild(view.body);
    body.scrollTop = view.scroll || 0;
    const old = panel.querySelector('.modal-footer');
    if (old) old.remove();
    if (view.footer && view.footer.length) {
      panel.appendChild(el('div', { class: 'modal-footer' }, view.footer.map((button) => {
        const node = el('button', { class: 'modal-btn' + (button.primary ? ' primary' : '') + (button.disabled ? ' off' : ''), text: button.label });
        if (button.extra) node.appendChild(button.extra);
        if (button.disabled) node.disabled = true;
        else node.addEventListener('click', button.onClick);
        return node;
      })));
    }
  }

  const rememberScroll = () => { if (views.length > 0) views[views.length - 1].scroll = body.scrollTop; };

  /**
   * Opens the panel of `tab` with `view` as its main view. Closed: it rises. Open on another tab: the content is swapped in place (no sub-view stays).
   * Open on the same tab: the main view is drawn again in place, keeping its scroll (what the panels do after a change).
   */
  function open(tab, view) {
    const { Modal } = window.Game;
    if (root.classList.contains('leaving')) finishClose(); // a panel still going down gives way at once
    if (Modal.isOpen()) Modal.closeAll();
    if (!panel) {
      views = [view];
      build_();
      setActiveTab(tab);
      root.classList.remove('hidden');
      measureTabBar();
      const duration = window.Game.Rules.ui.sheetAnimationMs + 'ms';
      panel.style.animationDuration = duration;
      root.style.animationDuration = duration;
      panel.classList.add('opening');
      root.classList.add('entering');
      show();
      return;
    }
    if (tab !== activeTab) {
      views = [view];
      setActiveTab(tab);
      show();
      return;
    }
    popToBase();
    redraw(tab, view);
  }

  /** Draws the main view of `tab` again (new content, same place). With a sub-view on top, only what will be shown when it goes back changes. */
  function redraw(tab, view) {
    if (!panel || tab !== activeTab) return;
    if (views.length === 1) rememberScroll();
    view.scroll = views[0].scroll;
    views[0] = view;
    if (views.length === 1) show();
  }

  /** A sub-view over the current one: it replaces what is shown, and the cross or Cancel of it go back. */
  function push(view) {
    if (!panel) return;
    rememberScroll();
    views.push(view);
    show();
  }

  /**
   * Opens a STATION (`key`: 'shop', 'stash'; `build()`: its main view, made anew each time it is shown): it rises like a panel, with no tab lit; it replaces
   * whatever was open.
   */
  function openStation(key, build) {
    const { Modal } = window.Game;
    if (root.classList.contains('leaving')) finishClose();
    if (Modal.isOpen()) Modal.closeAll();
    station = { key, build };
    if (!panel) {
      views = [build()];
      build_();
      setActiveTab(null);
      root.classList.remove('hidden');
      measureTabBar();
      const duration = window.Game.Rules.ui.sheetAnimationMs + 'ms';
      panel.style.animationDuration = duration;
      root.style.animationDuration = duration;
      panel.classList.add('opening');
      root.classList.add('entering');
      show();
      return;
    }
    views = [build()];
    setActiveTab(null);
    show();
  }

  /** The station `key` is open (shown, or under a panel of the bar). */
  const stationOpen = (key) => !!station && (!key || station.key === key);
  /** The station is what is shown (no panel of the bar over it). */
  const stationShown = (key) => stationOpen(key) && !!panel && activeTab === null;

  /** Draws the station again with what changed, if it is the one shown (its sub-views go: what every command leaves behind). */
  function redrawStation() {
    if (!stationShown()) return;
    const scroll = views.length === 1 ? body.scrollTop : views[0].scroll;
    views = [station.build()];
    views[0].scroll = scroll;
    show();
  }

  /** Back to the previous view (the main view closes nothing). */
  function pop() {
    if (!panel || views.length < 2) return;
    views.pop();
    show();
  }

  /** Back to the main view, whatever the depth: what every command leaves behind. */
  function popToBase() {
    if (!panel || views.length < 2) return;
    views.length = 1;
    show();
  }

  /** The panel that was closing is gone for good: the area is hidden and empty. */
  function finishClose() {
    clearTimeout(leavingTimer);
    leavingTimer = null;
    root.innerHTML = '';
    root.classList.add('hidden');
    root.classList.remove('leaving', 'entering');
  }

  /**
   * Closes the panel: it goes down under the tab bar (the movement opposite to the one it rose with) while the dimming fades; the tabs return to normal at once.
   * `instant`: no movement (another window takes its place). With the animations switched off (the tests) it is instant too.
   */
  function close(options) {
    if (!panel) return;
    if (station && activeTab !== null && !(options && options.all)) { // a panel of the bar over a station: the station comes back
      views = [station.build()];
      setActiveTab(null);
      show();
      return;
    }
    station = null;
    const leaving = panel;
    panel = null;
    header = null;
    body = null;
    views = [];
    setActiveTab(null);
    if ((options && options.instant) || getComputedStyle(leaving).animationName === 'none') { finishClose(); return; }
    leaving.classList.add('closing');
    root.classList.add('leaving');
    leavingTimer = setTimeout(finishClose, window.Game.Rules.ui.sheetAnimationMs + 30);
  }

  window.Game.Sheet = { init, isOpen, current, depth, open, redraw, push, pop, popToBase, close, openStation, stationOpen, stationShown, redrawStation };
})();
