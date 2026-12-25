// How long a plugin's own sound lasts, read from the file's head. The app measures it anew before it plays.

/** The most that a plugin's own sound may last, as in the app. */
export const LONGEST = 3;

/** The parts of a file that is made of parts: where the content of each begins and ends, by the first one's name. */
function parts(data, { from, name, size, sizeOf, head, isEven = false }) {
  const found = new Map();
  for (let at = from; at + head <= data.length;) {
    const start = at + head, length = sizeOf(at + size, at), end = length < 0 ? data.length : Math.min(start + length, data.length), key = data.toString("latin1", at + name, at + name + 4);
    if (!found.has(key)) found.set(key, data.subarray(start, end));
    if (length < 0) break;
    at = start + length + (isEven ? length % 2 : 0);
  }
  return found;
}

const readers = {
  RIFF(data) {
    const all = parts(data, { from: 12, name: 0, size: 4, head: 8, sizeOf: (at) => data.readUInt32LE(at), isEven: true }), format = all.get("fmt "), sound = all.get("data");
    // Two ways to say it, and a head that is wrong in one of them must not make a long sound short.
    return Math.max(sound.length / format.readUInt32LE(8), sound.length / format.readUInt16LE(12) / format.readUInt32LE(4));
  },
  FORM(data) {
    const about = parts(data, { from: 12, name: 0, size: 4, head: 8, sizeOf: (at) => data.readUInt32BE(at), isEven: true }).get("COMM");
    // The rate is a number of 80 bits. One packet of the format ima4 holds 64 samples.
    const rate = Number(about.readBigUInt64BE(10)) * 2 ** (about.readUInt16BE(8) - 16_383 - 63);
    return (about.readUInt32BE(2) * (about.toString("latin1", 18, 22) === "ima4" ? 64 : 1)) / rate;
  },
  caff(data) {
    const all = parts(data, { from: 8, name: 0, size: 4, head: 12, sizeOf: (at) => Number(data.readBigInt64BE(at)) }), about = all.get("desc"), packets = all.get("pakt"), rate = about.readDoubleBE(0);
    return packets ? Number(packets.readBigInt64BE(8)) / rate : ((all.get("data").length - 4) / about.readUInt32BE(16)) * about.readUInt32BE(20) / rate;
  },
  ftyp(data) {
    const boxes = (box) => parts(box, { from: 0, name: 4, size: 0, head: 8, sizeOf: (at) => { const size = box.readUInt32BE(at); return size === 0 ? -1 : Math.max(size - 8, 0); } });
    const film = boxes(data).get("moov"), about = boxes(film).get("mvhd"), long = about[0] === 1;
    // AAC fills its first and last packets, and Apple's encoder writes beside them how many samples are the sound.
    const samples = / 0{8} [\dA-F]{8} [\dA-F]{8} ([\dA-F]{16}) /.exec(film.toString("latin1"))?.[1];
    if (samples) return Number.parseInt(samples, 16) / boxes(boxes(boxes(film).get("trak")).get("mdia")).get("mdhd").readUInt32BE(12);
    return long ? Number(about.readBigUInt64BE(24)) / about.readUInt32BE(20) : about.readUInt32BE(16) / about.readUInt32BE(12);
  },
};

/** In seconds; `undefined` when its head does not say it. */
export function secondsOf(data) {
  const kind = data.toString("latin1", 0, 4), read = readers[data.toString("latin1", 4, 8) === "ftyp" ? "ftyp" : kind];
  // A stranger wrote the file, so a number can lead past its end, and a part can be missing.
  try { const seconds = read(data); return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined; } catch { return undefined; }
}

/** An encoder fills its last packet, so what was cut at the limit is a little longer. */
export const isTooLong = (seconds) => seconds > LONGEST + 0.05;
