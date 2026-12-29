// The parts of the app. Everything on the screen is built from this list: the labels, the boxes,
// the tab bar and the pages. To add a part, start here.
//
// object: the 3D object (see object3d/photos.js)
// label:  where its label stands next to the person. top goes from 0 (his head) to 1 (his feet),
//         and reach says how close the line comes to him
// spot:   where the real thing is on him, in metres: right, back, up, and how big it is.
//         The jump to the page starts there
//
// The small icons of the tab bar are in PartIcon.jsx
export const PARTS = [
  {
    id: "today",
    name: "Today",
    color: "#e58a55",
    object: "clock",
    label: { side: "left", top: 0.55, reach: 0.17 },
    spot: [0, -0.1, 1.4, 0.3],
  },
  {
    id: "study",
    name: "Study",
    color: "#7da2e8",
    object: "book",
    label: { side: "left", top: 0.33, reach: 0.17 },
    spot: [-0.08, -0.21, 1.31, 0.34],
  },
  {
    id: "gym",
    name: "Gym",
    color: "#e07585",
    object: "dumbbell",
    label: { side: "left", top: 0.8, reach: 0.22 },
    spot: [-0.3, -0.2, 0.07, 0.34],
  },
  {
    id: "football",
    name: "Football",
    color: "#62b88c",
    object: "ball",
    label: { side: "right", top: 0.33, reach: 0.29 },
    spot: [0.27, -0.13, 1.27, 0.26],
  },
  {
    id: "food",
    name: "Food",
    color: "#d6b65c",
    object: "bowl",
    label: { side: "right", top: 0.5, reach: 0.18 },
    spot: [0, -0.1, 1.12, 0.3],
  },
  {
    id: "sleep",
    name: "Sleep",
    color: "#a196dd",
    object: "lamp",
    label: { side: "right", top: 0.12, reach: 0.09 },
    spot: [0, -0.05, 1.66, 0.3],
  },
  {
    id: "fun",
    name: "Fun",
    color: "#d28db4",
    object: "controller",
    label: { side: "right", top: 0.84, reach: 0.3 },
    spot: [0.3, -0.3, 0.04, 0.27],
  },
];

export const getPart = (id) => PARTS.find((part) => part.id === id) ?? null;
