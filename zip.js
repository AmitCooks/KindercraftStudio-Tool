/* Carnations Studio – small ZIP file writer (no dependencies, works offline).
   Photos (JPEG / PNG) are already compressed, so entries are stored as-is. */
(function (global) {
  'use strict';

  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8(str) {
    return new TextEncoder().encode(str);
  }

  function dosTime(date) {
    var d = date || new Date();
    var year = Math.max(1980, d.getFullYear());
    return {
      time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31),
      date: (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
    };
  }

  function ZipWriter() {
    this.entries = [];
    this.parts = [];
    this.offset = 0;
  }

  /* Add one file. Resolves when the data is read and the local header is built. */
  ZipWriter.prototype.add = function (name, blob, date) {
    var self = this;
    return blob.arrayBuffer().then(function (buffer) {
      var data = new Uint8Array(buffer);
      var nameBytes = utf8(name);
      var t = dosTime(date);
      var crc = crc32(data);
      if (self.offset + 30 + nameBytes.length + data.length > 0xFFFFFFFF) {
        throw new Error('The ZIP file would be larger than 4 GB. Process fewer photos at once.');
      }
      var header = new Uint8Array(30 + nameBytes.length);
      var v = new DataView(header.buffer);
      v.setUint32(0, 0x04034b50, true);   // local file header signature
      v.setUint16(4, 20, true);           // version needed
      v.setUint16(6, 0x0800, true);       // UTF-8 file names
      v.setUint16(8, 0, true);            // method: stored
      v.setUint16(10, t.time, true);
      v.setUint16(12, t.date, true);
      v.setUint32(14, crc, true);
      v.setUint32(18, data.length, true);
      v.setUint32(22, data.length, true);
      v.setUint16(26, nameBytes.length, true);
      v.setUint16(28, 0, true);
      header.set(nameBytes, 30);

      self.entries.push({
        nameBytes: nameBytes,
        crc: crc,
        size: data.length,
        offset: self.offset,
        time: t.time,
        date: t.date
      });
      self.parts.push(header, data);
      self.offset += header.length + data.length;
    });
  };

  /* Build the final ZIP blob. */
  ZipWriter.prototype.generate = function () {
    var central = [];
    var centralSize = 0;
    for (var i = 0; i < this.entries.length; i++) {
      var e = this.entries[i];
      var h = new Uint8Array(46 + e.nameBytes.length);
      var v = new DataView(h.buffer);
      v.setUint32(0, 0x02014b50, true);   // central directory signature
      v.setUint16(4, 20, true);           // version made by
      v.setUint16(6, 20, true);           // version needed
      v.setUint16(8, 0x0800, true);       // UTF-8 file names
      v.setUint16(10, 0, true);           // method: stored
      v.setUint16(12, e.time, true);
      v.setUint16(14, e.date, true);
      v.setUint32(16, e.crc, true);
      v.setUint32(20, e.size, true);
      v.setUint32(24, e.size, true);
      v.setUint16(28, e.nameBytes.length, true);
      v.setUint16(30, 0, true);           // extra length
      v.setUint16(32, 0, true);           // comment length
      v.setUint16(34, 0, true);           // disk number
      v.setUint16(36, 0, true);           // internal attributes
      v.setUint32(38, 0, true);           // external attributes
      v.setUint32(42, e.offset, true);    // local header offset
      h.set(e.nameBytes, 46);
      central.push(h);
      centralSize += h.length;
    }

    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);    // end of central directory signature
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, this.entries.length, true);
    ev.setUint16(10, this.entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, this.offset, true);
    ev.setUint16(20, 0, true);

    var parts = this.parts.concat(central);
    parts.push(end);
    return new Blob(parts, { type: 'application/zip' });
  };

  global.CarnationsZip = {
    ZipWriter: ZipWriter,
    crc32: crc32
  };
})(window);
