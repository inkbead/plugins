import { crc32 } from "node:zlib";
import { byName } from "./read.mjs";

/**
 * A zip whose bytes follow from the files alone: sorted names, one fixed date, no extra fields.
 * shortcut: stored, not deflated, so no zlib version can change a bundle's hash; deflate once bundles get big enough to matter.
 */
export function zip(files) {
  const locals = [], central = [];
  let offset = 0;
  for (const [path, data] of [...files].sort(([a], [b]) => byName(a, b))) {
    const name = Buffer.from(path);
    // The 26 bytes that a file's own header and the directory at the end have in common.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0); // unzip 2.0
    shared.writeUInt16LE(0x0800, 2); // names are UTF-8
    shared.writeUInt16LE(0x0021, 8); // 1 January 1980
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14);
    // What begins with #! is a program, and whoever unpacks it wants to run it.
    tail.writeUInt32LE(((data.toString("latin1", 0, 2) === "#!" ? 0o100755 : 0o100644) << 16) >>> 0, 6);
    tail.writeUInt32LE(offset, 10);
    locals.push(Buffer.from("PK\x03\x04", "latin1"), shared, name, data);
    central.push(Buffer.from("PK\x01\x02\x14\x03", "latin1"), shared, tail, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(18);
  end.writeUInt16LE(files.size, 4);
  end.writeUInt16LE(files.size, 6);
  end.writeUInt32LE(directory.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...locals, directory, Buffer.from("PK\x05\x06", "latin1"), end]);
}
