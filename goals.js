// Goals. A digit is a colour, rows are fields, scale is how big a field is in block cells.
// 1 blue, 2 yellow, 3 red, 4 green, 5 sky.
(function (root) {
  "use strict";

  root.NWGoals = [
    {
      id: "sheet",
      name: "Sheet",
      fields: "1×1",
      scale: 8,
      rows: ["3"],
      hint: "Pick the red Source below and click the board. Then drag a belt from the dot on its right to the dot on the left of the Goal.",
    },
    {
      id: "half",
      name: "Half",
      fields: "1×2",
      scale: 4,
      rows: ["3", "3"],
      hint: "Cut keeps half of a block. Run a red sheet through it into a Goal. A Goal accepts anything, so nothing needs clearing away.",
    },
    {
      id: "quarter",
      name: "Quarter",
      fields: "1×1, smaller",
      scale: 4,
      rows: ["1"],
      hint: "Two cuts in a row make a quarter. Click a Cut to change which half it keeps.",
    },
    {
      id: "flag",
      name: "Flag",
      fields: "2×2",
      scale: 4,
      rows: ["31", "31"],
      hint: "Stack puts its upper input over its lower input. Click it and choose the spot in the panel on the right.",
    },
    {
      id: "corner",
      name: "Corner",
      fields: "2×2",
      scale: 4,
      rows: ["31", "33"],
      hint: "A red sheet below, a blue quarter on top. Five machines are enough.",
    },
    {
      id: "checker2",
      name: "Checker 2×2",
      fields: "2×2",
      scale: 4,
      rows: ["31", "13"],
      hint: "You need the same chain twice. Select it by dragging over empty board, press M to make a module, then take a second one from the list below.",
    },
    {
      id: "frame",
      name: "Frame",
      fields: "4×4",
      scale: 2,
      rows: ["2222", "2442", "2442", "2222"],
      hint: "The middle does not line up with the quarter slots. What if green is the base and the frame is four strips?",
    },
    {
      id: "stairs",
      name: "Stairs",
      fields: "4×4",
      scale: 2,
      rows: ["1333", "1133", "1113", "1111"],
      hint: "The top-left and bottom-right quadrants are identical. Build it once as a module.",
    },
    {
      id: "checker4",
      name: "Checker 4×4",
      fields: "4×4",
      scale: 2,
      rows: ["3131", "1313", "3131", "1313"],
      hint: "Every quadrant is the same small 2×2 checker. Build it as a module and place it four times.",
    },
    {
      id: "triangle",
      name: "Triangle",
      fields: "8×8",
      scale: 1,
      rows: ["11111111", "15151515", "11551155", "15551555", "11115555", "15155555", "11555555", "15555555"],
      hint: "Every bigger triangle is three smaller ones on a base. A module in a module in a module.",
    },
  ];

  root.NWGoals.forEach(function (g) {
    g.need = 5;
  });
})(typeof window !== "undefined" ? window : globalThis);
