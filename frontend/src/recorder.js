// Records your voice for the AI chat. It stops by itself when you stop talking.
// The recording stays in the memory of this page until it is sent. It is never saved

import { getPreference } from "./preferences.js";

const PATIENCE = 8000; // stop after this long if you never say anything
const LONGEST = 30000; // and never record longer than this
const SHORTEST = 500; // anything shorter can't be a message
const TAIL = 300; // after a tap on stop, record this much more, so your last word is complete
const STEP = 50; // listen to how loud it is, every 50 milliseconds

// Every browser records its own kind of sound. Take the first one that works here
const KINDS = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

// What to say when the microphone doesn't start
function explain(error) {
  if (error.name === "NotAllowedError") {
    return "The microphone is blocked. Click the icon left of the web address, allow the microphone, and tap the mic again.";
  }
  if (error.name === "NotFoundError") return "No microphone found. Plug one in, or type your message.";
  if (error.name === "NotReadableError") return "Another app is using the microphone. Close it and try again.";
  return "The microphone doesn't work in this browser. You can still type.";
}

// ---------- Which microphone ----------

// Gives back a list of { id, name }. The browser only tells the names after you have allowed the microphone,
// so until then the list is empty
export async function listMicrophones() {
  const devices = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
  const microphones = devices.filter(({ kind, label }) => kind === "audioinput" && label);
  if (microphones.length === 0) return [];

  // Chrome has an extra one that is always the same as the normal microphone, with its real name in it
  const normal = microphones.find(({ deviceId }) => deviceId === "default");
  return [
    { id: "", name: normal?.label ?? "Default microphone" },
    ...microphones
      .filter(({ deviceId }) => deviceId !== "default" && deviceId !== "communications")
      .map(({ deviceId, label }) => ({ id: deviceId, name: label })),
  ];
}

// ---------- Recording ----------

// Decides when you are done talking. It gets a loudness every STEP milliseconds, from 0 to 1.
// silence: stop after this many milliseconds of silence, once you have spoken
export function createListener(silence) {
  let room = 1; // the noise of the room, like a fan
  let loudTime = 0;
  let silentTime = 0;
  let time = 0;

  // A click of the mouse is loud too, but much shorter than a word
  const hasHeardVoice = () => loudTime >= 200;

  return {
    // Gives back true when it is time to stop
    hear(loudness) {
      time += STEP;
      // The quietest moment so far is the room. It may go up slowly, in case a fan starts
      room = Math.min(Math.max(room, 0.001) * 1.01, loudness);
      // Your voice is much louder than the room
      if (loudness > Math.max(0.01, room * 3)) {
        loudTime += STEP;
        silentTime = 0;
      } else {
        silentTime += STEP;
      }
      if (time >= LONGEST) return true;
      return hasHeardVoice() ? silentTime >= silence : time >= PATIENCE;
    },
    hasHeardVoice,
  };
}

// Starts recording, and is ready when the recording really runs. So wait for it before you show "Listening".
// onSeconds(n) is called every second.
// onDone(sound) is called at the end, with null if you said nothing or if it was too short.
// Gives back { stop, cancel }, or throws an Error with a message that you can show
export async function startRecording({ onSeconds, onDone }) {
  const microphone = getPreference("microphone");
  let stream;
  let recorder;
  let audio;
  const pieces = [];
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        // "ideal" means: if that microphone is unplugged, take the normal one
        deviceId: microphone ? { ideal: microphone } : undefined,
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true, // makes a soft voice louder
      },
    });
    const kind = KINDS.find((name) => MediaRecorder.isTypeSupported(name));
    recorder = new MediaRecorder(stream, { mimeType: kind, audioBitsPerSecond: 32000 });
    recorder.ondataavailable = (event) => pieces.push(event.data);
    // Start before anything else, so your first word is in it
    await new Promise((resolve, reject) => {
      recorder.onstart = resolve;
      recorder.onerror = (event) => reject(event.error);
      recorder.start();
    });
    // This one only measures how loud it is. "none" means that it doesn't need a speaker
    audio = new AudioContext({ sinkId: { type: "none" } });
    audio.resume(); // on some phones it starts paused
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    throw new Error(explain(error), { cause: error });
  }

  const meter = audio.createAnalyser();
  audio.createMediaStreamSource(stream).connect(meter);
  const wave = new Float32Array(meter.fftSize);
  function getLoudness() {
    meter.getFloatTimeDomainData(wave);
    return Math.sqrt(wave.reduce((sum, n) => sum + n * n, 0) / wave.length); // the average height of the wave
  }

  const listener = createListener(getPreference("silence") * 1000);
  let isCancelled = false;
  let isTooShort = false;
  const startedAt = Date.now();

  function stop() {
    if (recorder.state !== "inactive") recorder.stop();
  }

  const timer = setInterval(() => {
    onSeconds(Math.floor((Date.now() - startedAt) / 1000));
    if (listener.hear(getLoudness())) stop();
  }, STEP);

  recorder.onstop = () => {
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop()); // the red dot in the tab goes away
    audio.close();
    if (isCancelled) return;
    onDone(listener.hasHeardVoice() && !isTooShort ? new Blob(pieces, { type: recorder.mimeType }) : null);
  };

  return {
    stop() {
      isTooShort = Date.now() - startedAt < SHORTEST;
      setTimeout(stop, TAIL);
    },
    cancel() {
      isCancelled = true;
      stop();
    },
  };
}
