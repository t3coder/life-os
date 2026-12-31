// How a sport looks: its small symbol, and the 3D object on the page of Sports.
//
// words:  what to look for in the name that you gave it. The first line that fits counts,
//         so "table tennis" is above "tennis"
// object: the 3D object (see object3d/photos.js). A sport without its own object gets the medal
// move:   how the symbol moves when you tap it (see PartIcon.css). The balls roll, the others jump
// symbol: the lines of the symbol

const CIRCLE = "M20.7 12a8.7 8.7 0 1 1-17.4 0 8.7 8.7 0 0 1 17.4 0z";

const LOOKS = [
  {
    words: /foot ?ball|soccer|futsal/i, object: "ball", move: "ball",
    symbol: "M20.7 12a8.7 8.7 0 1 1-17.4 0 8.7 8.7 0 0 1 17.4 0zM12 8.3l3.5 2.5-1.3 4.1H9.8l-1.3-4.1zM12 8.3v-5M15.5 10.8l4.7-1.5M14.2 14.9l2.9 4M9.8 14.9l-2.9 4M8.5 10.8L3.8 9.3",
  },
  {
    words: /basket/i, object: "basketball", move: "ball",
    symbol: `${CIRCLE}M12 3.3v17.4M3.3 12h17.4M6.1 5.6c2.3 1.7 3.5 3.8 3.5 6.4s-1.2 4.7-3.5 6.4M17.9 5.6c-2.3 1.7-3.5 3.8-3.5 6.4s1.2 4.7 3.5 6.4`,
  },
  {
    words: /volley|throw ?ball|hand ?ball/i, object: "volleyball", move: "ball",
    symbol: `${CIRCLE}M12 12c-.4-3.5.9-6.4 3.7-7.9M12 12c3.2-1.4 6.3-1 8.5.8M12 12c-2.8 2-3.9 5-3.2 8M8.2 10.9c.4-3 1.8-5.5 4.2-7.5M15.4 14.8c-2.8 1.1-5.6 1-8.2-.2M13 16.6c2.3-.1 4.6-1 6.4-2.6`,
  },
  {
    words: /badminton|shuttle/i, object: "badminton",
    symbol: "M9 15.5L4.8 5l3.6 1.2L12 4.4l3.6 1.8L19.2 5 15 15.5zM12 4.4v11.1M8.4 6.2l2 9.3M15.6 6.2l-2 9.3M6.6 9.6h10.8M9 15.5v1.6a3 3 0 0 0 6 0v-1.6",
  },
  {
    words: /cricket/i, object: "cricket",
    symbol: "M20.5 3.5l-3.6 3.6M18.4 8.6L9.1 18a2.2 2.2 0 0 1-3.1-3.1l9.4-9.3zM20.6 18a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0z",
  },
  {
    words: /table ?tennis|ping ?pong/i, object: "tabletennis",
    symbol: "M6.3 11.8c-1.3-3 .2-6.4 3.4-7.6 3.4-1.3 7.2.4 8.4 3.7 1 2.6.1 4.9-1.7 6.7l-3.5 1.4zM6.6 12.5l6.3 3.4M9.2 14.2l-2.6 5.2 2.6 1.3 2.6-5.1M20.4 18.6a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0z",
  },
  {
    words: /tennis|squash|padel|pickle|racket/i, object: "tennis",
    symbol: "M20.3 8.6c.3 3.4-2.6 6.6-6.2 6.9-3 .2-5.3-1.9-5.6-4.7-.3-3.6 2.7-7 6.2-7.3 3-.2 5.3 2.2 5.6 5.1zM10.1 14.2l-6.3 6.3M11.3 4.9l8.3 8M8.8 8.2l6.9 6.9M18.6 4.9l-8.6 8.4M20 8.4l-6.9 6.8",
  },
  {
    words: /\brun|jog|sprint|marathon|walk/i, object: "stopwatch",
    symbol: "M3.3 8.2v8.9h17.4v-1.7c0-1.4-.8-2.2-2.4-2.5-2.5-.5-4.4-1.8-5.7-4.4L9.4 10c-2 .9-4.3.4-5-1.8zM3.3 14.3h8.2M12.3 11.6l-1.7.9M14.3 13.2l-1.6.9",
  },
  {
    words: /swim|water ?polo/i, object: "goggles",
    symbol: "M3 17.6c1.5 1.3 3 1.3 4.5 0s3-1.3 4.5 0 3 1.3 4.5 0 3-1.3 4.5 0M5.6 14.4l5.2-4-2.6-2.9 4.6-2.1M9.6 11.4l4.2 3M19.4 10.6a2.1 2.1 0 1 1-4.2 0 2.1 2.1 0 0 1 4.2 0z",
  },
  {
    words: /cycl|bik(e|ing)/i, object: "wheel",
    symbol: "M9.4 16a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 0 1 6.8 0zM21.4 16a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 0 1 6.8 0zM6 16l3.3-6.6h6L18 16M9.3 9.4l2.9 6.6H6M12.2 16l3.1-6.6M8 7.2h2.6M15.3 9.4l-1-2.9h2.5",
  },
  {
    words: /hockey/i, object: "hockey",
    symbol: "M17.4 3.6l-7.2 13c-1 1.8-2.6 2.8-4.6 2.8-1.3 0-2.2-.9-2.2-2s.9-1.9 2.2-1.9c1 0 1.7-.5 2.2-1.4l5.9-10.5M20.6 18a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0z",
  },
  {
    words: /chess/i, object: "chess",
    symbol: "M14.9 6.3a2.9 2.9 0 1 1-5.8 0 2.9 2.9 0 0 1 5.8 0zM8.8 10.4h6.4M10.4 10.4c.2 2.8-.9 5-3.1 6.8h9.4c-2.2-1.8-3.3-4-3.1-6.8M6.2 20.6h11.6v-3.4H6.2z",
  },
  {
    words: /yoga|pilates|stretch|meditat/i, object: "yoga",
    symbol: "M14 5.4a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM12 9.2v4.6M12 9.8c-1.1 2.7-3 4.3-6 5M12 9.8c1.1 2.7 3 4.3 6 5M4.4 18.8c2.3 1.5 5 1.4 7.6-.6 2.6 2 5.3 2.1 7.6.6-1.9-2.9-4.5-4.5-7.6-5-3.1.5-5.7 2.1-7.6 5z",
  },
  {
    words: /golf/i, object: "golf",
    symbol: "M9 20.4V3.6l8.6 3.7L9 11M5.2 20.4h9.4M19.4 19.2a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0z",
  },
  {
    words: /hik|trek|climb|mountain/i, object: "compass",
    symbol: "M2.8 19.4L9.4 6.6l4.4 8.2 2.1-3.4 5.3 8zM7.4 10.6l2 1.5 2-1.8",
  },
];

// For everything that isn't in the list
const MEDAL = {
  object: "medal", move: "bowl",
  symbol: "M7.6 3.4l3.4 6M16.4 3.4l-3.4 6M17.8 14.8a5.8 5.8 0 1 1-11.6 0 5.8 5.8 0 0 1 11.6 0zM12 12.4v4.8M10.6 13.4l1.4-1",
};

// Example: getSportLook("Box cricket").object is "cricket"
export function getSportLook(name) {
  return { ...MEDAL, ...LOOKS.find(({ words }) => words.test(name)) };
}

// The object of a part. Every part always has the same one, only Sports changes with your sport
export const getObject = (part, sport) => (part.id === "sports" ? getSportLook(sport).object : part.object);
