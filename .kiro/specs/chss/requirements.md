# Requirements Document

## Introduction

CHSS is a free chess practice tool that runs entirely in the browser. The user sets up any position, plays it against a bot or moves both sides by hand, and sees live engine analysis: evaluation bar, best-move, threat and human-move arrows, engine lines and a label for every move (book, brilliant, best, blunder and so on).

Both engines run on the user's device: Stockfish 19 lite (WebAssembly) for analysis and strong play, Maia-3 (ONNX model) for human-like play at a chosen rating. The site is static files, published on GitHub Pages at `/chss/` and self-hostable on any static web server. Licence GPL-3.0.

Sources: the leader's brief of 2026-12-13 (two messages and five reference screenshots). Items marked **Assumption** are my reading of the brief and need the leader's yes. Items marked **Open** are not settled.

Glossary:
- **Bot mode**: the user plays one side, the bot plays the other.
- **Manual mode**: the user moves both sides; the engines only advise.
- **Analysis**: Stockfish's evaluation of the current position, updated continuously.
- **Move label**: one of Book, Brilliant, Great, Best, Excellent, Good, Inaccuracy, Mistake, Blunder, Miss.

## Requirements

### Requirement 1: Two play modes

**User Story:** As a player, I want to either play against a bot or move both sides myself, so that I can practise games and also explore positions as a next-move calculator.

#### Acceptance Criteria

1. WHEN the user selects Bot mode THEN the system SHALL let the user choose their colour (White, Black or random) and SHALL make the bot reply to every user move.
2. WHEN the user selects Manual mode THEN the system SHALL accept legal moves for both colours from the user and SHALL make no moves itself.
3. WHEN the user switches mode during a game THEN the system SHALL keep the current position and move history.
4. IF the user attempts an illegal move THEN the system SHALL return the piece to its square and SHALL not change the position.
5. WHEN a pawn reaches the last rank THEN the system SHALL offer a promotion choice (queen, rook, bishop, knight), with an "always queen" setting.

### Requirement 2: Bot strength and style

**User Story:** As a player, I want to set the bot's rating and style, so that I can practise against opponents from beginner to superhuman.

#### Acceptance Criteria

1. The system SHALL offer four bot styles: Human, Balanced, Speed and God.
2. WHEN the style is Human THEN the bot SHALL play moves a human at the chosen rating would play, including that rating's typical inaccuracies, mistakes and blunders.
3. WHEN the style is Balanced THEN the bot SHALL choose among human-plausible moves at the chosen rating and prefer the stronger ones, making fewer blunders than Human.
4. WHEN the style is Speed THEN the bot SHALL reply quickly with the most likely human move at the chosen rating, playing stronger than Human at the same rating while still making occasional blunders. **Assumption:** "Speed" means fast replies and human-like but sharper play; see Open question 1.
5. WHEN the style is God THEN the bot SHALL play Stockfish's best move at full strength and SHALL ignore the rating setting.
6. The system SHALL let the user set the rating with a slider and with a number input that stay in sync.
7. IF the user types a rating outside the supported range THEN the system SHALL clamp it to the nearest bound and SHALL show the range next to the input. **Open:** the range Maia-3 accepts is not yet verified (assumed 600 to 2600).
8. WHILE the bot is thinking THEN the system SHALL show a thinking indicator and SHALL block user moves for the bot's side only.

### Requirement 3: Live analysis

**User Story:** As a player, I want real-time engine analysis of every position, so that I can see at once which move is best and who is better.

#### Acceptance Criteria

1. WHEN the position changes THEN the system SHALL start a new Stockfish analysis of it within 100 ms and SHALL update the display as the search deepens.
2. The system SHALL show an evaluation bar beside the board with the score in pawns (for example +0.45) or mate distance (for example M3), from White's side, flipping with the board.
3. The system SHALL show the top engine lines (default 3, setting 1 to 5) with score and the first moves of each line in standard notation.
4. WHEN the game ends (checkmate, stalemate, threefold repetition, fifty-move rule, insufficient material) THEN the system SHALL show the result and SHALL stop analysis of the final position after it is shown.
5. The system SHALL show the current search depth so the user can judge how settled the evaluation is.

### Requirement 4: Arrows and square hints

**User Story:** As a player, I want arrows on the board for the best move, the opponent's threat and the human move, so that I can see ideas without reading engine lines.

#### Acceptance Criteria

1. WHEN the Hint setting is on THEN the system SHALL draw a best-move arrow for the side to move.
2. WHEN the Threat setting is on THEN the system SHALL draw an arrow for the opponent's best move as if it were the opponent's turn in the current position.
3. WHEN the Human-move setting is on THEN the system SHALL draw an arrow for the move Maia-3 rates most likely at the chosen rating.
4. The three arrow kinds SHALL use distinct colours and SHALL be explained in a legend.
5. WHEN the user selects a piece THEN the system SHALL mark every legal destination square for it (dots for empty squares, rings for captures).
6. WHEN the user right-drags on the board THEN the system SHALL draw their own arrow or circle, and a left click SHALL clear them.
7. In Bot mode the Hint, Threat and Human-move settings SHALL default to off, so the user can play without help; in Manual mode they SHALL default to on.

