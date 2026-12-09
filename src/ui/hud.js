/**
 * hud.js
 *
 * Updates the on-screen HUD (HP/Mana bars, remaining turn budget,
 * combat log) and the enemy radial action menu. Reads DOM elements by
 * id, set up once in index.html. The log is drawn from `run.log` (written by
 * the engines, engine/event-log.js): this module only displays it.
 */

window.Game = window.Game || {};

(function () {
  function createHud() {
    // Tab bar icons: the markup only names the icon (data-icon), the
    // SVG itself comes from the shared icon set (ui/icons.js).
    document.querySelectorAll('.tab-button[data-icon]').forEach((btn) => {
      btn.insertAdjacentHTML('afterbegin', window.Game.iconSvg(btn.dataset.icon, 30));
    });

    return {
      hpBar: document.getElementById('hud-hp-fill'),
      hpLabel: document.getElementById('hud-hp-label'),
      manaBar: document.getElementById('hud-mana-fill'),
      manaHeld: document.getElementById('hud-mana-held'),
      manaLabel: document.getElementById('hud-mana-label'),
      xpBar: document.getElementById('hud-xp-fill'),
      xpLabel: document.getElementById('hud-xp-label'),
      secondsLabel: document.getElementById('hud-seconds-label'),
      phaseLabel: document.getElementById('hud-phase-label'),
      characterName: document.getElementById('hud-character-name'),
      characterLevel: document.getElementById('hud-character-level'),
      // One fill div per time segment (see index.html) — their count is
      // tied to TurnEngine.TURN_BUDGET_SECONDS, not derived from it, so
      // if the budget ever changes the markup must be updated to match.
      timeSegmentFills: Array.from(document.querySelectorAll('.time-segment-fill')),
      statsRow: document.querySelector('.stats-row'),
      endTurnButton: document.getElementById('end-turn-button'),
      log: document.getElementById('hud-log'),
      toast: document.getElementById('toast'),
      toastTimer: null,
      lootButton: document.getElementById('loot-button'),
      descendButton: document.getElementById('descend-button'),
      levelUpButton: document.getElementById('level-up-button'),
      dungeonTitle: document.getElementById('dungeon-title'),
      lootNotice: document.getElementById('loot-notice'),
      lootNoticeOpen: document.getElementById('loot-notice-open'),
      lootNoticeLeave: document.getElementById('loot-notice-leave'),
      lootNoticeTimer: null,
      lastLogId: 0, // id of the newest run.log line already shown
      logSeed: null, // seed of the run whose log is shown
      handButtons: document.getElementById('hand-buttons'),
      handSignature: null, // skips rebuilding the Hand buttons when nothing in them changed
      breakFreeButton: document.getElementById('break-free-button'),
      breakFreeSignature: null, // skips redrawing Break free when nothing in it changed
      statusStrip: document.getElementById('status-strip'),
      statusSignature: null, // skips rebuilding the chips when nothing in them changed
      quickSlots: document.getElementById('quick-slots'),
      quickSlotsSignature: null, // skips rebuilding the slots when nothing in them changed
      radialMenu: document.getElementById('radial-menu'),
    };
  }

  /**
   * `view.walking`: the character is in the middle of a walk (UI state, not part
   * of the run); the contextual Loot button is not shown then.
   */
  function update(hud, run, view) {
    const { character, turnEngine } = run;
    syncLog(hud, run);

    // Title: "Floor N · name of the region" (design-doc §10); in a secret area "Secret Passage · Floor N"
    const region = window.Game.Regions.regionOf(run.floor);
    hud.dungeonTitle.textContent = run.mapId === 'secret' ? 'Secret Passage \u00B7 Floor ' + run.floor : run.mapId === 'merchant' ? 'Merchant \u00B7 Floor ' + run.floor : run.mapId === 'prison' ? 'Prison \u00B7 Floor ' + run.floor
      : window.Game.Regions.isTown(run.floor) ? region.town : 'Floor ' + run.floor + ' \u00B7 ' + region.name;

    // Contextual Descend button: only on the stairs, never in combat (window.Game.RunEngine.descendInfo)
    const descend = window.Game.RunEngine.descendInfo(run);
    hud.descendButton.textContent = descend ? descend.label : '';
    hud.descendButton.classList.toggle('visible', !!descend && !(view && view.walking));

    // Contextual Level up button: while there are points to spend (derived from the character, so it also shows on a new game and after Continue)
    const hasPoints = run.status === 'playing' && (window.Game.SkillTree.canLearnSomething(character) || character.points.attribute > 0);
    hud.levelUpButton.classList.toggle('visible', hasPoints);

    // Contextual Loot button: shown while the character stands on a cell with loot (design doc §10)
    const lootHere = !!run.loot[window.Game.HexGrid.key(character.col, character.row)];
    hud.lootButton.classList.toggle('visible', lootHere && !(view && view.walking));

    // Outside combat the seconds bar, the seconds number and End Turn are not shown (design doc §10).
    // They are hidden, not removed, so the rows keep their height and nothing jumps.
    const inCombat = run.mode === 'combat';
    hud.statsRow.classList.toggle('out-of-combat', !inCombat);
    hud.endTurnButton.classList.toggle('out-of-combat', !inCombat);
    const maxHp = window.Game.Stats.maxHp(character);
    const maxMana = window.Game.Stats.maxMana(character);
    hud.hpBar.style.height = Math.max(0, (character.hp / maxHp) * 100) + '%';
    hud.hpLabel.textContent = `${character.hp}/${maxHp}`;
    // The Mana of the whole maximum, held Mana included (design-doc §6): the label shows it, the bar shows the held part on top, in the colour of concentration.
    const held = window.Game.Stats.lockedMana(character);
    const whole = maxMana + held;
    hud.manaBar.style.height = (whole > 0 ? Math.max(0, (character.mana / whole) * 100) : 0) + '%';
    if (hud.manaHeld) hud.manaHeld.style.height = (whole > 0 ? (held / whole) * 100 : 0) + '%';
    hud.manaLabel.textContent = `${character.mana}/${whole}`;

    const xpNeeded = window.Game.Progression.xpNeededForLevel(character.level);
    hud.xpBar.style.width = Math.max(0, Math.min(100, (character.xp / xpNeeded) * 100)) + '%';
    hud.xpLabel.textContent = `Lv.${character.level} · XP ${character.xp}/${xpNeeded}`;

    updateHandButtons(hud, run);
    updateBreakFree(hud, run);
    updateStatusStrip(hud, character);
    document.getElementById('tab-char').classList.toggle('has-points', character.points.attribute > 0); // points to spend (design-doc §7)
    document.getElementById('tab-ability').classList.toggle('has-points', window.Game.SkillTree.canLearnSomething(character)); // and something to learn
    updateQuickSlots(hud, character, run);

    hud.characterName.textContent = character.name;
    hud.characterLevel.textContent = `Lv. ${character.level}`;

    hud.secondsLabel.textContent = `${turnEngine.secondsLeft}s`;
    hud.phaseLabel.textContent = turnEngine.phase === 'character' ? 'Your turn' : 'Enemy turn';

    // Each segment represents one second of TURN_BUDGET_SECONDS; a
    // segment i is fully/partially/not filled depending on how much of
    // second (i, i+1) is left, so 2.5s left fills segments 0 and 1 and
    // half-fills segment 2.
    hud.timeSegmentFills.forEach((fill, i) => {
      const remaining = Math.max(0, Math.min(1, turnEngine.secondsLeft - i));
      fill.style.width = (remaining * 100) + '%';
    });
  }

  /**
   * The Hand buttons (design-doc §10), only in combat: one round button per hand that can strike or protect, Hand 1 big and Hand 2 small, with the icon of
   * what the hand holds (a fist for a free hand), a dot when the item is wearing out (yellow under 50%, red under 25%), and for a bow the Quiver button with the
   * number of arrows, and above Hand 1 the icon of the armor when it wears out. A button that cannot be used now is faded and not pressable. `data-slot` / `data-target` tell main.js which attack a press is.
   */
  function updateHandButtons(hud, run) {
    const buttons = window.Game.Queries.handButtons(run);
    const armor = window.Game.Queries.armorWear(run);
    // the colour of what each button shows (design-doc §5: an item's icon always has its rarity's colour): the item in the hand, the fists, the arrows
    const eq = run.character.equipment;
    const colorOf = (b) => window.Game.EntityModel.iconColorOf(b.kind === 'fist' ? window.Game.ItemsData.naturalWeapons.fists : b.kind === 'quiver' ? eq.quiver1 : eq[b.hand]);
    buttons.forEach((b) => { b.color = colorOf(b); });
    const armorColor = armor ? window.Game.EntityModel.iconColorOf(eq.body1) : null;
    // an unguent on the weapon of a hand (design-doc §5 «Alchimia»): its icon and colour and the blows left, at the bottom right of the button
    buttons.forEach((b) => { const w = b.kind === 'weapon' && eq[b.hand]; const u = w && w.coating && w.coatHits > 0 && window.Game.EntityModel.lookupItem(w.coating); b.coat = u ? { icon: u.icon, color: u.iconColor, hits: w.coatHits } : null; });
    const signature = JSON.stringify([buttons.map((b) => [b.hand, b.kind, b.slotKey, b.icon, b.color, b.active, b.targetId, b.alert, b.quantity, b.coat]), armor, armorColor]);
    if (signature === hud.handSignature) return;
    hud.handSignature = signature;
    // the armor worn under the thresholds: just its icon with the dot, faded, above Hand 1 (not a button: it takes no taps)
    const armorIcon = armor ? `<span class=\"armor-wear\" data-kind=\"armor\" role=\"img\" aria-label=\"${armor.name} is wearing out\">${window.Game.iconSvg(armor.icon, 28, { color: armorColor })}<span class=\"hand-alert ${armor.alert}\"></span></span>` : '';
    hud.handButtons.innerHTML = armorIcon + buttons.map((b) => {
      const pressable = b.active && b.slotKey;
      return `<button type="button" class="hand-button ${b.size}${b.active ? '' : ' off'}" data-kind="${b.kind}" data-hand="${b.hand}"`
        + `${pressable ? ` data-slot="${b.slotKey}" data-target="${b.targetId}"` : ' disabled'} aria-label="${b.name}">`
        + window.Game.iconSvg(b.icon, 28, { color: b.color })
        + (b.alert ? `<span class="hand-alert ${b.alert}"></span>` : '')
        + (b.kind === 'quiver' ? `<span class="hand-quantity">${b.quantity}</span>` : '')
        + (b.coat ? `<span class="hand-coat" style="--coat:${b.coat.color}">${window.Game.iconSvg(b.coat.icon, 9)}${b.coat.hits}</span>` : '')
        + '</button>';
    }).join('');
  }

  /**
   * Break free (design-doc §10 «Bottone contestuale»): a round button at the bottom right, as big as Hand 1, only while something holds the character, with
   * the icon of the status in its colour (as its chip); faded and not pressable when it cannot be used now (Queries.breakFreeOption: not its turn, not enough
   * seconds). A press is the "Escape from …" voice of the radial menu.
   */
  function updateBreakFree(hud, run) {
    const option = run.character.alive ? window.Game.Queries.breakFreeOption(run) : null;
    const status = option ? window.Game.StatusEngine.rootingStatus(run.character) : null;
    const signature = option ? JSON.stringify([option.label, option.icon, option.disabled, status.color]) : '';
    if (signature === hud.breakFreeSignature) return;
    hud.breakFreeSignature = signature;
    const button = hud.breakFreeButton;
    button.hidden = !option;
    if (!option) { button.innerHTML = ''; return; }
    button.disabled = option.disabled;
    button.classList.toggle('off', option.disabled);
    button.setAttribute('aria-label', option.label);
    button.innerHTML = window.Game.iconSvg(option.icon, 28, { color: status.color });
  }

  /** `onPress()` is called when Break free is pressed (only when it can be used: a disabled button sends no click). */
  function bindBreakFree(hud, onPress) {
    hud.breakFreeButton.addEventListener('click', () => { if (!hud.breakFreeButton.disabled) onPress(); });
  }

  /** `onPress(slotKey, targetId)` is called when an active Hand button is pressed: the same attack as the radial menu. */
  function bindHandButtons(hud, onPress) {
    hud.handButtons.addEventListener('click', (event) => {
      const button = event.target.closest('.hand-button[data-slot]');
      if (button) onPress(button.dataset.slot, button.dataset.target);
    });
  }

  /** "#a3a635" and 0.25 → "rgba(163, 166, 53, 0.25)". */
  function rgba(hex, alpha) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  /**
   * The chips of the character's statuses, in the strip above the quick slots (design-doc §10): a pill in the colour of the status,
   * with its icon and its name; the strip scrolls sideways if they do not fit. `data-status` tells main.js which one was tapped.
   */
  function updateStatusStrip(hud, character) {
    const { StatusesData } = window.Game;
    const statuses = character.statuses.filter((s) => StatusesData[s.id]);
    const conc = character.conc || [];
    const signature = conc.map((c) => c.key).join('|') + '#' + statuses.map((s) => s.id).join('|');
    if (signature === hud.statusSignature) return;
    hud.statusSignature = signature;
    // A violet chip for each concentration first (the ability and the Mana it holds), then the statuses.
    hud.statusStrip.innerHTML = conc.map((c) => {
      const a = window.Game.AbilitiesData[c.ability] || { name: c.ability, icon: 'GiBrain' };
      return `<button type="button" class="status-chip conc-chip" data-conc="${c.key}">`
        + `<span class="status-chip-icon">${window.Game.iconSvg(a.icon, 12)}</span><span class="status-chip-name">${a.name}</span>`
        + (c.lockedMana ? `<span class="conc-held">${c.lockedMana}M</span>` : '') + '</button>';
    }).join('') + statuses.map((s) => {
      const data = StatusesData[s.id];
      return `<button type="button" class="status-chip" data-status="${s.id}" style="--chip-color: ${data.color}; --chip-fill: ${rgba(data.color, 0.25)}">`
        + `<span class="status-chip-icon">${window.Game.iconSvg(data.icon, 12)}</span>`
        + `<span class="status-chip-name">${data.name}</span></button>`;
    }).join('');
  }

  /** `onTap(statusId)` is called when a status chip is tapped, `onConcTap(key)` when a concentration chip is. */
  function bindStatusStrip(hud, onTap, onConcTap) {
    hud.statusStrip.addEventListener('click', (event) => {
      const chip = event.target.closest('.status-chip');
      if (!chip) return;
      if (chip.dataset.conc) { if (onConcTap) onConcTap(chip.dataset.conc); } else onTap(chip.dataset.status);
    });
  }

  /**
   * Quick slots: every filled slot in order, plus exactly one empty
   * slot after them (none if all are full). A filled slot shows the
   * item's icon and, bottom-right, its number: charges left for charged
   * items (accent color), quantity for stackable ones (text color).
   * The empty slot shows its own slot number. Heal items are tinted
   * with the HP color. Clicks are handled in input.js via data-slot
   * (filled) / data-empty (empty).
   */
  /**
   * The four numbers of a slot of the quick bar (design-doc §10), each only when it applies: clockwise from the top left, the CHARGES of an item
   * that has them (accent), the QUANTITY of a stackable one (muted), the SECONDS its use takes (text colour), the MANA it costs (mana colour).
   */
  function slotBadges({ charges, quantity, seconds, mana }) {
    const b = (cls, value, suffix) => `<span class="qs ${cls}">${value}${suffix || ''}</span>`;
    return (typeof charges === 'number' ? b('qs-charges', charges) : '') + (typeof quantity === 'number' ? b('qs-qty', quantity) : '')
      + (typeof seconds === 'number' && seconds > 0 ? b('qs-sec', seconds, 's') : '') + (typeof mana === 'number' && mana > 0 ? b('qs-mana', mana, 'm') : '');
  }

  /**
   * The abilities at the head of the quick bar (design-doc §10): every active ability learned, in the order they were learned, each with the
   * colour of its branch, its Mana cost and, while on cooldown, the turns left; dimmed when it cannot be used now. A divider follows them.
   */
  function abilitySlotsHtml(character, run) {
    const { AbilitiesData, AbilityEngine, SkillTree, SkillTreeData } = window.Game;
    const actives = (character.skills || []).map((id) => AbilitiesData[id]).filter((a) => a && a.kind === 'active');
    if (actives.length === 0) return { html: '', signature: '' };
    const parts = actives.map((a) => {
      const node = SkillTree.nodeOf(a.id);
      const color = node ? SkillTreeData.branches[node.branch].color : 'currentColor';
      const off = AbilityEngine.blocker(run, character, a.id) !== null;
      return { a, color, cd: AbilityEngine.turnsLeft(character, a.id), off, seconds: AbilityEngine.secondsOf(character, a), mana: AbilityEngine.manaCost(character, a) };
    });
    const html = parts.map((p) => `<div class="quick-slot ability-slot${p.off ? ' off' : ''}${p.cd ? ' cooling' : ''}" data-ability="${p.a.id}" title="${p.a.name}" style="--branch:${p.color}">`
      + `<span class="quick-slot-icon">${window.Game.iconSvg(p.a.icon, 26)}</span>`
      + (p.cd ? `<span class="ability-cooldown">${p.cd}t</span>` : '') + slotBadges({ seconds: p.seconds, mana: p.mana }) + '</div>').join('') + '<div class="ability-divider"></div>';
    return { html, signature: parts.map((p) => `${p.a.id}:${p.cd}:${p.off}:${p.seconds}:${p.mana}`).join(',') };
  }

  /** The banner of the aiming (ui/aiming.js), or none. */
  function setAimBanner(text) {
    const banner = document.getElementById('aim-banner');
    if (!banner) return;
    banner.textContent = text || '';
    banner.classList.toggle('hidden', !text);
  }

  /** Seconds a tap on the item of a quick slot takes: taking a weapon or a shield in hand, or using a consumable; none for anything else. */
  function itemSeconds(character, item) {
    if (window.Game.EntityModel.isWieldable(item)) return window.Game.Stats.swapSeconds(character);
    const s = window.Game.ItemAbilities.useSecondsOf(character, item);
    return typeof s === 'number' ? s : undefined;
  }

  function updateQuickSlots(hud, character, run) {
    const abilities = abilitySlotsHtml(character, run);
    const keys = window.Game.EntityModel.quickSlotKeys();
    const filled = keys.filter((key) => character.equipment[key]);
    const emptyKey = keys.find((key) => !character.equipment[key]);

    const signature = filled.map((key) => {
      const item = character.equipment[key];
      return `${key}:${item.id}:${typeof item.charges === 'number' ? 'c' + item.charges : item.quantity || 1}:${itemSeconds(character, item)}`;
    }).join('|') + '|' + (emptyKey || '');
    if (signature + '|' + abilities.signature === hud.quickSlotsSignature) return;
    hud.quickSlotsSignature = signature + '|' + abilities.signature;

    const html = filled.map((key) => {
      const item = character.equipment[key];
      const badges = slotBadges({
        charges: typeof item.charges === 'number' ? item.charges : undefined,
        quantity: item.stackable ? (item.quantity || 1) : undefined, // (a weapon or a shield cannot stack in a quick slot)
        seconds: itemSeconds(character, item), mana: undefined, // an item pays no Mana (a wand casts for free, design-doc §5)
      });
      return `<div class="quick-slot${window.Game.ItemAbilities.healAmountOf(item) > 0 ? ' heal' : ''}" data-slot="${key}" title="${item.name}">`
        + `<span class="quick-slot-icon" style="color: ${window.Game.EntityModel.iconColorOf(item)}">${window.Game.iconSvg(item.icon, 26)}</span>${badges}</div>`;
    });
    if (emptyKey) html.push(`<div class="quick-slot empty" data-empty="true" data-empty-slot="${emptyKey}">${keys.indexOf(emptyKey) + 1}</div>`);
    hud.quickSlots.innerHTML = abilities.html + html.join('');
  }

  function addLogLine(hud, entry) {
    const line = document.createElement('div');
    line.className = 'log-line log-' + entry.tone;
    line.textContent = entry.text;
    hud.log.prepend(line); // newest on top
  }

  /**
   * Shows the lines of `run.log` not yet displayed, newest on top. If the log
   * is not a continuation of what is on screen (a different run, or an older
   * state was restored) it is redrawn from scratch.
   */
  function syncLog(hud, run) {
    const lines = run.log;
    const newestId = lines.length ? lines[lines.length - 1].id : 0;
    if (hud.logSeed !== run.seed || newestId < hud.lastLogId) {
      hud.log.innerHTML = '';
      hud.lastLogId = 0;
      hud.logSeed = run.seed;
    }
    lines.forEach((entry) => {
      if (entry.id > hud.lastLogId) addLogLine(hud, entry);
    });
    hud.lastLogId = newestId;
    while (hud.log.children.length > window.Game.Rules.ui.logDomLines) hud.log.removeChild(hud.log.lastChild);
  }

  /** Shows a short notice for Rules.ui.toastMs, replacing any notice already showing. */
  function toast(hud, message) {
    hud.toast.textContent = message;
    hud.toast.classList.add('visible');
    window.clearTimeout(hud.toastTimer);
    hud.toastTimer = window.setTimeout(() => hud.toast.classList.remove('visible'), window.Game.Rules.ui.toastMs);
  }

  /**
   * Non-blocking "There is loot here" notice with Open loot / Leave it. It goes
   * away on its own after Rules.ui.lootNoticeMs if nobody answers it.
   */
  function showLootNotice(hud, { onOpen, onLeave }) {
    hud.lootNoticeOpen.onclick = onOpen;
    hud.lootNoticeLeave.onclick = onLeave;
    hud.lootNotice.classList.add('visible');
    window.clearTimeout(hud.lootNoticeTimer);
    hud.lootNoticeTimer = window.setTimeout(onLeave, window.Game.Rules.ui.lootNoticeMs);
  }

  function hideLootNotice(hud) {
    window.clearTimeout(hud.lootNoticeTimer);
    hud.lootNotice.classList.remove('visible');
  }

  function hideRadialMenu(hud) {
    hud.radialMenu.classList.add('hidden');
    hud.radialMenu.innerHTML = '';
  }

  /**
   * The radial menu (design-doc §10), centred on (centerX, centerY). Each voice is a glass circle with its icon, its label under it and, when it
   * costs something, a bullet for the seconds (lower left, "3s") and one for the mana (lower right, "3m") on the edge of the circle. The voices go
   * round clockwise from the top, equally spaced (a single voice sits at the top); the radius grows when there are more than 6 so that they do not
   * touch. Behind them, a translucent ring (inner and outer radius 25.25 px either side of the circle the voices stand on) makes them readable over the map.
   * A voice that cannot be used is faded and takes no taps. The whole menu — ring, circles, labels and bullets — is then moved just enough to stay
   * inside the screen.
   *
   * Every size is in rem, like the rest of the stylesheet (the mockups give px at the 16px root: px / 16): what is laid out here in JavaScript
   * (radius, margin) is converted from rem with the root font size of the page, so the menu scales as a whole when that changes.
   * items: [{ label, icon, seconds?, mana?, disabled?, onSelect }]
   */
  const RADIAL = {
    baseRadiusRem: 3.8125,       // 61 px: radius of the circle the voices stand on, for up to 6 voices
    perExtraVoiceRem: 0.9375,    // 15 px more for each voice beyond 6
    voicesAtBase: 6,
    ringHalfWidthRem: 1.578125,  // 25.25 px: the ring goes from radius − this to radius + this
    marginRem: 0.5,              // 8 px kept free between the menu and the edge of the screen
    shadow: { offsetRem: 0.25, blurRem: 0.25, opacity: 0.4 }, // the same shadow as the voices: 4px 4px 4px at 40% (blur 4 = standard deviation 2)
  };

  function remPx() {
    return parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
  }

  function radialRadius(count) {
    return (RADIAL.baseRadiusRem + RADIAL.perExtraVoiceRem * Math.max(0, count - RADIAL.voicesAtBase)) * remPx();
  }

  function costText(value, unit) {
    return String(Math.round(value * 100) / 100) + unit; // 3 -> "3s", 1.25 -> "1.25s"
  }

  /** The ring behind the voices: a translucent, blurred annulus, plus its shadow (drawn only outside the ring, as the mockup does). */
  function buildRing(radius) {
    const rem = remPx();
    const inner = radius - RADIAL.ringHalfWidthRem * rem;
    const outer = radius + RADIAL.ringHalfWidthRem * rem;
    const size = 2 * outer;

    const ring = document.createElement('div');
    ring.className = 'radial-ring';
    ring.style.left = (-outer) + 'px';
    ring.style.top = (-outer) + 'px';
    ring.style.width = size + 'px';
    ring.style.height = size + 'px';
    const mask = 'radial-gradient(circle closest-side, transparent ' + inner + 'px, #000 ' + (inner + 0.5) + 'px, #000 ' + (outer - 0.5) + 'px, transparent ' + outer + 'px)';
    ring.style.webkitMaskImage = mask;
    ring.style.maskImage = mask;

    // The shadow: an SVG under the ring (a CSS shadow cannot be cut by the hole of the ring).
    const pad = 1.5 * rem;
    const box = size + 2 * pad;
    const c = box / 2;
    const dx = RADIAL.shadow.offsetRem * rem;
    const sd = (RADIAL.shadow.blurRem * rem) / 2;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'radial-ring-shadow');
    svg.setAttribute('width', box);
    svg.setAttribute('height', box);
    svg.setAttribute('viewBox', '0 0 ' + box + ' ' + box);
    svg.style.left = (-box / 2) + 'px';
    svg.style.top = (-box / 2) + 'px';
    svg.innerHTML =
      '<defs><filter id="radial-ring-shadow-filter" x="0" y="0" width="' + box + '" height="' + box + '" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">'
      + '<feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="hardAlpha"/>'
      + '<feOffset dx="' + dx + '" dy="' + dx + '"/><feGaussianBlur stdDeviation="' + sd + '"/>'
      + '<feComposite in2="hardAlpha" operator="out"/>'
      + '<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ' + RADIAL.shadow.opacity + ' 0"/></filter></defs>'
      + '<path fill-rule="evenodd" filter="url(#radial-ring-shadow-filter)" d="M ' + (c - outer) + ' ' + c + ' a ' + outer + ' ' + outer + ' 0 1 0 ' + size + ' 0 a ' + outer + ' ' + outer + ' 0 1 0 ' + (-size) + ' 0 Z '
      + 'M ' + (c - inner) + ' ' + c + ' a ' + inner + ' ' + inner + ' 0 1 0 ' + (2 * inner) + ' 0 a ' + inner + ' ' + inner + ' 0 1 0 ' + (-2 * inner) + ' 0 Z"/>';
    return [svg, ring];
  }

  function keepRadialMenuOnScreen(hud, centerX, centerY) {
    const rects = [];
    Array.from(hud.radialMenu.querySelectorAll('.radial-ring, .radial-menu-item, .radial-menu-item *')).forEach((n) => rects.push(n.getBoundingClientRect()));
    if (rects.length === 0) return;
    const margin = RADIAL.marginRem * remPx();
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const shift = (min, max, limit) => {
      if (min < margin) return margin - min;
      if (max > limit - margin) return limit - margin - max;
      return 0;
    };
    const dx = shift(Math.min(...rects.map((r) => r.left)), Math.max(...rects.map((r) => r.right)), width);
    const dy = shift(Math.min(...rects.map((r) => r.top)), Math.max(...rects.map((r) => r.bottom)), height);
    hud.radialMenu.style.left = (centerX + dx) + 'px';
    hud.radialMenu.style.top = (centerY + dy) + 'px';
  }

  function showRadialMenu(hud, centerX, centerY, items) {
    hud.radialMenu.innerHTML = '';
    hud.radialMenu.style.left = centerX + 'px';
    hud.radialMenu.style.top = centerY + 'px';
    hud.radialMenu.classList.remove('hidden');

    const count = items.length;
    const radius = radialRadius(count);
    buildRing(radius).forEach((n) => hud.radialMenu.appendChild(n));
    items.forEach((item, i) => {
      const angle = (2 * Math.PI * i) / count - Math.PI / 2; // the first voice at the top, then clockwise
      const btn = document.createElement('button');
      btn.className = 'radial-menu-item' + (item.disabled ? ' disabled' : '');
      btn.style.left = (radius * Math.cos(angle)) + 'px';
      btn.style.top = (radius * Math.sin(angle)) + 'px';

      const circle = document.createElement('span');
      circle.className = 'radial-circle';
      circle.innerHTML = window.Game.iconSvg(item.icon, 24);
      if (item.color) { circle.style.color = item.color; circle.style.borderColor = item.color; } // an ability: the colour of its branch
      else if (item.iconColor) circle.style.color = item.iconColor; // an item: the colour of its rarity (design-doc §5)
      const label = document.createElement('span');
      label.className = 'radial-label';
      label.textContent = item.label;
      btn.appendChild(circle);
      btn.appendChild(label);
      if (typeof item.seconds === 'number') {
        const bullet = document.createElement('span');
        bullet.className = 'radial-bullet radial-time';
        bullet.textContent = costText(item.seconds, 's');
        btn.appendChild(bullet);
      }
      if (typeof item.mana === 'number') {
        const bullet = document.createElement('span');
        bullet.className = 'radial-bullet radial-mana';
        bullet.textContent = costText(item.mana, 'm');
        btn.appendChild(bullet);
      }
      if (item.disabled) {
        btn.setAttribute('aria-disabled', 'true');
      } else {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          item.onSelect();
        });
      }
      hud.radialMenu.appendChild(btn);
    });
    keepRadialMenuOnScreen(hud, centerX, centerY);
  }

  window.Game.Hud = { setAimBanner, createHud, update, bindStatusStrip, bindHandButtons, bindBreakFree, toast, showLootNotice, hideLootNotice, showRadialMenu, hideRadialMenu };
})();
