# Nestworks

A cozy factory game for the desktop browser. You cut, stack and join coloured blocks into chains, frame a finished chain into a module, and nest modules inside bigger modules.

It drops the parts of factory games like Modulus and Satisfactory that get in the way: ratios that don't divide, and islands too small for a copy to fit. Here every building makes one full belt, any two blocks can be combined, and the board is infinite. There is no cost, no losing and no timer. The only challenge is figuring out how to build the block.

**Play:** https://vatroslav.github.io/nestworks/ (desktop browser with a mouse)

**Status:** prototype. No art, sound or isometric view yet.

## How it plays

A single Goal stands on the board and asks for one block at a time. Its twelve goals form a ladder: each one builds on what is already on the board, so you keep everything and extend it.

- **Source** - a full 8×8 plane of one colour.
- **Cut** - keeps the left, right, top or bottom half of a block.
- **Stack** - lays the top input over the bottom one; the bottom shows through the empty cells.
- **Join** - puts two blocks side by side or one above the other.
- **Module** - zoom out and drag over a finished chain to frame it. The frame shows the one block it exports, every copy shares one definition, and a change inside one copy applies to all of them.

Block sides are always 2, 4, 8 or 16, so everything stays in powers of two and always lines up.

## Controls

| Input                         | Action                                                            |
| ----------------------------- | ----------------------------------------------------------------- |
| Left click                    | Place a building, select one                                      |
| Drag a dot to a dot           | Lay a belt from an output (right) to an input (left)              |
| Drag a dot to empty board     | Remove its belt                                                   |
| Put a dot on a dot            | An output touching a free input connects by itself                |
| Drag a building               | Move it; belts follow                                             |
| Drag empty board              | Select several buildings                                          |
| Right click                   | Delete a building or a belt, or drop the current tool             |
| Right drag, WASD              | Move around                                                       |
| Mouse wheel                   | Zoom                                                              |
| Zoom out, drag over the board | Frame the buildings into a module                                 |
| Zoom back in                  | Work on the machines inside a frame; the change applies to copies |
| Ctrl+C, Ctrl+V                | Copy and paste; a paste always fits                               |
| R                             | Change which half a Cut keeps, or which way a Join goes           |
| Arrow keys                    | Move the top block of the selected Stack                          |
| 1-5, Q, E, F                  | Sources, Cut, Stack, Join                                         |
| Ctrl+Z, Ctrl+Y                | Undo, redo                                                        |

The same list is in the game under **Help**. Progress is saved in the browser (`localStorage`).

## Running it locally

Open `index.html` directly, or serve the folder without browser caching:

```bash
python serve.py
```

and open `http://127.0.0.1:8797`.

## Development

Vanilla JS with classic scripts, no build step and no runtime dependencies. ESLint and Prettier are development tools only.

- `game.js` - rules and simulation: integers, deterministic, no DOM
- `goals.js` - the goal ladder, in order
- `app.js` - drawing and input
- `index.html`, `style.css` - the UI shell
- `test/` - invariants run with Node's built-in test runner
- `DECISIONS.md` - every design decision, one line plus the reason

```bash
npm install
npm test
npx eslint "**/*.{js,mjs}"
npx prettier --check "**/*.{js,mjs,json,css,html,md}"
```
