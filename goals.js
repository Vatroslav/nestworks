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
      hint: "A new blue Source, cut four times, twice each way.",
    },
    {
      id: "notched-bit",
      name: "Notched Bit",
      scale: 1,
      rows: ["11", "12"],
      hint: "The smallest block is one cell: six Cuts, three each way. Put a yellow one on the corner of your Blue Bit.",
    },
    {
      id: "little-triangle",
      name: "Little Triangle",
      scale: 1,
      rows: ["1111", "1212", "1122", "1222"],
      hint: "Three Notched Bits on a new Yellow Quarter. Drag over the Notched Bit chain and press M to make a module, then place two more from the list below.",
    },
    {
      id: "triangle-on-flag",
      name: "Triangle on the Flag",
      scale: 1,
      rows: [
        "11111111",
        "12121111",
        "11221111",
        "12221111",
        "33332222",
        "33332222",
        "33332222",
        "33332222",
      ],
      hint: "Make the Little Triangle a module too, then stack it on your Two Yellow Corners, top left.",
    },
    {
      id: "big-triangle",
      name: "Big Triangle",
      scale: 1,
      rows: [
        "11111111",
        "12121212",
        "11221122",
        "12221222",
        "11112222",
        "12122222",
        "11222222",
        "12222222",
      ],
      hint: "Two more Little Triangles, top right and bottom left. The yellow corner you made long ago finishes it.",
    },
  ];

  root.NWGoals.forEach(function (g) {
    g.need = 5;
  });
})(typeof window !== "undefined" ? window : globalThis);
