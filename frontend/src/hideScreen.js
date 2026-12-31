// Hide the screen (a choice in Settings): when you go to another window or app, the page is covered. So the small
// picture that a phone shows of every open app has nothing of you on it. A website can't forbid screenshots

import { getPreference } from "./preferences.js";

const root = document.documentElement;
const cover = () => getPreference("hideScreen") && (root.dataset.hidden = "yes");
const uncover = () => delete root.dataset.hidden;

window.addEventListener("blur", cover);
window.addEventListener("focus", uncover);
document.addEventListener("visibilitychange", () => (document.hidden ? cover() : uncover()));
