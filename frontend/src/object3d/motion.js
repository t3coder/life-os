// Small sums for animations. "part" always goes from 0 (the start) to 1 (the end)

export const limit = (n, low = 0, high = 1) => Math.max(low, Math.min(high, n));

// A number somewhere between a and b
export const between = (a, b, part) => a + (b - a) * part;

// The same for sizes. Growing looks even when it goes "10% bigger, 10% bigger"
// and not "10 pixels bigger, 10 pixels bigger"
export const betweenSizes = (a, b, part) => Math.exp(between(Math.log(a), Math.log(b), part));

// Starts slowly, speeds up, and ends slowly
export const gentle = (t) => t * t * t * (t * (6 * t - 15) + 10);
