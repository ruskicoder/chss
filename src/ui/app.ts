// The app: wires the store, engines, coach and bot to the page.

import type { DrawShape } from 'chessground/draw';
import type { Color, Key } from 'chessground/types';
import { Chess } from 'chess.js';
import type { HumanEngine, HumanEngineStatus } from '../engine/human';
import { MAIA_DOWNLOAD_SIZE, MAIA_SOURCE, createMaiaEngine } from '../engine/maia';
import { ArrowStabilizer, MAX_ARROWS } from '../engine/stableArrows';
import { EngineQueue, EngineStuckError } from '../engine/stockfish';
import { formatScore, toWhite, type Line, type Uci } from '../engine/uci';
import { loadBook, type Book } from '../game/book';
import { BotController, HumanUnavailableError, MAIA_STYLES, type Fallback } from '../game/bot';
import { BAD_LABELS, Coach, feedbackText, LABEL_NAME, labelCounts, labelGo, winChance } from '../game/coach';
import { bookKey, nullMoveFen } from '../game/fen';
import { WorkerMaterialSearch } from '../game/materialSearch';
import { GameStore, parseUci, type Label, type MoveRecord } from '../game/store';
import { avatarView, createCommentator, creditsLine, personaById, PERSONAS, profileOf, type BotProfile, type CommentEvent, type Persona, type PersonaCommentator } from '../persona';
import { clampRating, loadSettings, RATING_MAX, RATING_MIN, saveSettings, type BotStyle, type HelpToggles, type Mode, type PieceSet } from '../settings';
import { Board } from './board';
import { AvatarStore, checkImageFile, resizeImage } from './avatarStore';
import { mountBotPicker } from './botPicker';
import { mountChatBubble } from './chatBubble';
import { mountPiecePicker } from './piecePicker';
import { PIECE_SETS, pieceClass, pieceSetCss } from './pieceSets';
import { badgeHTML, badgeSvg } from './labels';
import { copyText, SetupEditor } from './setup';
import { moveSoundKind, SoundPlayer } from './sound';

const BASE = import.meta.env.BASE_URL;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

type Tab = 'play' | 'analysis' | 'setup' | 'settings';

const STYLE_INFO: Record<BotStyle, (r: number) => string> = {
  human: (r) => `Plays like a real ${r} player, mistakes and blunders included.`,
  balanced: (r) => `Human-like moves at ${r}, but picks the stronger ones. Fewer blunders.`,
  speed: (r) => `Replies at once with the move a ${r} player would most likely play.`,
  god: () => 'Stockfish at full strength. The rating is ignored.',
};

const RESULT_TEXT = {
  '1-0': 'White wins',
  '0-1': 'Black wins',
  '1/2-1/2': 'Draw',
};

/**
 * Wraps the Maia engine: load() is shared while a load is in flight, and
 * dispose() (the Cancel button) drops the engine so the next load() starts a
 * fresh one. Status listeners carry over to the new engine.
 */
function managedHuman(create: () => HumanEngine): HumanEngine {
  let inner: HumanEngine | null = null;
  let pending: Promise<void> | null = null;
  const listeners: ((s: HumanEngineStatus, progress?: number, message?: string) => void)[] = [];
  const get = () => {
    if (!inner) {
      const e = create();
      e.onStatus((s, p, m) => {
        if (inner === e) for (const cb of listeners) cb(s, p, m);
      });
      inner = e;
    }
    return inner;
  };
  return {
    status: () => (inner ? inner.status() : 'idle'),
    onStatus: (cb) => void listeners.push(cb),
    load() {
      if (!pending) pending = get().load().finally(() => (pending = null));
      return pending;
    },
    policy: (fen, a, b) => get().policy(fen, a, b),
    dispose() {
      const e = inner;
      inner = null;
      pending = null;
      e?.dispose();
    },
  };
}

const RESUME_KEY = 'chss.resume.v1';

/** How long a bot with fullStrengthAfterBlunder waits for the coach to judge the player's move before it replies. */
const LABEL_WAIT_MS = 4000;
/** The player has been thinking this long: the bot says an [idle] line, once per turn. */
const IDLE_MS = 30_000;
/** If the last move of a finished game is never labelled, the game-end line still comes. */
const END_WAIT_MS = 4000;

export interface AppHandle {
  /** True if reloading now would not interrupt the editor, a promotion choice or a model download. */
  canReloadNow(): boolean;
  /** Keeps the current game in sessionStorage; the next load restores it. */
  saveForReload(): void;
  /** Shows a small notice, with an optional button. */
  notice(text: string, action?: { label: string; run: () => void }): void;
}

