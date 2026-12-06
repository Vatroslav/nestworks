# Nestworks

A cozy factory game in the style of Modulus: you arrange coloured blocks into chains, frame a finished chain into a module from a distance, and stack modules into bigger modules. The game's page is `~/github/game-development/igre-i-ideje-za-igre/nestworks.md`.

## Principles

- **Cozy:** no cost, no losing, no deadlines and no speed as pressure. The only challenge is putting the blocks together.
- **Everything always fits:** every building produces exactly one full belt, a recipe takes whole belts, and there are no fractions, splitters or by-products. Any two blocks can be stacked. There is no combination that doesn't work.
- **Space is not an obstacle:** an infinite board with no islands and no obstacles. A pasted copy always fits without rearranging.
- **Optimisation is optional:** only the machine count per module and per goal, with no reward and no penalty.
- **No ads, tracking, accounts or network calls.**

## Gate

Nothing gets added until Vatra has played the prototype and said it is fun. An agent cannot judge fun. The risk to check at that point: without cost and speed, quantity means nothing, so the game may slide from a factory game into a puzzle.

## Game rules

- **Block:** a rectangle of cells with sides of 2, 4, 8 or 16. It does not remember where it was cut. It can have empty cells.
- **Source:** a full plane of one colour, 8×8. No inputs.
- **Cut:** keeps the left, right, top or bottom half. A block that is already 2 wide or 2 high passes through uncut.
- **Stack:** the top input goes over the bottom one. A smaller block is placed on one of the aligned positions, so everything stays in powers of two. The bottom block shows through the empty cells of the top block.
- **Join:** two blocks side by side or one above the other, with the top input first. Each gets a slot as long as the longer of the two, so sides stay powers of two, and whatever the smaller block doesn't fill stays empty. A result longer than 16 is not made: the first block passes through.
- **Module:** a frame around machines that stay where they are. When you zoom out (below 18 pixels per cell), dragging on the board draws a frame and shows the block it exports; from a distance the frame is a single box, and up close you see the machines and change them in place. It exports only one thing, so a frame with two ends is not created. Open inputs become the module's inputs. The frame is a rectangle, so it takes everything it covers except the Goal, which stays outside. All instances share one definition and take up real space. A frame around the same machines in the same positions as an existing module is that module, not a new one, and if a saved game has several of them, they are merged into the oldest on load. A module may contain modules, but not itself. Remove frame puts the machines back on the board.
- **Goal:** there is one, it stands on the board from the start and cannot be added, deleted or copied. It accepts only the requested block until it has received the required number, then asks for the next one. Everything else waits on the belt. After the last goal it accepts everything.
- **Goals are a ladder:** each builds on what is already on the board, so nothing gets thrown away.
- **Belt:** carries only what its machine is making right now. Changing a chain clears the old blocks, so nothing stays stuck in front of the Goal.
- **Touch:** an output touching a free input connects by itself when one of the buildings arrives in place. An existing belt stays, and a belt shortened down to touching becomes a touching link. A touching link is not drawn and does not show flow.

## Where things live

- `game.js` - rules and simulation, integers, deterministic, no DOM.
- `goals.js` - the goal ladder, in order.
- `app.js` - drawing and input. Everything that is not a game rule lives here.
- `index.html`, `style.css` - the UI shell.
- `test/` - invariants in Node, no dependencies.
- `DECISIONS.md` - every deviation from what was agreed and every design decision, one line plus the reason.

Vanilla JS, classic scripts with globals, no build system. The game has no dependencies; ESLint and Prettier are development tools only. Everything in the repo is in English: the UI, building and goal names, code, comments and the repo docs (`CLAUDE.md`, `DECISIONS.md`), because the repo is public.

## Running

- Live: https://vatroslav.github.io/nestworks/ (GitHub Pages from the root of `main`, so every push to `main` is live).
- Game: `preview_start` with the name `nestworks` (`serve.py`, a local server without caching on port 8797). In `app.js`, `S.stack` is the path from the main board through the frames being worked in, and `S.views` holds one view for each open copy. It also works by opening `index.html` directly.
- Tests: `npm test` in this folder.
- Lint and format: `npx eslint "**/*.{js,mjs}"` and `npx prettier --write "**/*.{js,mjs,json,css,html,md}"`. The hook `.claude/scripts/format-on-save.sh` runs them after every edit, but only for files in this repo.

## Versioning

Intent-based model - full rules: `~/.claude/knowledge/versioning-intent.md`. Hook: `.claude/hooks/check-version-bump.sh`.

- Version file: `package.json`
- Source that triggers the guard: `app.js`, `game.js`, `goals.js`, `index.html`, `style.css`
- The source is not in a subfolder but in the repo root, so the guard matches exact file names. A new source file has to be added to the regex in the hook.

Before anything is called done: tests pass, the game has been played through the browser, and the console has no errors.

## Acceptance criteria

When the game is played, this must hold:

1. Every chain in steady state produces exactly one block per tick at its end, however large it is. Checked by a test.
2. All twelve goals can be built from the four buildings alone, in order and with one Goal, and on the test's path no machine on the board is surplus at the end. Checked by a test.
3. The same chain and the same moves always give the same simulation state. Checked by a test.
4. A pasted copy always fits without rearranging. Checked by a test.
5. A module produces the same block as the chain it was made from. Checked by a test.
6. A change inside a module applies to all instances. Checked by a test.
7. The final 16×16 goal is tiring without modules and isn't with them. The move ratio is measured by a test.
8. Reload restores the board, modules and progress. Checked by playing.

## Anti-goals

The prototype has no art, isometric view, sound or translation. Tests guard only the invariants from the list above and must not take more effort than the game itself.
