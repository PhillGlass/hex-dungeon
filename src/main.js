/**
 * main.js
 *
 * Wires every module together and owns the orchestration of the game: it
 * creates the run, sends every player action to the command layer
 * (engine/commands.js, engine/inventory-commands.js), paces multi-step things
 * with timers (a walk, the enemies' turn), and shows what the engines
 * recorded in `run.log` / `run.fx`. It holds NO game rules: those are in the
 * engines. The run (`state.run`) is plain serializable data; the UI objects
 * (renderer, hud, cosmetic facing, timers' flags) live next to it in `state`.
 */

(function () {
  const Game = window.Game;
  const {
    HexGrid, EntityModel, TurnEngine, FogOfWar, LevelGenerator, Renderer, Hud, Input, SaveRepository,
    Commands, Queries, Events, Rng, Rules,
  } = Game;

  let state = null;

  // Seed choice is orchestration, not engine logic (engine-spec §8). With
  // `?seed=N` in the URL (development only) the first run uses N and each
  // later run N+1, N+2… so a sequence of runs stays reproducible; without
  // it every run gets a fresh random seed.
  const devSeedParam = new URLSearchParams(window.location.search).get('seed');
  let devSeed = devSeedParam !== null && Number.isFinite(Number(devSeedParam)) ? Number(devSeedParam) >>> 0 : null;

  // Development only (the URL has ?seed=N): saves and reloads the run as
  // JSON, which is exactly what the save/continue feature will do, so manual
  // and automated tests can prove the run state is really serializable.
  if (devSeedParam !== null) {
    Game.dev = {
      getRun() { return state.run; },
      snapshotRun() { return JSON.stringify(state.run); },
      restoreRun(json) {
        state.run = JSON.parse(json);
        Game.Load.settle(state.run);
        state.animatingMove = false;
        state.lastFxId = state.run.fxSeq; // its old visual events are not replayed
        refreshAndRender();
        if (state.run.turnEngine.phase === 'enemies') startEnemyLoop();
      },
    };
  }

  function newRunSeed() {
    if (devSeed !== null) {
      const seed = devSeed;
      devSeed = (devSeed + 1) >>> 0;
      return seed;
    }
    return window.crypto.getRandomValues(new Uint32Array(1))[0];
  }

  /**
   * One step of a path (character or enemy) every MOVE_STEP_MS: each cell is a
   * real, separate command + render. It intentionally does NOT match the CSS
   * transition on .entity-sprite (170 ms, style.css): a shorter tick means the
   * next step's transition retargets mid-flight, which is what makes a chain
   * of discrete steps read as one fluid walk instead of a stutter.
   */
  const MOVE_STEP_MS = Rules.ui.stepMs;
  const ENEMY_TURN_START_MS = 300; // pause so the change of phase is readable

  // --- Run creation -------------------------------------------------------

  /**
   * Starts playing `run`: builds the UI state around it and draws it. `run` is a new game or the one restored from the
   * save (`resumed`: its old visual events are not replayed).
   */
  function startRun(run, resumed) {
    Game.Load.settle(run); // (a game saved before the Overloaded status: it shows from the start)
    state = {
      run,
      renderer: state ? state.renderer : Renderer.createRenderer(document.getElementById('viewport'), document.getElementById('game-svg')),
      hud: state ? state.hud : Hud.createHud(),
      // UI-only facing state (see ui/renderer.js): a snapshot of
      // { fromCol, fromRow, toCol, toRow } taken the instant the player
      // picks a move destination or an attack target, so the character
      // sprite's rotation stays fixed for that whole action instead of
      // tracking its live position. null = no target ever picked yet,
      // sprite starts in its idle pose (pointing up). Never read by any
      // engine module — purely cosmetic.
      characterFacing: null,
      lastFxId: resumed ? run.fxSeq : 0, // newest run.fx event already played
      preview: null, // { col, row }: destination of the combat move being previewed (first tap), UI only
      animatingMove: false, // a walk is in progress (input is ignored, highlights hidden)
      enemyLoop: false, // the enemies' turn is being played
      lootNotice: false, // the "There is loot here" notice is showing
      closed: false, // the player left for the splash (tab Menu): the timers of this game stop
    };

    Hud.hideLootNotice(state.hud);
    refreshAndRender();
  }

  /** True when `s` is not the game being played any more (a new one replaced it, or the player went back to the splash). */
  function isStale(s) {
    return state !== s || s.closed;
  }

  // --- Saving (design-doc §12) ---------------------------------------------------------------------------------------------

  /** Writes the whole game (hero and floor in progress) to the save. A failed write never blocks play. */
  function persistRun() {
    SaveRepository.saveSave(Game.RunSnapshot.toSave(state.run)).catch((e) => console.warn('Could not persist the game.', e));
  }

  /**
   * The game is saved at its stable points, not at every step: after each command (a tap, a button, an item), at the start
   * of the enemies' turn, when that turn is over, at death, and when the player leaves for the splash. Not in the middle of
   * a walk or of the enemies' turn: Continue would only land the player a few cells back or a few enemy actions earlier.
   */
  function persistIfStable() {
    if (!state.animatingMove && !state.enemyLoop) persistRun();
  }

  // --- Showing the run ----------------------------------------------------

  /**
   * Plays the visual events the engines recorded since the last call. The labels over one cell (an attack's number, the floating words, a pickup)
   * start one after the other, `Rules.ui.floatStaggerMs` apart, in the order they happened (design-doc §10): «-6», then «Bleeding».
   */
  function playNewFx() {
    const fresh = state.run.fx.filter((event) => event.id > state.lastFxId);
    Game.Effects.stagger(fresh, Game.Rules.ui.floatStaggerMs).forEach((event) => {
      Game.Effects.playEvent(state.renderer, event);
      state.lastFxId = event.id;
    });
  }

  function refreshAndRender() {
    playNewFx(); // before the render: a defeated enemy's sprite must still exist for its effects
    const run = state.run;
    const showMoves = run.mode === 'combat' && !state.animatingMove;
    const reachable = showMoves ? Queries.reachableCellsForCharacter(run) : new Map();
    let preview = null;
    if (showMoves && state.preview) {
      const entry = reachable.get(HexGrid.key(state.preview.col, state.preview.row));
      if (entry) {
        preview = { cells: entry.path.slice(1), destination: state.preview, label: secondsLabel(entry.cost), danger: !!entry.viaAvoided }; // red across a known trap
      }
    }
    const aiming = Game.Aiming.hints(run); // aiming an ability: its targets instead of the usual outlines (ui/aiming.js)
    Hud.setAimBanner(aiming ? aiming.banner : null);
    Renderer.render(state.renderer, {
      level: run.level,
      fog: run.fog,
      character: run.character,
      enemies: run.enemies,
      loot: run.loot,
      // Reachable cells are outlined only in combat (outside it every seen
      // cell is reachable). While the character is mid-walk, skip
      // recomputing the highlights from whatever intermediate cell it's
      // currently passing through — it would flicker every ~115ms
      // otherwise. They reappear, correct, once the walk ends.
      reachable: aiming ? aiming.reachable : reachable,
      attackableEnemyIds: aiming ? aiming.attackable : (state.animatingMove ? new Set() : Queries.attackableEnemyIds(run)),
      characterFacing: state.characterFacing,
      preview: aiming ? aiming.preview : preview,
      aimKeys: aiming ? aiming.aimKeys : null,
      aimCounts: aiming ? aiming.counts || null : null,
      allies: run.allies || [],
      inCombat: run.mode === 'combat',
      cellEffects: run.cellEffects,
    });
    Hud.update(state.hud, run, { walking: state.animatingMove });
  }

  /**
   * Sends a command to the engine and shows the result. Every player action
   * and every step of the enemies' turn goes through here.
   */
  function dispatch(command, ...args) {
    state.preview = null; // any action drops a previewed move
    hideLootNotice(); // whatever the player does next, the notice is over
    Events.beginAction(state.run);
    const result = command(state.run, ...args);
    Game.Load.settle(state.run); // the Overloaded status follows the weight, whatever the command changed (engine/load.js)
    refreshAndRender();
    if (Game.EquipPanel.isOpen()) Game.EquipPanel.render(); // an open Equip screen shows what the command changed, whatever the command and whoever sent it
    Game.Sheet.redrawStation(); // so does a shop or the stash, when it is the screen shown
    // The character can die at any moment now (poison as the clock runs, not only in the enemies' turn): one place sees it.
    if (state.run.status === 'playing' && !state.run.character.alive) onCharacterDied();
    else if (state.run.turnEngine.phase === 'enemies') startEnemyLoop();
    else persistIfStable();
    return result;
  }

  // --- Orchestration of multi-step things -----------------------------------

  /** Plays the enemies' turn: one atomic ENEMY_STEP command at a time. */
  function startEnemyLoop() {
    if (state.enemyLoop) return;
    const s = state;
    persistRun(); // the character's turn just ended: the game as it is now, before the first enemy acts
    s.enemyLoop = true;
    window.setTimeout(step, ENEMY_TURN_START_MS);

    function step() {
      if (isStale(s)) return; // a new run replaced this one, or the player left for the splash
      const result = dispatch(Commands.enemyStep);
      if (result.done) {
        s.enemyLoop = false;
        if (result.characterDied) onCharacterDied();
        else if (s.run.turnEngine.phase === 'enemies') startEnemyLoop(); // the character lost its turn (stunned): the enemies play again
        else if (Game.SpecialStates.mustActAlone(s.run)) window.setTimeout(() => { if (!isStale(s)) dispatch(Commands.frightenedTurn); }, ENEMY_TURN_START_MS); // frightened: its turn plays by itself
        else persistRun(); // the enemies' turn is over
        return;
      }
      window.setTimeout(step, MOVE_STEP_MS);
    }
  }

  /** "3s", "4.5s": the cost of a move, with its decimals when it has any. */
  function secondsLabel(seconds) {
    return Number(seconds.toFixed(2)) + 's';
  }

  /**
   * A tap on a floor cell (design doc §10). Outside combat one tap walks
   * there at once. In combat it takes two: the first shows the path and its
   * cost in seconds, the second tap on the same cell walks; a tap on another
   * cell moves the preview; a cell out of reach gets a short notice.
   */
  function onCellTap(col, row) {
    if (state.animatingMove) return;
    const run = state.run;
    if (run.turnEngine.phase !== 'character') return;
    if (Game.Load.isOverloaded(run)) { Hud.toast(state.hud, 'Too heavy to move'); return; }
    const entry = Queries.reachableCellsForCharacter(run).get(HexGrid.key(col, row));
    const inCombat = run.mode === 'combat';
    if (!entry) {
      if (inCombat) Hud.toast(state.hud, 'Out of reach this turn');
      return;
    }
    if (entry.path.length < 2) return; // that is the cell it already stands on

    if (inCombat && !(state.preview && state.preview.col === col && state.preview.row === row)) {
      state.preview = { col, row };
      refreshAndRender();
      return;
    }
    state.preview = null;
    startWalk(col, row, entry);
  }

  /** A tap on anything that is not a floor cell drops a previewed move. */
  function onClearPreview() {
    if (!state.preview) return;
    state.preview = null;
    refreshAndRender();
  }

  /** Walks the character along a path as a sequence of WALK_STEP commands, stopping when the engine says so. */
  function startWalk(col, row, entry) {
    const run = state.run;

    // Facing snaps to the destination cell right now, from the character's
    // position at the moment of selection (see characterFacing above): it
    // stays pointed at the clicked cell for the whole walk.
    state.characterFacing = {
      fromCol: run.character.col, fromRow: run.character.row,
      toCol: col, toRow: row,
    };

    const s = state;
    const path = entry.path.slice(1); // path[0] is the cell it stands on
    let i = 0;
    let lootKey = null; // loot left (after the automatic pickup) on the cell the character is on
    s.animatingMove = true;
    tick();

    function tick() {
      if (isStale(s)) return;
      if (i >= path.length) { finishWalk(true); return; }
      const cell = path[i];
      i += 1;
      const result = dispatch(Commands.walkStep, cell.col, cell.row);
      lootKey = result.lootKey || null;
      // Stops right here if a new enemy came into play, the stairs were reached, the turn ended, or the step failed.
      if (!result.ok || result.interrupted || result.exitReached || s.run.turnEngine.phase !== 'character' || !s.run.character.alive) {
        finishWalk(false);
        return;
      }
      window.setTimeout(tick, MOVE_STEP_MS);
    }

    /**
     * `reachedDestination`: the walk ended where it was meant to, not cut short. Loot is only
     * announced when the character stops on it, and never in combat or when something cut
     * the walk short (the Loot button is there anyway): design doc §16.
     */
    function finishWalk(reachedDestination) {
      s.animatingMove = false;
      refreshAndRender();
      persistIfStable();
      if (reachedDestination && lootKey && s.run.mode !== 'combat') showLootNotice();
    }
  }

  /**
   * The character died (run-engine.js `die`): the game waits, on the screen where it happened, with the report in a
   * modal over it; the button of the report starts the floor again (design-doc §11).
   */
  function onCharacterDied() {
    const report = Game.RunEngine.die(state.run);
    if (!report) return;
    persistRun();
    refreshAndRender();
    Game.Modal.openReport(report, onStartAgain);
  }

  /** The button of the stairs: Descend to floor N. */
  function onDescend() {
    if (state.animatingMove || state.run.status !== 'playing') return;
    state.characterFacing = null; // a new floor: the sprite starts in its idle pose again
    dispatch(Commands.descend);
  }

  /** The button of the report of a death: starts the same floor again. */
  function onStartAgain() {
    Game.Modal.close();
    state.characterFacing = null;
    dispatch(Commands.respawn);
  }

  // --- Callbacks for the UI: ui/app-actions.js (each one forwards to a command; the engines decide if it is allowed) ----------------------------
  const actions = Game.AppActions.create({
    getState: () => state, dispatch: (...a) => dispatch(...a), refreshAndRender: () => refreshAndRender(), persistRun: () => persistRun(), showSplash: () => showSplash(),
  });
  const {
    onAttackEnemy, onUseQuickSlot, onOpenAbility, onOpenChar, onOpenJourney, onLevelUp, onEndTurn, onBreakFree, onHandButton, onStatusTap, onShowEnemyInfo,
    onStartAbility, onAimTap, menuHandlers, showLootNotice, hideLootNotice, openLootHere, onOpenEquip, onOpenMenu, modalController,
  } = actions;

  // --- Start-up -------------------------------------------------------------

  // Everything that used to run unconditionally at the top of init() now
  // only runs once the splash hands us a save to play (a new hero, or the
  // saved game for Continue) — Input.wireInput needs state.renderer.svg,
  // which doesn't exist until startRun has run at least once (roadmap Fase 1A.6/1A.8).
  // beginGame() runs again every time the player comes back from the
  // splash (tab bar Menu -> Continue/New Game), so the one-time wiring
  // (modal, input, resize) is guarded — otherwise every return would
  // stack another set of click listeners on the same DOM.
  let wired = false;

  /**
   * `save`: `{ hero, dungeon }` from the splash. A saved floor that can be restored is taken up exactly where it was left
   * (RunSnapshot.restore); otherwise the hero starts a floor (the first one for a new game, the floor it was on when the
   * saved one is lost).
   */
  function beginGame(save) {
    const restored = Game.RunSnapshot.restore(save);
    let run = restored.run;
    if (!run) {
      run = Game.RunEngine.createRun({ seed: newRunSeed(), hero: save.hero, log: state ? state.run.log : [] });
      if (save.dungeon) { // there was a floor in progress, and it cannot be used
        console.warn('Saved floor not restored: ' + restored.reason);
        Events.log(run, 'The saved floor could not be restored: the floor begins again.', 'system');
      }
    }
    startRun(run, !!restored.run); // creates state, including state.renderer and state.hud
    // When a cell picture finishes loading (or turns out to be missing), the map is drawn again with the right look.
    Game.CellArt.setOnChange(() => { if (state) refreshAndRender(); });
    if (!wired) {
      wired = true;
      wireOnce();
    }
    if (restored.run) resumeRun();
    else persistRun(); // a game that has just begun is saved at once: Continue must bring back this floor, not another
  }

  /** What a restored game was waiting for: the player's button in a report, or the enemies to finish their turn. */
  function resumeRun() {
    const run = state.run;
    if (run.status !== 'playing') Game.Modal.openReport(run.report, onStartAgain);
    else if (run.turnEngine.phase === 'enemies') startEnemyLoop();
  }

  function wireOnce() {
    Game.Modal.init(document.getElementById('modal-root'), modalController);
    Game.Sheet.init(document.getElementById('sheet-root'), document.getElementById('tab-bar'));
    Game.CharPanel.init(modalController);
    Game.JourneyPanel.init(modalController);
    Game.EquipPanel.init(modalController);
    Game.ShopPanel.init(modalController);
    Game.StashPanel.init(modalController);
    Game.RecruiterPanel.init(modalController);
    Game.CraftPanel.init(modalController);
    Game.AbilityPanel.init(modalController);
    Game.EnemyPanel.init(modalController);
    Hud.bindStatusStrip(state.hud, onStatusTap, (key) => {
      const entry = (state.run.character.conc || []).find((c) => c.key === key);
      if (entry) Game.Modal.openConcentration(state.run.character, entry, (k) => dispatch(Commands.stopConcentrating, k));
    });
    Hud.bindHandButtons(state.hud, onHandButton);
    Hud.bindBreakFree(state.hud, onBreakFree);
    state.hud.lootButton.addEventListener('click', openLootHere);
    state.hud.descendButton.addEventListener('click', onDescend);
    state.hud.levelUpButton.addEventListener('click', onLevelUp);
    Game.LogView.wire(state.hud, () => state.run); // a tap on the log opens its history (design-doc §10)

    Input.wireInput(state.renderer.svg, state.hud, {
      onCellTap,
      isAiming: () => Game.Aiming.isActive(),
      onAimTap,
      onStartAbility,
      // What each radial menu offers (ui/menus.js); the handlers below are what its voices do.
      enemyMenu: (enemyId) => Game.Menus.enemyMenu(state.run, enemyId, menuHandlers),
      allyMenu: (allyId) => Game.Menus.allyMenu(state.run, allyId, menuHandlers), // an ally is not commanded: only its sheet
      characterMenu: () => Game.Menus.characterMenu(state.run, menuHandlers),
      cellMenu: (col, row) => Game.Menus.cellMenu(state.run, col, row, menuHandlers),
      onClearPreview,
      onUseQuickSlot,
      onOpenChar,
      onOpenJourney,
      onOpenAbility,
      onOpenEquip,
      onEmptyQuickSlot: (slotKey) => Game.EquipPanel.openForSlot(slotKey),
      onOpenMenu,
      onEndTurn,
    });

    // Horizontal responsiveness only: re-layout (recompute hex size from
    // the new width) on resize, but never in reaction to height changes —
    // there is nothing height-based to react to, by design.
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(refreshAndRender, 120);
    });
  }

  // Splash gate (roadmap Fase 1A.6): shown first, always — it decides
  // whether we resume a saved hero (Continue) or create one (New Game),
  // then hands that save to beginGame(). The dungeon itself (#app) stays
  // out of the DOM flow / uninitialized until that choice is made.
  function showSplash() {
    Game.Splash.show(document.getElementById('splash-root'), {
      appRoot: document.getElementById('app'),
      loadSave: SaveRepository.loadSave,
      saveSave: SaveRepository.saveSave,
      deleteAll: SaveRepository.deleteAll,
      defaultHero: SaveRepository.defaultHero,
      onStart: beginGame,
    });
  }

  function init() {
    showSplash();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