export function startApp(): AppHandle {
  const settings = loadSettings();
  const store = new GameStore();
  store.mode = settings.mode;
  store.userColor = settings.userColor === 'black' ? 'black' : 'white';
  let orientation: Color = settings.mode === 'bot' ? store.userColor : 'white';

  const engine = new EngineQueue(BASE + 'engine/stockfish-19-lite-single.js');
  const human = managedHuman(() => createMaiaEngine(BASE));
  const bot = new BotController(engine, human);
  // Label searches are capped in time (labelGo); the Coach calls back when one has ended.
  const coach = new Coach(
    store,
    (fen, depth, multiPv) => engine.search('label', { fen, go: labelGo(depth), multiPv }).then(() => {}),
    () => coachUpdate(),
    // The capture searches behind Brilliant and Great run in a worker: they can take seconds.
    new WorkerMaterialSearch(() => coachUpdate()),
  );
  engine.onLines = (fen, lines) => coach.record(fen, lines);

  const board = new Board($('board'));
  board.alwaysQueen = settings.alwaysQueen;
  const setup = new SetupEditor(
    board,
    (fen) => {
      abortBot();
      resetGameState();
      store.load(fen);
      gameStart();
      sound.play('start');
    },
    () => orientation,
  );

  let tab: Tab = 'play';
  let analysis: { fen: string; lines: Line[] } | null = null;
  /** Ranked best-move arrows that do not jump as the search deepens. */
  const stable = new ArrowStabilizer();
  let threat: { fen: string; uci: Uci } | null = null;
  let humanTop: { fen: string; uci: Uci } | null = null;
  let preview: { fen: string; lastMove?: [string, string]; shapes: DrawShape[]; text: string } | null = null;
  let thinking = false;
  let botFen: string | null = null;
  let botAbort: AbortController | null = null;
  let botPending: { fen: string; uci: Uci } | null = null;
  /** The position where the engine was restarted during the bot's search: one automatic retry, then the player decides. */
  let botStuckFen: string | null = null;
  let fallback: Fallback | null = null;
  let humanState: { status: HumanEngineStatus; progress?: number; message?: string } = { status: human.status() };
  let book: Book | null = null;
  let bookRequested = false;
  const announced = new WeakSet<MoveRecord>();

  // Persona and commentary ----------------------------------------------------

  let persona: Persona = personaById(settings.persona) ?? PERSONAS[0];
  /** The bot's behaviour and lines, from bots/. */
  let profile: BotProfile = profileOf(persona.id);
  let commentator: PersonaCommentator = createCommentator(persona);
  /** Moves the commentator has seen, in order. */
  const commented = new WeakSet<MoveRecord>();
  let endSent = false;
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  let idle: { key: string; timer: ReturnType<typeof setTimeout> } | null = null;
  /** The player blundered this game and the bot has fullStrengthAfterBlunder: full strength until the game ends (kept through undo). */
  let fullStrength = false;
  /** The bot is waiting for the label of the player's last move (fullStrengthAfterBlunder). */
  let labelWait: { fen: string; until: number; timer: ReturnType<typeof setTimeout> } | null = null;

  const chatHost = document.createElement('div');
  chatHost.className = 'botchat';
  const chat = mountChatBubble(chatHost);
  chat.setMuted(!settings.commentary);

  /** The bot plays its own way (repertoire, forcing moves, info text) in its own style, and always at full strength. */
  const ownWay = () => settings.mode === 'bot' && (settings.style === persona.style || fullStrength);
  /** The bot picks its moves itself rather than by the plain style. */
  const ownMoves = () => ownWay() && (fullStrength || !!profile.forcing || profile.repertoire.length > 0);
  /** The Play tab text: the bot's own info while it plays its own way, else the style's. */
  const styleInfo = () => (ownWay() && profile.info ? profile.info : STYLE_INFO[settings.style](settings.rating));
  /** Pictures the user chose for personas (object URLs of resized images kept in IndexedDB). */
  const avatarStore = new AvatarStore();
  const ownAvatar = new Map<string, string>();
  const ownImg = (url: string) => `<img class="own-av" src="${esc(url)}" alt="" draggable="false">`;
  /**
   * The bot's avatar now: the user's picture if they chose one, else its own picture or placeholder.
   * For a bot with moods it follows the mood: evil uses the evil picture when bots.json has one, otherwise
   * the calm one with a red tint and glow (the same as for the user's picture). Uneasy uses the calm face.
   */
  const face = (): { html: string; tint: boolean } => {
    const mood = commentator.mood;
    const own = ownAvatar.get(persona.id);
    if (own) return { html: ownImg(own), tint: mood === 'evil' };
    return avatarView(persona, mood);
  };

  function say(ev: CommentEvent): void {
    if (settings.mode !== 'bot') return;
    const line = commentator.comment(ev);
    if (profile.fullStrengthAfterBlunder && commentator.userBlundered) fullStrength = true;
    if (line) chat.say(line, persona, face().html);
    renderPlayers();
  }

  function moveEvent(i: number): CommentEvent {
    const rec = store.moves[i];
    const white = (sc?: { cp?: number; mate?: number }) => (sc ? winChance(sc) : 50);
    const mover = (w: number) => (rec.color === 'white' ? w : 100 - w);
    const prev = i > 0 ? store.moves[i - 1].evalAfter : undefined;
    const san = rec.san;
    const kind = san.startsWith('O-O') ? 'castle' : san.includes('=') ? 'promotion' : /[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move';
    return {
      kind,
      by: rec.color === store.userColor ? 'user' : 'bot',
      san,
      quality: rec.label,
      opening: rec.opening?.name,
      winBefore: mover(white(prev)),
      winAfter: store.result(i).over ? undefined : mover(white(rec.evalAfter)),
      moveNumber: moveNumber(i).no,
    };
  }

  /** Marks every move so far as seen, e.g. after a restore or a mode change, so old moves get no lines. */
  function markAllCommented(): void {
    for (const m of store.moves) commented.add(m);
    endSent = store.result(store.moves.length - 1).over;
  }

  /** Sends one event per labelled move, in order, then the game end. */
  function pumpCommentary(): void {
    if (settings.mode !== 'bot') return;
    for (let i = 0; i < store.moves.length; i++) {
      const rec = store.moves[i];
      if (commented.has(rec)) continue;
      if (!rec.label || rec.provisional) break;
      commented.add(rec);
      say(moveEvent(i));
    }
    const last = store.moves.length - 1;
    const res = store.result(last);
    if (!res.over || endSent) return;
    if (store.moves.every((m) => commented.has(m))) {
      endSent = true;
      clearTimeout(endTimer);
      const result = res.result === '1/2-1/2' ? 'draw' : (res.result === '1-0') === (store.userColor === 'white') ? 'user-won' : 'bot-won';
      say({ kind: 'game-end', by: 'bot', result, reason: res.reason, moveNumber: moveNumber(last).no });
    } else if (endTimer === undefined) {
      endTimer = setTimeout(() => {
        endTimer = undefined;
        for (const m of store.moves) commented.add(m);
        pumpCommentary();
      }, END_WAIT_MS);
    }
  }

  function clearIdle(): void {
    if (idle) clearTimeout(idle.timer);
    idle = null;
  }

  /** Starts the hesitation timer when it becomes the player's turn; once per turn. */
  function scheduleIdle(): void {
    const fen = endFen();
    const userToMove = (fen.split(' ')[1] === 'b' ? 'black' : 'white') === store.userColor;
    if (settings.mode !== 'bot' || !userToMove || store.result(store.moves.length - 1).over) {
      clearIdle();
      return;
    }
    const key = `${store.moves.length}|${fen}`;
    if (idle?.key === key) return;
    clearIdle();
    idle = {
      key,
      timer: setTimeout(() => {
        if (idle?.key !== key) return;
        say({ kind: 'idle', by: 'user', moveNumber: store.moves.length ? moveNumber(store.moves.length - 1).no : 1 });
      }, IDLE_MS),
    };
  }

  function stopLabelWait(): void {
    if (labelWait) clearTimeout(labelWait.timer);
    labelWait = null;
  }

  /** A new game: the bot forgets the last blunder. Call before the store resets. */
  function resetGameState(): void {
    fullStrength = false;
    stopLabelWait();
    endSent = false;
    clearTimeout(endTimer);
    endTimer = undefined;
    clearIdle();
  }

  function gameStart(): void {
    markAllCommented();
    say({ kind: 'game-start', by: 'bot', moveNumber: 0 });
  }

  function selectPersona(p: Persona): void {
    persona = p;
    profile = profileOf(p.id);
    settings.style = p.style;
    if (p.style !== 'god') settings.rating = clampRating(p.rating);
    settings.persona = p.id;
    save();
    commentator = createCommentator(p);
    chat.clear();
    abortBot();
    resetGameState();
    gameStart();
    renderAll();
    preloadHuman();
    requestHuman();
    maybeBotMove();
  }

  // Sound -------------------------------------------------------------------

  const sound = new SoundPlayer({ enabled: settings.sound, volume: settings.volume, base: BASE + 'sounds/' });
  sound.preload();
  // Browsers allow audio only after a user gesture: the first press unlocks it.
  const unlockSound = () => sound.unlock();
  document.addEventListener('pointerdown', unlockSound, { capture: true });
  document.addEventListener('keydown', unlockSound, { capture: true });

  /** Sound for a move as it is played (never for history steps). */
  function moveSound(rec: MoveRecord): void {
    sound.play(moveSoundKind(rec.san));
    if (store.result().over) sound.play('end', 0.35);
  }

  /** Moves the cursor through the history with a soft tick. */
  function stepTo(index: number): void {
    const before = store.cursor;
    store.goto(index);
    if (store.cursor !== before) sound.play('tick');
  }

  const save = () => saveSettings(settings);
  const help = (): HelpToggles => settings.help[settings.mode];
  const endFen = () => (store.moves.length ? store.moves[store.moves.length - 1].fenAfter : store.startFen);
  const userTurn = () => settings.mode === 'manual' || store.turn() === store.userColor;

  function announce(text: string): void {
    const live = $('live');
    live.textContent = '';
    // A fresh text node so screen readers announce repeated messages too.
    setTimeout(() => (live.textContent = text), 30);
  }

  // Engine ------------------------------------------------------------------

  engine.onStatus((s, msg) => {
    $('engineBanner').hidden = s !== 'error';
    if (s === 'error') $('engineMsg').textContent = `Analysis engine failed to start${msg ? ` (${msg})` : ''}.`;
    renderAnalysis();
  });
  $('engineRetry').addEventListener('click', () => {
    engine
      .start()
      .then(() => onPosition())
      .catch(() => {});
  });

  /** Lines the engine searches: the setting, but at least 3 while the hint arrows are on. */
  const analysisMultiPv = () => (help().hint ? Math.max(settings.multiPv, MAX_ARROWS) : settings.multiPv);
  let analysisPv = 0;

  function startAnalysis(): void {
    const fen = store.fen;
    if (store.result().over) {
      engine.stopAnalysis();
      return;
    }
    if (analysis?.fen !== fen) analysis = null;
    analysisPv = analysisMultiPv();
    engine.analyse(fen, analysisPv, (lines, complete) => {
      if (store.fen !== fen) return;
      analysis = { fen, lines };
      // Drawn at most once a frame: the engine reports far more often than the screen changes.
      analysisDraw = { fen, lines, complete: complete || (analysisDraw?.fen === fen && analysisDraw.complete) };
      // A hidden page gets no frames; the coach still labels moves there.
      analysisFrame ||= document.hidden ? window.setTimeout(drawAnalysis, 100) : requestAnimationFrame(drawAnalysis);
    });
  }

  let analysisDraw: { fen: string; lines: Line[]; complete: boolean } | null = null;
  let analysisFrame = 0;

  function drawAnalysis(): void {
    analysisFrame = 0;
    const d = analysisDraw;
    analysisDraw = null;
    if (!d || store.fen !== d.fen) return;
    renderEval();
    // Arrows are redrawn only when the stabiliser changes them, not on every info line.
    if (stable.update(d.fen, d.lines, d.complete, MAX_ARROWS)) renderShapes();
    if (tab === 'analysis') renderAnalysis();
    if (store.moves.some((m) => !m.label || m.provisional)) coachUpdate();
  }

  /** Restarts analysis with fresh arrows, e.g. after the number of lines changed. */
  function restartAnalysis(): void {
    analysis = null;
    stable.reset();
    startAnalysis();
    renderShapes();
    renderAnalysis();
  }

  function requestThreat(): void {
    const fen = store.fen;
    if (threat?.fen !== fen) threat = null;
    engine.cancel('threat');
    if (!help().threat || store.result().over || !userTurn()) return;
    const nf = nullMoveFen(fen);
    if (!nf) return;
    engine
      .search('threat', { fen: nf, go: 'go depth 12 movetime 150', multiPv: 1 })
      .then((r) => {
        if (store.fen === fen && r.best) {
          threat = { fen, uci: r.best };
          renderShapes();
        }
      })
      .catch(() => {});
  }

  function requestHuman(): void {
    const fen = store.fen;
    if (humanTop?.fen !== fen) humanTop = null;
    if (!help().humanArrow || human.status() !== 'ready' || store.result().over) return;
    human
      .policy(fen, settings.rating, settings.rating)
      .then((p) => {
        if (store.fen === fen && p.moves[0]) {
          humanTop = { fen, uci: p.moves[0].uci };
          renderShapes();
        }
      })
      .catch((e) => console.error('[chss] human move arrow:', e));
  }

  function loadHuman(): void {
    human
      .load()
      .then(() => {
        fallback = null;
        requestHuman();
        maybeBotMove();
      })
      .catch((e) => {
        if (/disposed/.test(String((e as Error)?.message))) return;
        console.error('[chss] human model:', e);
        humanState = { status: 'error', message: (e as Error)?.message ?? String(e) };
        renderPlayTab();
      });
  }

  /** Set once the human model has loaded on this device: it is saved here, so loading it again costs no download. */
  const HUMAN_LOADED_KEY = 'chss.maia.loaded';
  const humanLoadedBefore = (): boolean => {
    try {
      return localStorage.getItem(HUMAN_LOADED_KEY) === '1';
    } catch {
      return false;
    }
  };

  /**
   * Starts loading the human model as soon as a Maia style is chosen, so the
   * download and the start overlap the player's first move instead of
   * delaying the bot's first reply. At startup only when it costs no
   * download (bundled, or loaded here before). Not after Cancel or a failure:
   * those wait for the player's Retry.
   */
  function preloadHuman(startup = false): void {
    if (settings.mode !== 'bot' || !MAIA_STYLES.includes(settings.style)) return;
    if (fallback || human.status() !== 'idle') return;
    if (startup && MAIA_SOURCE.kind !== 'bundled' && !humanLoadedBefore()) return;
    loadHuman();
  }

  human.onStatus((status, progress, message) => {
    humanState = { status, progress, message };
    renderPlayTab();
    if (status === 'ready') {
      try {
        localStorage.setItem(HUMAN_LOADED_KEY, '1');
      } catch {
        // No localStorage: the next start loads the model when it is first needed.
      }
      requestHuman();
    }
  });

  // Coach and book ------------------------------------------------------------

  function coachUpdate(): void {
    const live = store.result().over ? null : store.fen;
    if (coach.update(live)) store.annotate();
  }

  function ensureBook(): void {
    if (bookRequested || store.moves.length === 0) return;
    bookRequested = true;
    loadBook(BASE + 'openings.json')
      .then((b) => {
        book = b;
        coach.book = b;
        // Labels made before the book arrived are recomputed.
        for (const m of store.moves) {
          m.label = undefined;
          m.provisional = undefined;
        }
        coachUpdate();
        renderAnalysis();
      })
      .catch((e) => {
        bookRequested = false;
        console.error('[chss] opening book:', e);
      });
  }

  // Bot -----------------------------------------------------------------------

  function abortBot(): void {
    botAbort?.abort();
    botAbort = null;
    thinking = false;
    botFen = null;
    botPending = null;
  }

  function effectiveFallback(): Fallback | null {
    return settings.style === 'god' ? null : fallback;
  }

  function maybeBotMove(): void {
    if (settings.mode !== 'bot' || setup.active || preview) return;
    if (!store.atEnd || store.result().over || store.turn() === store.userColor) return;
    const fen = store.fen;
    if (botPending?.fen === fen) {
      const uci = botPending.uci;
      botPending = null;
      playBot(uci);
      return;
    }
    if (thinking && botFen === fen) return;
    // A bot with fullStrengthAfterBlunder replies once the coach has judged the player's move: one blunder and it plays full strength.
    const watchBlunders = profile.fullStrengthAfterBlunder;
    if (watchBlunders && !fullStrength && store.moves.some((m) => m.color === store.userColor && m.label === 'blunder' && !m.provisional)) fullStrength = true;
    if (watchBlunders && !fullStrength) {
      const last = store.moves[store.moves.length - 1];
      if (last && last.color === store.userColor && (!last.label || last.provisional)) {
        if (labelWait?.fen !== fen) {
          stopLabelWait();
          labelWait = { fen, until: Date.now() + LABEL_WAIT_MS, timer: setTimeout(maybeBotMove, LABEL_WAIT_MS) };
          renderPlayers();
          return;
        }
        if (Date.now() < labelWait.until) return;
      }
    }
    stopLabelWait();
    botAbort?.abort();
    const ctrl = new AbortController();
    botAbort = ctrl;
    thinking = true;
    botFen = fen;
    renderPlayers();
    const seen = new Set([bookKey(store.startFen), ...store.moves.map((m) => bookKey(m.fenAfter))]);
    const job = ownMoves()
      ? bot.ownMove(fen, profile, { full: fullStrength, seen, style: settings.style, rating: settings.rating, fallback: effectiveFallback() }, ctrl.signal)
      : bot.move(fen, settings.style, settings.rating, effectiveFallback(), ctrl.signal);
    job
      .then((m) => {
        if (ctrl.signal.aborted) return;
        thinking = false;
        botFen = null;
        if (store.fen === fen && store.atEnd && !setup.active && !preview) playBot(m.uci);
        else if (endFen() === fen) botPending = { fen, uci: m.uci };
        renderPlayers();
      })
      .catch((e) => {
        if (ctrl.signal.aborted || (e as Error)?.name === 'AbortError') return;
        thinking = false;
        botFen = null;
        renderPlayers();
        if (e instanceof HumanUnavailableError) {
          humanState = { status: 'error', message: e.message };
          if (!fallback) {
            fallback = 'limited';
            announce(`The human model is not available. The bot plays Stockfish at limited strength instead.`);
          }
          renderPlayTab();
          maybeBotMove();
          return;
        }
        if ((e as Error)?.message === 'cancelled') return;
        if (e instanceof EngineStuckError) {
          // The engine was restarted: try once more on its own, then tell the player.
          if (botStuckFen !== fen) {
            botStuckFen = fen;
            maybeBotMove();
            return;
          }
          botStuckFen = null;
          notice(`${e.message} The bot has not moved.`, {
            label: 'Try again',
            run: () => {
              $('toast').hidden = true;
              maybeBotMove();
            },
          });
          return;
        }
        console.error('[chss] bot:', e);
        notice(`The bot could not find a move: ${(e as Error)?.message ?? e}`, {
          label: 'Try again',
          run: () => {
            $('toast').hidden = true;
            maybeBotMove();
          },
        });
      });
  }

  /** True while the bot's move is being played (its position keeps the player's premove). */
  let landingBotMove = false;

  function playBot(uci: Uci): void {
    landingBotMove = true;
    let rec;
    try {
      rec = store.play(uci);
    } finally {
      landingBotMove = false;
    }
    if (rec) {
      moveSound(rec);
      announce(`${persona.name} played ${rec.san}.`);
      // The player's premove is played the moment the bot's move lands, or dropped if it is not legal now.
      const pre = board.premove;
      if (pre && !board.playPremove()) announce(`Premove ${pre[0]} to ${pre[1]} is not legal; cancelled.`);
    }
  }

  /** The colour the player may premove: theirs, while the bot is to move at the end of a game. */
  function premoveColor(): Color | undefined {
    if (!settings.premoves || settings.mode !== 'bot' || !store.atEnd || store.result().over) return undefined;
    return store.turn() === store.userColor ? undefined : store.userColor;
  }

  // Store events --------------------------------------------------------------

  /** Engine and coach work after a history step waits this long, so only the step the player stops on starts it. */
  const STEP_SETTLE_MS = 150;
  /**
   * While the player taps through the history in a rhythm (steps less than
   * this far apart), the work waits this long instead: it would otherwise start
   * between two taps and land on the next one.
   */
  const STEP_RHYTHM_MS = 400;
  /** A step this soon after the last one shows its position at once: the last slide would not have finished. */
  const STEP_ANIMATE_GAP_MS = 200;
  let stepTimer: ReturnType<typeof setTimeout> | undefined;
  let lastStepAt = -Infinity;

  /**
   * A step through the history: the board, the current move and the eval bar
   * change at once; analysis, threat, human arrow and coach start once the
   * player stops stepping.
   */
  function onStep(): void {
    preview = null;
    board.cancelPremove();
    // The old position's analysis stops now; its lines would be dropped anyway.
    engine.stopAnalysis();
    engine.cancel('threat');
    analysisDraw = null;
    const now = performance.now();
    const gap = now - lastStepAt;
    renderBoard(gap >= STEP_ANIMATE_GAP_MS);
    lastStepAt = now;
    renderEval();
    renderHistory();
    renderFeedback();
    renderAnalysis();
    renderPreviewBar();
    clearTimeout(stepTimer);
    stepTimer = setTimeout(afterStep, gap < STEP_RHYTHM_MS ? STEP_RHYTHM_MS : STEP_SETTLE_MS);
  }

  function afterStep(): void {
    stepTimer = undefined;
    startAnalysis();
    requestThreat();
    requestHuman();
    coachUpdate();
    renderShapes();
    maybeBotMove();
  }

  function onPosition(): void {
    if (store.lastChange === 'step') {
      onStep();
      return;
    }
    clearTimeout(stepTimer);
    stepTimer = undefined;
    preview = null;
    // A new game, a takeback or a jump in the history drops a premove; the bot's move keeps it.
    if (!landingBotMove) board.cancelPremove();
    if (thinking && botFen !== endFen()) abortBot();
    if (botPending && botPending.fen !== endFen()) botPending = null;
    startAnalysis();
    requestThreat();
    requestHuman();
    ensureBook();
    coachUpdate();
    pumpCommentary();
    scheduleIdle();
    renderAll();
    maybeBotMove();
  }

  store.on((e) => {
    if (e === 'position') onPosition();
    else {
      renderHistory();
      renderFeedback();
      renderShapes();
      renderGameOver();
      const last = store.moves[store.moves.length - 1];
      if (last?.label && !last.provisional && !announced.has(last)) {
        announced.add(last);
        const t = feedbackText(last);
        announce(`${t.title} ${t.detail}`);
      }
      pumpCommentary();
      if (labelWait?.fen === store.fen) maybeBotMove();
    }
  });

  board.onMove((uci) => {
    if (!userTurn() && store.atEnd) {
      sound.play('illegal');
      renderBoard();
      return;
    }
    const rec = store.play(uci);
    if (!rec) {
      sound.play('illegal');
      renderBoard();
      return;
    }
    moveSound(rec);
    if (settings.mode === 'bot') announce(`You played ${rec.san}.`);
  });

  // Rendering -----------------------------------------------------------------

  /** Brush and edge for an arrow; engine best moves come in ranks 1 to 3. */
  const ARROW_STYLE: Record<string, { brush: string; edge: string; width: number }> = {
    best: { brush: 'best', edge: 'edge', width: 15 },
    best2: { brush: 'best2', edge: 'edge2', width: 13 },
    best3: { brush: 'best3', edge: 'edge3', width: 10 },
    threat: { brush: 'threat', edge: 'edge', width: 12 },
    human: { brush: 'human', edge: 'edge', width: 12 },
  };
  const rankBrush = (rank: number) => (rank <= 1 ? 'best' : rank === 2 ? 'best2' : 'best3');

  function arrow(uci: Uci, kind: string): DrawShape[] {
    const m = parseUci(uci);
    if (!m) return [];
    const st = ARROW_STYLE[kind];
    return [
      { orig: m.from as Key, dest: m.to as Key, brush: st.edge, modifiers: { lineWidth: st.width } },
      { orig: m.from as Key, dest: m.to as Key, brush: st.brush },
    ];
  }

  function shapes(): DrawShape[] {
    const out: DrawShape[] = [];
    const fen = store.fen;
    const h = help();
    if (!store.result().over) {
      const mine = settings.mode === 'manual' || store.turn() === store.userColor;
      if (h.hint && mine && stable.position === fen) {
        // Weakest first, so rank 1 is drawn on top; threat and human arrows come after.
        for (const a of [...stable.arrows].reverse()) out.push(...arrow(a.uci, rankBrush(a.rank)));
      }
      if (h.threat && threat?.fen === fen) out.push(...arrow(threat.uci, 'threat'));
      if (h.humanArrow && mine && humanTop?.fen === fen) out.push(...arrow(humanTop.uci, 'human'));
    }
    const cur = store.current;
    if (settings.labels && cur?.label) out.push({ orig: cur.uci.slice(2, 4) as Key, customSvg: { html: badgeSvg(cur.label) } });
    return out;
  }

  function renderShapes(): void {
    if (setup.active) return;
    board.setShapes(preview ? preview.shapes : shapes());
  }

  function renderBoard(animate = true): void {
    if (setup.active) return;
    $('board').parentElement!.classList.toggle('board-preview', !!preview);
    if (preview) {
      board.set({ fen: preview.fen, orientation, lastMove: preview.lastMove, showDests: false });
      board.setShapes(preview.shapes);
      return;
    }
    const cur = store.current;
    let movable: Color | 'both' | undefined;
    if (!store.result().over) {
      if (settings.mode === 'manual') movable = 'both';
      else if (store.turn() === store.userColor) movable = store.userColor;
    }
    board.set({
      fen: store.fen,
      orientation,
      lastMove: cur ? [cur.uci.slice(0, 2), cur.uci.slice(2, 4)] : undefined,
      movable,
      premove: premoveColor(),
      showDests: settings.dots,
      animate,
    });
    board.setShapes(shapes());
  }

  function renderEval(): void {
    const el = $('evalbar');
    const part = el.querySelector<HTMLElement>('.white-part')!;
    const txtEl = el.querySelector<HTMLElement>('.ev-txt')!;
    const horizontal = el.classList.contains('h');
    const res = store.result();
    let pct: number;
    let txt: string;
    let label: string;
    if (res.over) {
      pct = res.result === '1-0' ? 100 : res.result === '0-1' ? 0 : 50;
      txt = res.result === '1/2-1/2' ? '½-½' : res.result;
      label = `Game over, ${RESULT_TEXT[res.result]}`;
    } else if (analysis?.fen === store.fen && analysis.lines[0]) {
      const s = toWhite(analysis.lines[0], store.turn() === 'white');
      pct = winChance(s);
      txt = s.mate !== undefined ? formatScore(s).replace('-', '') : ((s.cp ?? 0) >= 0 ? '+' : '-') + (Math.abs(s.cp ?? 0) / 100).toFixed(1);
      label = `Evaluation ${formatScore(s)}`;
    } else {
      return;
    }
    const whiteAhead = pct >= 50;
    part.style[horizontal ? 'width' : 'height'] = pct + '%';
    part.style[horizontal ? 'height' : 'width'] = '';
    txtEl.textContent = txt;
    txtEl.className = 'ev-txt ' + (whiteAhead ? 'on-white' : 'on-black');
    el.classList.toggle('flip', orientation === 'black');
    el.setAttribute('aria-label', label);
  }

  function moveNumber(i: number): { no: number; white: boolean } {
    const parts = store.startFen.split(' ');
    const startNo = parseInt(parts[5], 10) || 1;
    const offset = parts[1] === 'b' ? 1 : 0;
    return { no: startNo + Math.floor((i + offset) / 2), white: (i + offset) % 2 === 0 };
  }

  /** The move list as drawn: one entry per move button, to update it in place. */
  interface HistoryItem {
    rec: MoveRecord;
    btn: HTMLButtonElement;
    /** The move number before the button, if any. */
    no?: HTMLElement;
    sig: string;
  }
  let historyItems: HistoryItem[] = [];
  let historyStart = '';
  let historyCur: HTMLButtonElement | null = null;

  const historySig = (m: MoveRecord) => `${m.label ?? ''}|${m.provisional ? 1 : 0}`;

  function historyLabel(m: MoveRecord, i: number): string {
    const { no, white } = moveNumber(i);
    return `${no}${white ? '.' : '…'} ${m.san}${m.label ? `, ${LABEL_NAME[m.label]}` : ''}`;
  }

  function historyButtonHTML(m: MoveRecord, i: number): string {
    const { no, white } = moveNumber(i);
    const mno = white ? `<span class="mno">${no}.</span>` : i === 0 ? `<span class="mno">${no}…</span>` : '';
    return `${mno}<button type="button" class="mv" data-i="${i}" aria-label="${esc(historyLabel(m, i))}">${m.label ? badgeHTML(m.label, 14, m.provisional) : ''}${esc(m.san)}</button>`;
  }

  /**
   * Updates the move list in place: moves taken back are removed, new moves
   * appended, changed labels redrawn, and the current move marked. A step
   * through the history only moves the mark.
   */
  function renderHistory(): void {
    const el = $('history');
    const moves = store.moves;
    if (!moves.length) {
      if (historyItems.length || !el.querySelector('.empty')) el.innerHTML = '<span class="empty">No moves yet.</span>';
      historyItems = [];
      historyCur = null;
    } else {
      if (historyStart !== store.startFen || !historyItems.length) {
        el.innerHTML = '';
        historyItems = [];
        historyCur = null;
        historyStart = store.startFen;
      }
      // Keep the moves that are still the same records; drop the rest.
      let keep = 0;
      while (keep < historyItems.length && keep < moves.length && historyItems[keep].rec === moves[keep]) keep++;
      for (const item of historyItems.splice(keep)) {
        item.no?.remove();
        item.btn.remove();
        if (historyCur === item.btn) historyCur = null;
      }
      for (let i = 0; i < keep; i++) {
        const item = historyItems[i];
        const sig = historySig(item.rec);
        if (sig === item.sig) continue;
        item.sig = sig;
        item.btn.innerHTML = `${item.rec.label ? badgeHTML(item.rec.label, 14, item.rec.provisional) : ''}${esc(item.rec.san)}`;
        item.btn.setAttribute('aria-label', historyLabel(item.rec, i));
      }
      if (keep < moves.length) {
        let html = '';
        for (let i = keep; i < moves.length; i++) html += historyButtonHTML(moves[i], i);
        const tpl = document.createElement('template');
        tpl.innerHTML = html;
        const frag = tpl.content;
        let no: HTMLElement | undefined;
        for (const node of Array.from(frag.children) as HTMLElement[]) {
          if (node.classList.contains('mno')) {
            no = node;
            continue;
          }
          const i = +node.dataset.i!;
          historyItems.push({ rec: moves[i], btn: node as HTMLButtonElement, no, sig: historySig(moves[i]) });
          no = undefined;
        }
        el.querySelector('.empty')?.remove();
        el.appendChild(frag);
      }
      const cur = store.cursor >= 0 ? (historyItems[store.cursor]?.btn ?? null) : null;
      if (cur !== historyCur) {
        if (historyCur) {
          historyCur.classList.remove('cur');
          historyCur.removeAttribute('aria-current');
        }
        if (cur) {
          cur.classList.add('cur');
          cur.setAttribute('aria-current', 'true');
        }
        historyCur = cur;
      }
      // The scroll reads the layout: it waits for the frame, after the board and the panels have changed.
      historyScrollFrame ||= requestAnimationFrame(scrollHistory);
    }
    ($('navFirst') as HTMLButtonElement).disabled = store.cursor < 0;
    ($('navPrev') as HTMLButtonElement).disabled = store.cursor < 0;
    ($('navNext') as HTMLButtonElement).disabled = store.atEnd;
    ($('navLast') as HTMLButtonElement).disabled = store.atEnd;
  }

  let historyScrollFrame = 0;

  /** Centres the current move in the move list. */
  function scrollHistory(): void {
    historyScrollFrame = 0;
    const el = $('history');
    const cur = historyCur;
    if (cur?.isConnected) el.scrollLeft = cur.offsetLeft - el.clientWidth / 2 + cur.offsetWidth / 2;
    else el.scrollLeft = 0;
  }

  function renderFeedback(): void {
    const rec = store.current;
    const badge = $('fbBadge');
    const best = $<HTMLButtonElement>('fbShowBest');
    best.hidden = true;
    if (!rec) {
      badge.innerHTML = '';
      $('fbTitle').textContent = store.result().over ? 'Game over.' : userTurn() ? 'Your move.' : 'Bot to move.';
      $('fbDetail').textContent = 'Make a move on the board or type one below.';
      return;
    }
    const t = feedbackText(rec);
    badge.innerHTML = rec.label ? badgeHTML(rec.label, 26, rec.provisional) : '';
    $('fbTitle').textContent = t.title;
    let detail = t.detail;
    if (rec.provisional) detail += ' Checking…';
    const res = store.result();
    if (res.over && store.atEnd) detail = `${detail} ${res.reason === 'checkmate' ? 'Checkmate.' : `Draw by ${res.reason}.`}`.trim();
    $('fbDetail').textContent = detail;
    best.hidden = !(rec.label && BAD_LABELS.includes(rec.label) && rec.bestBefore);
  }

  function renderGameOver(): void {
    const el = $('gameOver');
    const res = store.result(store.moves.length - 1);
    if (!res.over) {
      el.hidden = true;
      return;
    }
    const counts = labelCounts(store.moves);
    const order: Label[] = ['book', 'brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'miss'];
    const rows = order
      .filter((l) => counts.white[l] || counts.black[l])
      .map((l) => `<tr><th scope="row">${badgeHTML(l, 16)} ${LABEL_NAME[l]}</th><td class="n">${counts.white[l] ?? 0}</td><td class="n">${counts.black[l] ?? 0}</td></tr>`)
      .join('');
    const why = res.reason === 'checkmate' ? 'Checkmate' : res.reason[0].toUpperCase() + res.reason.slice(1);
    el.innerHTML = `<h2>${why}. ${RESULT_TEXT[res.result]} (${res.result === '1/2-1/2' ? '½-½' : res.result}).</h2>${
      rows ? `<table><caption class="sr-only">Move labels per side</caption><thead><tr><th scope="col">Label</th><th scope="col">White</th><th scope="col">Black</th></tr></thead><tbody>${rows}</tbody></table>` : ''
    }`;
    el.hidden = false;
  }

  function renderPlayers(): void {
    const top = orientation === 'white' ? 'black' : 'white';
    const bottom = orientation;
    const fill = (id: string, color: Color) => {
      const el = $(id);
      const isBot = settings.mode === 'bot' && color !== store.userColor;
      const isYou = settings.mode === 'bot' && color === store.userColor;
      el.classList.toggle('you', isYou);
      el.classList.toggle('bot', isBot);
      const av = el.querySelector<HTMLElement>('.av')!;
      av.classList.toggle('av-img', isBot);
      if (isBot) {
        el.style.setProperty('--pc-color', persona.color);
        if (chatHost.parentElement !== el) el.appendChild(chatHost);
      }
      const nm = el.querySelector<HTMLElement>('.nm')!;
      const th = el.querySelector<HTMLElement>('.thinking')!;
      const cname = color === 'white' ? 'White' : 'Black';
      if (isBot) {
        const fb = effectiveFallback();
        const detail =
          fullStrength
            ? 'full strength'
            : ownWay() && profile.tag
              ? `${settings.style === 'god' ? 'max' : settings.rating} · ${profile.tag}`
              : settings.style === 'god' || fb === 'god'
                ? 'God · Stockfish'
                : fb === 'limited'
                  ? `${settings.rating} · Stockfish limited`
                  : `${settings.rating} · ${settings.style[0].toUpperCase()}${settings.style.slice(1)}`;
        const f = face();
        if (av.dataset.html !== f.html) {
          av.innerHTML = f.html; // Static markup: the bot's picture or placeholder, or an <img> of a local blob URL.
          av.dataset.html = f.html;
        }
        av.dataset.mood = profile.moods ? commentator.mood : '';
        av.classList.toggle('av-own', ownAvatar.has(persona.id));
        av.classList.toggle('av-tint', f.tint);
        nm.innerHTML = `${esc(persona.name)} <span class="rt">(${esc(detail)})</span>`;
      } else if (isYou) {
        delete av.dataset.html;
        av.classList.remove('av-own', 'av-tint');
        av.textContent = 'Y';
        nm.innerHTML = `You <span class="rt">(${cname})</span>`;
      } else {
        delete av.dataset.html;
        av.classList.remove('av-own', 'av-tint');
        av.textContent = cname[0];
        nm.textContent = cname;
      }
      th.hidden = !(isBot && (thinking || !!labelWait));
    };
    fill('playerTop', top);
    fill('playerBottom', bottom);
    chatHost.hidden = settings.mode !== 'bot' || !settings.commentary;
    $('modeChip').textContent = settings.mode === 'bot' ? 'Play vs bot' : 'Manual · both sides';
  }

  function setPressed(sel: string, attr: string, value: string): void {
    document.querySelectorAll<HTMLButtonElement>(sel).forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value)));
  }

  function renderPlayTab(): void {
    setPressed('[data-mode]', 'data-mode', settings.mode);
    setPressed('[data-color]', 'data-color', settings.userColor);
    setPressed('[data-style]', 'data-style', settings.style);
    $('botControls').hidden = settings.mode !== 'bot';
    $('styleInfo').textContent = styleInfo();
    const range = $<HTMLInputElement>('ratingRangeInput');
    const num = $<HTMLInputElement>('ratingNum');
    range.disabled = num.disabled = settings.style === 'god';
    if (document.activeElement !== num) num.value = String(settings.rating);
    range.value = String(settings.rating);
    document.querySelectorAll<HTMLButtonElement>('[data-help]').forEach((b) => b.setAttribute('aria-checked', String(help()[b.dataset.help as keyof HelpToggles])));

    // Human model status
    const box = $('maiaBox');
    const msg = $('maiaMsg');
    const prog = $('maiaProgress');
    const actions = $('maiaActions');
    const maiaStyle = MAIA_STYLES.includes(settings.style);
    const s = humanState.status;
    box.classList.remove('bad');
    prog.hidden = true;
    actions.innerHTML = '';
    const savedNote = s === 'ready' && !!humanState.message;
    box.hidden = !(
      (settings.mode === 'bot' && maiaStyle && (s === 'downloading' || s === 'loading' || s === 'error' || fallback)) ||
      (savedNote && (maiaStyle || help().humanArrow))
    );
    if (savedNote && !fallback) {
      msg.textContent = humanState.message!;
    } else if (s === 'downloading') {
      msg.textContent = `Downloading the human model (${MAIA_DOWNLOAD_SIZE})… ${Math.round(humanState.progress ?? 0)}%`;
      prog.hidden = false;
      (prog.firstElementChild as HTMLElement).style.width = `${humanState.progress ?? 0}%`;
      actions.innerHTML = '<button type="button" class="btn sm" data-maia="cancel">Cancel</button>';
    } else if (s === 'loading') {
      msg.textContent = 'Starting the human model…';
    } else if (s === 'error' || fallback) {
      box.classList.add('bad');
      const raw = (humanState.message ?? '').trim();
      const why = !raw ? 'The human model is not available.' : /[.!?]$/.test(raw) ? raw : `The human model is not available (${raw}).`;
      const now =
        fallback === 'god' ? 'The bot now plays God (Stockfish, full strength).' : fallback === 'limited' ? `The bot now plays Stockfish at limited strength, about ${Math.max(engine.eloRange[0], settings.rating)}.` : '';
      msg.textContent = `${why} ${now}`.trim();
      actions.innerHTML =
        `<button type="button" class="btn sm" data-maia="limited" aria-pressed="${fallback === 'limited'}">Stockfish (limited)</button>` +
        `<button type="button" class="btn sm" data-maia="god" aria-pressed="${fallback === 'god'}">God</button>` +
        '<button type="button" class="btn sm" data-maia="retry">Retry</button>';
      if (settings.rating < engine.eloRange[0] && fallback === 'limited')
        msg.textContent += ` Stockfish's weakest setting is about ${engine.eloRange[0]}.`;
    }

    const note = $('humanArrowNote');
    const wantArrow = help().humanArrow;
    note.hidden = !wantArrow || s === 'ready';
    if (!note.hidden) {
      if (s === 'error') note.innerHTML = `Human move arrow unavailable: ${esc(humanState.message ?? 'model failed to load')}.`;
      else if (s === 'downloading' || s === 'loading') note.textContent = 'Human move arrow: loading the model…';
      else
        note.innerHTML = `The human move arrow needs the human model${MAIA_SOURCE.kind === 'bundled' ? '' : ` (${MAIA_DOWNLOAD_SIZE} download)`}. <button type="button" class="btn sm" data-maia="load">Load model</button>`;
    }
    renderPlayers();
  }

  function renderAnalysis(): void {
    if (tab !== 'analysis') return;
    const res = store.result();
    const fen = store.fen;
    $<HTMLInputElement>('anFen').value = fen;
    const op = [...store.moves.slice(0, store.cursor + 1)].reverse().find((m) => m.opening)?.opening ?? book?.lookup(fen);
    $('anOpening').textContent = op ? `${op.eco} ${op.name}` : '';
    const linesEl = $('anLines');
    if (res.over) {
      $('anEval').textContent = res.result === '1/2-1/2' ? '½-½' : res.result;
      $('anDepth').textContent = res.reason === 'checkmate' ? 'Checkmate' : `Draw: ${res.reason}`;
      linesEl.innerHTML = '<div class="empty">The game is over.</div>';
      return;
    }
    if (engine.status === 'error') {
      $('anEval').textContent = '…';
      $('anDepth').textContent = 'Engine not running';
      linesEl.innerHTML = '';
      return;
    }
    if (analysis?.fen !== fen || !analysis.lines.length) {
      $('anEval').textContent = '…';
      $('anDepth').textContent = engine.status === 'starting' ? 'Engine starting…' : 'Analysing…';
      linesEl.innerHTML = '';
      return;
    }
    const whiteToMove = store.turn() === 'white';
    const lines = analysis.lines.slice(0, settings.multiPv);
    $('anEval').textContent = formatScore(toWhite(lines[0], whiteToMove));
    $('anDepth').textContent = `Depth ${Math.min(...lines.map((l) => l.depth))} · Stockfish 19 lite`;
    const parts = fen.split(' ');
    const startNo = parseInt(parts[5], 10) || 1;
    linesEl.innerHTML = lines
      .map((l, li) => {
        const s = toWhite(l, whiteToMove);
        const good = s.mate !== undefined ? s.mate > 0 : (s.cp ?? 0) >= 0;
        const c = new Chess(fen);
        let html = '';
        let no = startNo;
        let white = whiteToMove;
        for (let k = 0; k < Math.min(l.pv.length, 12); k++) {
          const m = parseUci(l.pv[k]);
          if (!m) break;
          let san: string;
          try {
            san = c.move(m).san;
          } catch {
            break;
          }
          if (white) html += `<span class="no">${no}.</span>`;
          else if (k === 0) html += `<span class="no">${no}…</span>`;
          html += `<button type="button" data-line="${li}" data-k="${k}">${esc(san)}</button>`;
          if (!white) no++;
          white = !white;
        }
        const rank = stable.position === fen ? stable.rankOf(l.pv[0]) : 0;
        const rk = rank
          ? `<span class="rk rk${rank}" title="Arrow rank ${rank}" aria-label="Arrow rank ${rank}">${rank}</span>`
          : '<span class="rk rk0" aria-hidden="true"></span>';
        return `<div class="ln">${rk}<span class="sc ${good ? 'w' : 'b'}">${formatScore(s)}</span><span class="pv">${html}</span></div>`;
      })
      .join('');
  }

  function renderSettingsTab(): void {
    setPressed('[data-theme]', 'data-theme', settings.theme);
    applyPieces();
    document.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((b) => b.setAttribute('aria-checked', String(settings[b.dataset.set as 'dots'])));
    $<HTMLSelectElement>('multiPv').value = String(settings.multiPv);
    $<HTMLInputElement>('volume').value = String(Math.round(settings.volume * 100));
    $<HTMLInputElement>('volume').disabled = !settings.sound;
    renderMute();
    document.body.classList.toggle('theme-blue', settings.theme === 'blue');
    document.body.classList.toggle('body-noeval', !settings.evalBar);
    document.body.classList.toggle('no-dots', !settings.dots);
  }

  function renderPreviewBar(): void {
    $('previewBar').hidden = !preview;
    if (preview) $('previewText').textContent = preview.text;
  }

  function renderAll(): void {
    renderBoard();
    renderEval();
    renderHistory();
    renderFeedback();
    renderGameOver();
    renderPlayTab();
    renderAnalysis();
    renderPreviewBar();
  }

  // Preview -------------------------------------------------------------------

  function showPreview(p: typeof preview): void {
    preview = p;
    renderBoard();
    renderPreviewBar();
    if (!p) maybeBotMove();
  }

  $('previewBack').addEventListener('click', () => showPreview(null));

  $('anLines').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-line]');
    if (!b || !analysis) return;
    const line = analysis.lines[+b.dataset.line!];
    const k = +b.dataset.k!;
    const c = new Chess(analysis.fen);
    const sans: string[] = [];
    let last: [string, string] | undefined;
    for (let i = 0; i <= k; i++) {
      const m = parseUci(line.pv[i]);
      if (!m) break;
      sans.push(c.move(m).san);
      last = [m.from, m.to];
    }
    showPreview({ fen: c.fen(), lastMove: last, shapes: [], text: `Previewing ${sans.join(' ')}` });
  });

  $('fbShowBest').addEventListener('click', () => {
    const rec = store.current;
    if (!rec?.bestBefore) return;
    showPreview({
      fen: rec.fenBefore,
      shapes: arrow(rec.bestBefore.uci, 'best'),
      text: `Best was ${rec.bestBefore.san}, ${formatScore(rec.bestBefore)}.`,
    });
    announce(`Best was ${rec.bestBefore.san}, ${formatScore(rec.bestBefore)}.`);
  });

  // Controls ------------------------------------------------------------------

  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = b.dataset.mode as Mode;
      if (m === settings.mode) return;
      settings.mode = m;
      store.mode = m;
      save();
      if (m === 'manual') abortBot();
      else markAllCommented();
      if (analysisMultiPv() !== analysisPv) restartAnalysis();
      requestThreat();
      preloadHuman();
      requestHuman();
      renderAll();
      maybeBotMove();
    }),
  );

  document.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) =>
    b.addEventListener('click', () => {
      settings.userColor = b.dataset.color as typeof settings.userColor;
      save();
      renderPlayTab();
    }),
  );

  document.querySelectorAll<HTMLButtonElement>('[data-style]').forEach((b) =>
    b.addEventListener('click', () => {
      settings.style = b.dataset.style as BotStyle;
      save();
      preloadHuman();
      renderPlayTab();
    }),
  );

  const range = $<HTMLInputElement>('ratingRangeInput');
  const num = $<HTMLInputElement>('ratingNum');
  range.min = num.min = String(RATING_MIN);
  range.max = num.max = String(RATING_MAX);
  $('ratingRange').textContent = `(${RATING_MIN} to ${RATING_MAX})`;
  num.setAttribute('aria-describedby', 'ratingRange');
  range.addEventListener('input', () => {
    settings.rating = clampRating(range.value);
    num.value = String(settings.rating);
    $('styleInfo').textContent = styleInfo();
  });
  range.addEventListener('change', () => {
    save();
    renderPlayTab();
    requestHuman();
  });
  num.addEventListener('change', () => {
    const typed = num.value;
    settings.rating = clampRating(typed);
    num.value = String(settings.rating);
    if (String(settings.rating) !== typed.trim()) announce(`Rating set to ${settings.rating}. The range is ${RATING_MIN} to ${RATING_MAX}.`);
    save();
    renderPlayTab();
    requestHuman();
  });

  $('maiaBox').addEventListener('click', (e) => onMaiaAction(e));
  $('humanArrowNote').addEventListener('click', (e) => onMaiaAction(e));
  function onMaiaAction(e: Event): void {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-maia]');
    if (!b) return;
    const a = b.dataset.maia;
    if (a === 'limited' || a === 'god') {
      fallback = a;
      abortBot();
      renderPlayTab();
      maybeBotMove();
    } else if (a === 'retry' || a === 'load') {
      fallback = null;
      humanState = { status: 'loading' };
      renderPlayTab();
      loadHuman();
    } else if (a === 'cancel') {
      human.dispose();
      fallback = 'limited';
      humanState = { status: 'idle' };
      abortBot();
      renderPlayTab();
      maybeBotMove();
    }
  }

  document.querySelectorAll<HTMLButtonElement>('[data-help]').forEach((b) =>
    b.addEventListener('click', () => {
      const key = b.dataset.help as keyof HelpToggles;
      const h = help();
      h[key] = !h[key];
      save();
      if (key === 'threat') requestThreat();
      if (key === 'hint' && analysisMultiPv() !== analysisPv) restartAnalysis();
      if (key === 'humanArrow' && h.humanArrow) {
        if (human.status() === 'ready') requestHuman();
        else if (human.status() === 'idle') loadHuman();
      }
      renderPlayTab();
      renderShapes();
    }),
  );

  // Piece styles: one generated stylesheet for the sets without a static one;
  // the chosen set's class goes on the board column and the Setup pane
  // (board, drag ghost, promotion picker, palette), not on the picker's previews.
  const pieceStyle = document.createElement('style');
  pieceStyle.textContent = pieceSetCss(BASE);
  document.head.appendChild(pieceStyle);
  const pieceHosts = [document.querySelector<HTMLElement>('.boardcol')!, $('pane-setup')];
  function applyPieces(): void {
    const cls = pieceClass(settings.pieces);
    for (const el of pieceHosts) {
      for (const c of [...el.classList]) if (c.startsWith('pieces-')) el.classList.remove(c);
      if (cls) el.classList.add(cls);
    }
  }
  mountPiecePicker($('piecePicker'), PIECE_SETS, settings.pieces, (s) => {
    settings.pieces = s.id as PieceSet;
    save();
    applyPieces();
    announce(`${s.name} pieces.`);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-theme]').forEach((b) =>
    b.addEventListener('click', () => {
      settings.theme = b.dataset.theme as typeof settings.theme;
      save();
      renderSettingsTab();
    }),
  );

  document.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.set as 'dots' | 'labels' | 'evalBar' | 'alwaysQueen' | 'premoves' | 'sound' | 'commentary';
      if (k === 'sound') {
        setSound(!settings.sound);
        return;
      }
      if (k === 'commentary') {
        settings.commentary = !settings.commentary;
        chat.setMuted(!settings.commentary);
        save();
        renderSettingsTab();
        renderPlayers();
        announce(settings.commentary ? 'Commentary on.' : 'Commentary off.');
        return;
      }
      settings[k] = !settings[k];
      board.alwaysQueen = settings.alwaysQueen;
      save();
      renderSettingsTab();
      renderBoard();
    }),
  );

  function setSound(on: boolean): void {
    settings.sound = on;
    sound.enabled = on;
    save();
    renderSettingsTab();
    if (on) sound.play('move');
    announce(on ? 'Sound on.' : 'Sound off.');
  }

  function renderMute(): void {
    const b = $<HTMLButtonElement>('muteBtn');
    b.setAttribute('aria-pressed', String(!settings.sound));
    b.title = settings.sound ? 'Mute sounds' : 'Unmute sounds';
    b.classList.toggle('muted', !settings.sound);
  }

  $('muteBtn').addEventListener('click', () => setSound(!settings.sound));

  const volume = $<HTMLInputElement>('volume');
  volume.addEventListener('input', () => {
    settings.volume = Math.max(0, Math.min(1, +volume.value / 100));
    sound.volume = settings.volume;
  });
  volume.addEventListener('change', () => {
    save();
    sound.play('move');
  });

  $<HTMLSelectElement>('multiPv').addEventListener('change', (e) => {
    settings.multiPv = Math.max(1, Math.min(5, +(e.target as HTMLSelectElement).value));
    save();
    restartAnalysis();
  });

  $('newGame').addEventListener('click', () => {
    abortBot();
    if (settings.mode === 'bot') {
      store.userColor = settings.userColor === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : settings.userColor;
      orientation = store.userColor;
    }
    engine.cancel('label');
    if (tab === 'setup') switchTab('play', true);
    resetGameState();
    store.reset();
    gameStart();
    sound.play('start');
    announce(settings.mode === 'bot' ? `New game. You play ${store.userColor}.` : 'New game.');
  });

  $('undo').addEventListener('click', () => {
    if (setup.active) return;
    abortBot();
    const n = store.moves.length;
    store.undo();
    if (store.moves.length !== n) {
      sound.play('tick');
      stopLabelWait();
      endSent = false;
      clearTimeout(endTimer);
      endTimer = undefined;
      say({ kind: 'undo', by: 'user', moveNumber: store.moves.length ? moveNumber(store.moves.length - 1).no : 1 });
    }
  });

  $('flip').addEventListener('click', () => {
    orientation = orientation === 'white' ? 'black' : 'white';
    if (setup.active) board.cg.set({ orientation });
    else renderBoard();
    renderEval();
    renderPlayers();
  });

  $('navFirst').addEventListener('click', () => stepTo(-1));
  $('navPrev').addEventListener('click', () => stepTo(store.cursor - 1));
  $('navNext').addEventListener('click', () => stepTo(store.cursor + 1));
  $('navLast').addEventListener('click', () => stepTo(store.moves.length - 1));
  $('history').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-i]');
    if (b) stepTo(+b.dataset.i!);
  });

  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (t.closest('input, textarea, select, [contenteditable], [role="tab"]')) return;
    if (setup.active) return;
    if (e.key === 'Escape' && preview) showPreview(null);
    else if (e.key === 'ArrowLeft') stepTo(store.cursor - 1);
    else if (e.key === 'ArrowRight') stepTo(store.cursor + 1);
    else if (e.key === 'Home') stepTo(-1);
    else if (e.key === 'End') stepTo(store.moves.length - 1);
    else return;
    e.preventDefault();
  });

  $('typeMoveForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>('typeMove');
    const msg = $('typeMoveMsg');
    const text = input.value.trim();
    if (!text) return;
    if (setup.active) return;
    if (preview) showPreview(null);
    msg.classList.remove('typemove-err');
    if (store.result().over) {
      msg.textContent = 'The game is over.';
    } else if (!userTurn()) {
      msg.textContent = "It is the bot's turn.";
    } else {
      const rec = store.playText(text);
      if (rec) {
        moveSound(rec);
        input.value = '';
        msg.textContent = `Played ${rec.san}.`;
        return;
      }
      msg.textContent = `${text} is not a legal move here.`;
    }
    sound.play('illegal');
    msg.classList.add('typemove-err');
    announce(msg.textContent);
  });

  $('anCopy').addEventListener('click', () => copyText(store.fen, $('anOpening')));

  // Tabs ----------------------------------------------------------------------

  const TABS: Tab[] = ['play', 'analysis', 'setup', 'settings'];

  function switchTab(next: Tab, discardSetup = false): void {
    if (next === tab) return;
    if (tab === 'setup' && setup.active) {
      if (!discardSetup && setup.changed) {
        const problem = setup.problem();
        if (problem) {
          $('setupErr').textContent = `${problem} Fix it, or press Cancel to leave the editor.`;
          announce(problem);
          $(`tab-setup`).focus();
          return;
        }
        const fen = setup.fen();
        setup.close();
        abortBot();
        resetGameState();
        store.load(fen);
        gameStart();
        sound.play('start');
      } else {
        setup.close();
      }
    }
    tab = next;
    for (const t of TABS) {
      const btn = $(`tab-${t}`);
      btn.setAttribute('aria-selected', String(t === tab));
      btn.tabIndex = t === tab ? 0 : -1;
      $(`pane-${t}`).hidden = t !== tab;
    }
    if (tab === 'setup') {
      preview = null;
      renderPreviewBar();
      setup.open(store.fen);
    } else {
      renderBoard();
      maybeBotMove();
    }
    if (tab === 'analysis') renderAnalysis();
    if (tab === 'settings') renderSettingsTab();
  }

  TABS.forEach((t, i) => {
    const btn = $(`tab-${t}`);
    btn.addEventListener('click', () => switchTab(t));
    btn.addEventListener('keydown', (e) => {
      let j = -1;
      if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
      else if (e.key === 'ArrowLeft') j = (i + TABS.length - 1) % TABS.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = TABS.length - 1;
      if (j < 0) return;
      e.preventDefault();
      switchTab(TABS[j]);
      if (tab === TABS[j]) $(`tab-${TABS[j]}`).focus();
    });
  });

  $('setupDone').addEventListener('click', () => {
    const problem = setup.problem();
    if (problem) {
      $('setupErr').textContent = problem;
      announce(problem);
      return;
    }
    switchTab('play');
  });
  $('setupCancel').addEventListener('click', () => switchTab('play', true));

  // Layout --------------------------------------------------------------------

  const phone = window.matchMedia('(max-width: 600px) and (orientation: portrait)');
  const applyLayout = () => {
    const el = $('evalbar');
    el.classList.toggle('h', phone.matches);
    el.classList.toggle('v', !phone.matches);
    const part = el.querySelector<HTMLElement>('.white-part')!;
    part.style.width = '';
    part.style.height = '';
    renderEval();
  };
  phone.addEventListener('change', applyLayout);

  // Start ---------------------------------------------------------------------

  // Update notice --------------------------------------------------------------

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  function notice(text: string, action?: { label: string; run: () => void }): void {
    const el = $('toast');
    $('toastText').textContent = text;
    const btn = $<HTMLButtonElement>('toastAction');
    btn.hidden = !action;
    btn.onclick = action ? () => action.run() : null;
    if (action) btn.textContent = action.label;
    el.hidden = false;
    announce(text);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = action ? null : setTimeout(() => (el.hidden = true), 5000);
  }
  $('toastClose').addEventListener('click', () => ($('toast').hidden = true));

  // Start ---------------------------------------------------------------------

  const botPicker = mountBotPicker($('botPicker'), PERSONAS, persona.id, selectPersona, {
    onPick(p, file) {
      const why = checkImageFile(file);
      if (why) {
        notice(why);
        return;
      }
      resizeImage(file)
        .then(async (blob) => {
          await avatarStore.set(p.id, blob);
          showOwnAvatar(p.id, blob);
          announce(`${p.name} now uses your picture. It stays on this device.`);
        })
        .catch((e) => {
          console.warn('[chss] avatar:', e);
          notice('That image could not be read. Try a PNG or JPEG file.');
        });
    },
    onReset(p) {
      avatarStore
        .remove(p.id)
        .catch((e) => console.warn('[chss] avatar:', e))
        .finally(() => {
          showOwnAvatar(p.id, null);
          announce(`${p.name} uses the default picture again.`);
        });
    },
  });

  function showOwnAvatar(id: string, blob: Blob | null): void {
    const old = ownAvatar.get(id);
    if (old) URL.revokeObjectURL(old);
    ownAvatar.delete(id);
    if (blob) ownAvatar.set(id, URL.createObjectURL(blob));
    const url = ownAvatar.get(id);
    botPicker.setAvatar(id, url ? ownImg(url) : null);
    renderPlayers();
  }

  const credits = creditsLine(PERSONAS);
  $('botCredits').textContent = credits;
  $('botCredits').hidden = !credits;

  avatarStore
    .all()
    .then((all) => all.forEach((blob, id) => personaById(id) && showOwnAvatar(id, blob)))
    .catch((e) => console.warn('[chss] avatars:', e));
  renderSettingsTab();
  applyLayout();
  engine.start().catch(() => {});
  let resumed = false;
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    sessionStorage.removeItem(RESUME_KEY);
    if (raw) {
      const r = JSON.parse(raw);
      if (r.orientation === 'white' || r.orientation === 'black') orientation = r.orientation;
      resumed = store.restore(r.game); // emits 'position', which runs onPosition()
      if (resumed) {
        markAllCommented();
        notice('New version loaded. Your game was kept.');
      }
    }
  } catch {
    // No sessionStorage or a bad entry: start normally.
  }
  if (!resumed) {
    onPosition();
    gameStart();
  }
  preloadHuman(true);

  return {
    canReloadNow: () => !setup.active && !board.promoting && humanState.status !== 'downloading' && humanState.status !== 'loading',
    saveForReload() {
      try {
        sessionStorage.setItem(RESUME_KEY, JSON.stringify({ game: store.snapshot(), orientation }));
      } catch {
        // Storage blocked: the reload starts a new game.
      }
    },
    notice,
  };
}