### Requirement 5: Move labels and feedback

**User Story:** As a player, I want every move labelled and explained, so that I learn which moves were good, which were mistakes and what was better.

#### Acceptance Criteria

1. WHEN a move is played THEN the system SHALL label it with one move label based on how much it lowered the mover's winning chances compared with the best move.
2. WHEN a move matches a known opening line THEN the system SHALL label it Book and SHALL show the opening name.
3. The system SHALL show each label as an icon on the destination square of the last move and next to the move in the move history (for example `!!` Brilliant, `!` Great, `?!` Inaccuracy, `?` Mistake, `??` Blunder, a book icon for Book).
4. WHEN a move is labelled Inaccuracy, Mistake, Blunder or Miss THEN the feedback message SHALL name the better move and its evaluation (for example "Qh5 is a blunder. Best was Nc3, +0.30.") and SHALL offer a button to show the best move on the board.
5. WHEN the user steps back to an earlier move THEN the system SHALL show that move's label and feedback again.
6. WHEN the game ends THEN the system SHALL show a summary with the count of each label per side.

### Requirement 6: Move history and navigation

**User Story:** As a player, I want a single-row move history and back and forward controls, so that I can review the game during and after play.

#### Acceptance Criteria

1. The system SHALL show the move history as one horizontal row in standard notation with move numbers, scrolling sideways so the current move stays in view.
2. WHEN the user clicks a move in the history THEN the board SHALL show the position after that move.
3. The system SHALL provide first, previous, next and last controls, and the left and right arrow keys SHALL step back and forward.
4. WHEN the user plays a move from an earlier position in Manual mode THEN the system SHALL replace the later moves with the new move. **Open:** keep variations as branches instead; see Open question 3.
5. WHEN the user presses Undo in Bot mode THEN the system SHALL take back the bot's last move and the user's last move.
6. WHILE the user is viewing an earlier position in Bot mode THEN the bot SHALL not move until the user returns to the latest position or plays from there.

### Requirement 7: Position setup

**User Story:** As a player, I want to set up any position, so that I can practise middlegames and endgames.

#### Acceptance Criteria

1. The system SHALL provide a board editor to place and remove pieces of both colours, clear the board and reset to the starting position.
2. The board editor SHALL let the user set the side to move, castling rights and the en passant square.
3. WHEN the user pastes a FEN string THEN the system SHALL load that position; IF the FEN is invalid THEN the system SHALL show what is wrong and SHALL keep the previous position.
4. The system SHALL show the current position's FEN with a copy button.
5. IF the edited position is illegal (no king, both kings in check, pawns on the first or last rank) THEN the system SHALL not let the user leave the editor with it and SHALL say why.

### Requirement 8: Look and controls

**User Story:** As a player used to chess.com, I want a familiar, fast interface, so that I can use it without learning anything new.

#### Acceptance Criteria

1. The system SHALL follow common chess site conventions: board left or centre, evaluation bar beside the board, controls and analysis in a side panel on wide screens, below the board on narrow screens.
2. The system SHALL offer a green and a blue board theme and a free-licensed piece set, with attribution in the About text.
3. The system SHALL offer a Flip board control.
4. The system SHALL respond to a user move (piece placed, highlights updated) within 100 ms.
5. The system SHALL work by mouse, touch and keyboard on current Chrome, Edge, Firefox and Safari on Windows, macOS, Linux, Android and iOS, from 360 px wide screens up.
6. The system SHALL remember the user's settings (theme, toggles, rating, style) between visits on the same device.

### Requirement 9: Offline, footprint and hosting

**User Story:** As the owner, I want the tool to work offline and be cheap to host, so that it stays free and runs on any small static server.

#### Acceptance Criteria

1. The system SHALL be static files only, with no backend and no calls to outside services at run time.
2. WHEN the user has loaded the site once THEN the system SHALL work with no network connection on that device.
3. The system SHALL download Maia-3 and its runtime only when the user first picks a mode that needs them, and SHALL show download progress; a Stockfish-only visit SHALL download under 3 MB of engine files.
4. IF Maia-3 fails to load (for example, out of memory on a phone) THEN the system SHALL say so and SHALL offer Stockfish-based play instead.
5. Engine work SHALL run in a single background worker thread per engine, so the board stays responsive.
6. The repository SHALL include a GitHub Actions workflow that publishes the site to GitHub Pages, and a README section on self-hosting with any static server, including the `application/wasm` MIME type.

## Open questions for the leader

1. **Speed style:** does "Speed" mean fast replies with human-like but sharper play (my assumption), or a bot tuned like a blitz player (human moves under time pressure, more blunders)?
2. **Rating range:** Maia-3's accepted range is not yet verified; I will confirm it from the Maia code in the design phase.
3. **Variations:** in Manual mode, should playing a different move from an earlier position delete the later moves (simpler, in this draft) or keep them as a side branch?
4. **Clock:** none of the brief mentions a game clock. Leave it out (this draft) or add one?
