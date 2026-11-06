// The ladder of goals. Each one builds on what the earlier ones left on the board, and by the last
// goal every machine on the board is part of the final chain. The test "the ladder" plays it through.
// A digit is a colour, rows are fields, scale is how big a field is in block cells.
// 1 blue, 2 yellow, 3 red, 4 green, 5 sky.
(function (root) {
  "use strict";

  root.NWGoals = [
    {
      id: "red-sheet",
      name: "Red Sheet",
      scale: 8,
      rows: ["3"],
      hint: "Pick the red Source below and click the board. Then drag a belt from the dot on its right to the dot on the left of the Goal.",
    },
    {
      id: "red-half",
      name: "Red Half",
      scale: 4,
      rows: ["3", "3"],
      hint: "Cut keeps half of a block. Put one between the red Source and the Goal. A new belt simply replaces the old one.",
    },
    {
      id: "blue-sheet",
      name: "Blue Sheet",
      scale: 8,
      rows: ["1"],
      hint: "A new Source and a new belt to the Goal. Leave the Red Half on the board, you need it next.",
    },
    {
      id: "flag",
      name: "Red-Blue Flag",
      scale: 4,
      rows: ["31", "31"],
      hint: "Stack puts its upper input over its lower input: the Red Half on top, the Blue Sheet below. Click a Stack to choose the spot.",
    },
    {
      id: "yellow-quarter",
      name: "Yellow Quarter",
      scale: 4,
      rows: ["2"],
      hint: "Two Cuts in a row make a quarter: one keeps a left or right half, the other a top or bottom half. Click a Cut, or press R, to change it.",
    },
    {
      id: "yellow-on-flag",
      name: "Yellow Quarter on Red-Blue Flag",
      scale: 4,
      rows: ["21", "31"],
      hint: "Another Stack: the Yellow Quarter on top, the Flag below. Use the top left spot.",
    },
    {
      id: "two-corners",
      name: "Two Yellow Corners",
      scale: 4,
      rows: ["21", "32"],
      hint: "An output feeds one input, so this needs a second Yellow Quarter. Drag over its chain, press Ctrl+C, then Ctrl+V. Then a new Stack: the copy on top, your last block below. Click the new Stack and choose the bottom right spot in its panel.",
    },
    {
      id: "blue-bit",
      name: "Blue Bit",
      scale: 2,
      rows: ["1"],
      hint: "A new blue Source, cut four times, twice each way. This is the smallest block there is.",
    },
    {
      id: "notched-quarter",
      name: "Notched Quarter",
      scale: 2,
      rows: ["11", "12"],
      hint: "One way: three Blue Bits on a new Yellow Quarter. Zoom out and drag a frame around the Blue Bit chain to make it a module, then place two more from the list below. Any way that makes this block counts.",
    },
    {
      id: "little-triangle-8",
      name: "Little Triangle",
      scale: 2,
      rows: ["1111", "1212", "1122", "1222"],
      hint: "One way: three Notched Quarters on a new Yellow Sheet, with a frame around the Notched Quarter. Any way that makes this block counts.",
    },
    {
      id: "triangle-and-corners",
      name: "Triangle and Corners",
      scale: 2,
      rows: ["11112211", "12122211", "11223322", "12223322"],
      hint: "Join puts two blocks side by side, so the result is twice as long. Press F for one: the Little Triangle on its left input, your Two Yellow Corners on its right.",
    },
    {
      id: "big-triangle-16",
      name: "Big Triangle",
      scale: 2,
      rows: [
        "11111111",
        "12121212",
        "11221122",
        "12221222",
        "11112211",
        "12122211",
        "11223322",
        "12223322",
      ],
      hint: "Two more Little Triangles joined side by side make the top row. Then a Join turned with R, for one above the other: that row on top, the row you made last below.",
    },
  ];

  root.NWGoals.forEach(function (g) {
    g.need = 5;
  });
})(typeof window !== "undefined" ? window : globalThis);
