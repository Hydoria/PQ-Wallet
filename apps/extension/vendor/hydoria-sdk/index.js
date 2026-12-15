var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod2) => function __require() {
  try {
    return mod2 || (0, cb[__getOwnPropNames(cb)[0]])((mod2 = { exports: {} }).exports, mod2), mod2.exports;
  } catch (e) {
    throw mod2 = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod2, isNodeMode, target) => (target = mod2 != null ? __create(__getProtoOf(mod2)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod2 || !mod2.__esModule ? __defProp(target, "default", { value: mod2, enumerable: true }) : target,
  mod2
));

// node_modules/base64-js/index.js
var require_base64_js = __commonJS({
  "node_modules/base64-js/index.js"(exports) {
    "use strict";
    exports.byteLength = byteLength;
    exports.toByteArray = toByteArray;
    exports.fromByteArray = fromByteArray;
    var lookup = [];
    var revLookup = [];
    var Arr = typeof Uint8Array !== "undefined" ? Uint8Array : Array;
    var code = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (i = 0, len = code.length; i < len; ++i) {
      lookup[i] = code[i];
      revLookup[code.charCodeAt(i)] = i;
    }
    var i;
    var len;
    revLookup["-".charCodeAt(0)] = 62;
    revLookup["_".charCodeAt(0)] = 63;
    function getLens(b64) {
      var len2 = b64.length;
      if (len2 % 4 > 0) {
        throw new Error("Invalid string. Length must be a multiple of 4");
      }
      var validLen = b64.indexOf("=");
      if (validLen === -1) validLen = len2;
      var placeHoldersLen = validLen === len2 ? 0 : 4 - validLen % 4;
      return [validLen, placeHoldersLen];
    }
    function byteLength(b64) {
      var lens = getLens(b64);
      var validLen = lens[0];
      var placeHoldersLen = lens[1];
      return (validLen + placeHoldersLen) * 3 / 4 - placeHoldersLen;
    }
    function _byteLength(b64, validLen, placeHoldersLen) {
      return (validLen + placeHoldersLen) * 3 / 4 - placeHoldersLen;
    }
    function toByteArray(b64) {
      var tmp;
      var lens = getLens(b64);
      var validLen = lens[0];
      var placeHoldersLen = lens[1];
      var arr = new Arr(_byteLength(b64, validLen, placeHoldersLen));
      var curByte = 0;
      var len2 = placeHoldersLen > 0 ? validLen - 4 : validLen;
      var i2;
      for (i2 = 0; i2 < len2; i2 += 4) {
        tmp = revLookup[b64.charCodeAt(i2)] << 18 | revLookup[b64.charCodeAt(i2 + 1)] << 12 | revLookup[b64.charCodeAt(i2 + 2)] << 6 | revLookup[b64.charCodeAt(i2 + 3)];
        arr[curByte++] = tmp >> 16 & 255;
        arr[curByte++] = tmp >> 8 & 255;
        arr[curByte++] = tmp & 255;
      }
      if (placeHoldersLen === 2) {
        tmp = revLookup[b64.charCodeAt(i2)] << 2 | revLookup[b64.charCodeAt(i2 + 1)] >> 4;
        arr[curByte++] = tmp & 255;
      }
      if (placeHoldersLen === 1) {
        tmp = revLookup[b64.charCodeAt(i2)] << 10 | revLookup[b64.charCodeAt(i2 + 1)] << 4 | revLookup[b64.charCodeAt(i2 + 2)] >> 2;
        arr[curByte++] = tmp >> 8 & 255;
        arr[curByte++] = tmp & 255;
      }
      return arr;
    }
    function tripletToBase64(num) {
      return lookup[num >> 18 & 63] + lookup[num >> 12 & 63] + lookup[num >> 6 & 63] + lookup[num & 63];
    }
    function encodeChunk(uint8, start, end) {
      var tmp;
      var output = [];
      for (var i2 = start; i2 < end; i2 += 3) {
        tmp = (uint8[i2] << 16 & 16711680) + (uint8[i2 + 1] << 8 & 65280) + (uint8[i2 + 2] & 255);
        output.push(tripletToBase64(tmp));
      }
      return output.join("");
    }
    function fromByteArray(uint8) {
      var tmp;
      var len2 = uint8.length;
      var extraBytes = len2 % 3;
      var parts = [];
      var maxChunkLength = 16383;
      for (var i2 = 0, len22 = len2 - extraBytes; i2 < len22; i2 += maxChunkLength) {
        parts.push(encodeChunk(uint8, i2, i2 + maxChunkLength > len22 ? len22 : i2 + maxChunkLength));
      }
      if (extraBytes === 1) {
        tmp = uint8[len2 - 1];
        parts.push(
          lookup[tmp >> 2] + lookup[tmp << 4 & 63] + "=="
        );
      } else if (extraBytes === 2) {
        tmp = (uint8[len2 - 2] << 8) + uint8[len2 - 1];
        parts.push(
          lookup[tmp >> 10] + lookup[tmp >> 4 & 63] + lookup[tmp << 2 & 63] + "="
        );
      }
      return parts.join("");
    }
  }
});

// node_modules/ieee754/index.js
var require_ieee754 = __commonJS({
  "node_modules/ieee754/index.js"(exports) {
    /*! ieee754. BSD-3-Clause License. Feross Aboukhadijeh <https://feross.org/opensource> */
    exports.read = function(buffer, offset, isLE2, mLen, nBytes) {
      var e, m;
      var eLen = nBytes * 8 - mLen - 1;
      var eMax = (1 << eLen) - 1;
      var eBias = eMax >> 1;
      var nBits = -7;
      var i = isLE2 ? nBytes - 1 : 0;
      var d = isLE2 ? -1 : 1;
      var s = buffer[offset + i];
      i += d;
      e = s & (1 << -nBits) - 1;
      s >>= -nBits;
      nBits += eLen;
      for (; nBits > 0; e = e * 256 + buffer[offset + i], i += d, nBits -= 8) {
      }
      m = e & (1 << -nBits) - 1;
      e >>= -nBits;
      nBits += mLen;
      for (; nBits > 0; m = m * 256 + buffer[offset + i], i += d, nBits -= 8) {
      }
      if (e === 0) {
        e = 1 - eBias;
      } else if (e === eMax) {
        return m ? NaN : (s ? -1 : 1) * Infinity;
      } else {
        m = m + Math.pow(2, mLen);
        e = e - eBias;
      }
      return (s ? -1 : 1) * m * Math.pow(2, e - mLen);
    };
    exports.write = function(buffer, value, offset, isLE2, mLen, nBytes) {
      var e, m, c;
      var eLen = nBytes * 8 - mLen - 1;
      var eMax = (1 << eLen) - 1;
      var eBias = eMax >> 1;
      var rt = mLen === 23 ? Math.pow(2, -24) - Math.pow(2, -77) : 0;
      var i = isLE2 ? 0 : nBytes - 1;
      var d = isLE2 ? 1 : -1;
      var s = value < 0 || value === 0 && 1 / value < 0 ? 1 : 0;
      value = Math.abs(value);
      if (isNaN(value) || value === Infinity) {
        m = isNaN(value) ? 1 : 0;
        e = eMax;
      } else {
        e = Math.floor(Math.log(value) / Math.LN2);
        if (value * (c = Math.pow(2, -e)) < 1) {
          e--;
          c *= 2;
        }
        if (e + eBias >= 1) {
          value += rt / c;
        } else {
          value += rt * Math.pow(2, 1 - eBias);
        }
        if (value * c >= 2) {
          e++;
          c /= 2;
        }
        if (e + eBias >= eMax) {
          m = 0;
          e = eMax;
        } else if (e + eBias >= 1) {
          m = (value * c - 1) * Math.pow(2, mLen);
          e = e + eBias;
        } else {
          m = value * Math.pow(2, eBias - 1) * Math.pow(2, mLen);
          e = 0;
        }
      }
      for (; mLen >= 8; buffer[offset + i] = m & 255, i += d, m /= 256, mLen -= 8) {
      }
      e = e << mLen | m;
      eLen += mLen;
      for (; eLen > 0; buffer[offset + i] = e & 255, i += d, e /= 256, eLen -= 8) {
      }
      buffer[offset + i - d] |= s * 128;
    };
  }
});

// node_modules/buffer/index.js
var require_buffer = __commonJS({
  "node_modules/buffer/index.js"(exports) {
    "use strict";
    /*!
     * The buffer module from node.js, for the browser.
     *
     * @author   Feross Aboukhadijeh <https://feross.org>
     * @license  MIT
     */
    var base64 = require_base64_js();
    var ieee754 = require_ieee754();
    var customInspectSymbol = typeof Symbol === "function" && typeof Symbol["for"] === "function" ? Symbol["for"]("nodejs.util.inspect.custom") : null;
    exports.Buffer = Buffer35;
    exports.SlowBuffer = SlowBuffer;
    exports.INSPECT_MAX_BYTES = 50;
    var K_MAX_LENGTH = 2147483647;
    exports.kMaxLength = K_MAX_LENGTH;
    Buffer35.TYPED_ARRAY_SUPPORT = typedArraySupport();
    if (!Buffer35.TYPED_ARRAY_SUPPORT && typeof console !== "undefined" && typeof console.error === "function") {
      console.error(
        "This browser lacks typed array (Uint8Array) support which is required by `buffer` v5.x. Use `buffer` v4.x if you require old browser support."
      );
    }
    function typedArraySupport() {
      try {
        const arr = new Uint8Array(1);
        const proto = { foo: function() {
          return 42;
        } };
        Object.setPrototypeOf(proto, Uint8Array.prototype);
        Object.setPrototypeOf(arr, proto);
        return arr.foo() === 42;
      } catch (e) {
        return false;
      }
    }
    Object.defineProperty(Buffer35.prototype, "parent", {
      enumerable: true,
      get: function() {
        if (!Buffer35.isBuffer(this)) return void 0;
        return this.buffer;
      }
    });
    Object.defineProperty(Buffer35.prototype, "offset", {
      enumerable: true,
      get: function() {
        if (!Buffer35.isBuffer(this)) return void 0;
        return this.byteOffset;
      }
    });
    function createBuffer(length) {
      if (length > K_MAX_LENGTH) {
        throw new RangeError('The value "' + length + '" is invalid for option "size"');
      }
      const buf = new Uint8Array(length);
      Object.setPrototypeOf(buf, Buffer35.prototype);
      return buf;
    }
    function Buffer35(arg, encodingOrOffset, length) {
      if (typeof arg === "number") {
        if (typeof encodingOrOffset === "string") {
          throw new TypeError(
            'The "string" argument must be of type string. Received type number'
          );
        }
        return allocUnsafe(arg);
      }
      return from(arg, encodingOrOffset, length);
    }
    Buffer35.poolSize = 8192;
    function from(value, encodingOrOffset, length) {
      if (typeof value === "string") {
        return fromString(value, encodingOrOffset);
      }
      if (ArrayBuffer.isView(value)) {
        return fromArrayView(value);
      }
      if (value == null) {
        throw new TypeError(
          "The first argument must be one of type string, Buffer, ArrayBuffer, Array, or Array-like Object. Received type " + typeof value
        );
      }
      if (isInstance(value, ArrayBuffer) || value && isInstance(value.buffer, ArrayBuffer)) {
        return fromArrayBuffer(value, encodingOrOffset, length);
      }
      if (typeof SharedArrayBuffer !== "undefined" && (isInstance(value, SharedArrayBuffer) || value && isInstance(value.buffer, SharedArrayBuffer))) {
        return fromArrayBuffer(value, encodingOrOffset, length);
      }
      if (typeof value === "number") {
        throw new TypeError(
          'The "value" argument must not be of type number. Received type number'
        );
      }
      const valueOf = value.valueOf && value.valueOf();
      if (valueOf != null && valueOf !== value) {
        return Buffer35.from(valueOf, encodingOrOffset, length);
      }
      const b = fromObject(value);
      if (b) return b;
      if (typeof Symbol !== "undefined" && Symbol.toPrimitive != null && typeof value[Symbol.toPrimitive] === "function") {
        return Buffer35.from(value[Symbol.toPrimitive]("string"), encodingOrOffset, length);
      }
      throw new TypeError(
        "The first argument must be one of type string, Buffer, ArrayBuffer, Array, or Array-like Object. Received type " + typeof value
      );
    }
    Buffer35.from = function(value, encodingOrOffset, length) {
      return from(value, encodingOrOffset, length);
    };
    Object.setPrototypeOf(Buffer35.prototype, Uint8Array.prototype);
    Object.setPrototypeOf(Buffer35, Uint8Array);
    function assertSize(size) {
      if (typeof size !== "number") {
        throw new TypeError('"size" argument must be of type number');
      } else if (size < 0) {
        throw new RangeError('The value "' + size + '" is invalid for option "size"');
      }
    }
    function alloc(size, fill, encoding) {
      assertSize(size);
      if (size <= 0) {
        return createBuffer(size);
      }
      if (fill !== void 0) {
        return typeof encoding === "string" ? createBuffer(size).fill(fill, encoding) : createBuffer(size).fill(fill);
      }
      return createBuffer(size);
    }
    Buffer35.alloc = function(size, fill, encoding) {
      return alloc(size, fill, encoding);
    };
    function allocUnsafe(size) {
      assertSize(size);
      return createBuffer(size < 0 ? 0 : checked(size) | 0);
    }
    Buffer35.allocUnsafe = function(size) {
      return allocUnsafe(size);
    };
    Buffer35.allocUnsafeSlow = function(size) {
      return allocUnsafe(size);
    };
    function fromString(string, encoding) {
      if (typeof encoding !== "string" || encoding === "") {
        encoding = "utf8";
      }
      if (!Buffer35.isEncoding(encoding)) {
        throw new TypeError("Unknown encoding: " + encoding);
      }
      const length = byteLength(string, encoding) | 0;
      let buf = createBuffer(length);
      const actual = buf.write(string, encoding);
      if (actual !== length) {
        buf = buf.slice(0, actual);
      }
      return buf;
    }
    function fromArrayLike(array) {
      const length = array.length < 0 ? 0 : checked(array.length) | 0;
      const buf = createBuffer(length);
      for (let i = 0; i < length; i += 1) {
        buf[i] = array[i] & 255;
      }
      return buf;
    }
    function fromArrayView(arrayView) {
      if (isInstance(arrayView, Uint8Array)) {
        const copy = new Uint8Array(arrayView);
        return fromArrayBuffer(copy.buffer, copy.byteOffset, copy.byteLength);
      }
      return fromArrayLike(arrayView);
    }
    function fromArrayBuffer(array, byteOffset, length) {
      if (byteOffset < 0 || array.byteLength < byteOffset) {
        throw new RangeError('"offset" is outside of buffer bounds');
      }
      if (array.byteLength < byteOffset + (length || 0)) {
        throw new RangeError('"length" is outside of buffer bounds');
      }
      let buf;
      if (byteOffset === void 0 && length === void 0) {
        buf = new Uint8Array(array);
      } else if (length === void 0) {
        buf = new Uint8Array(array, byteOffset);
      } else {
        buf = new Uint8Array(array, byteOffset, length);
      }
      Object.setPrototypeOf(buf, Buffer35.prototype);
      return buf;
    }
    function fromObject(obj) {
      if (Buffer35.isBuffer(obj)) {
        const len = checked(obj.length) | 0;
        const buf = createBuffer(len);
        if (buf.length === 0) {
          return buf;
        }
        obj.copy(buf, 0, 0, len);
        return buf;
      }
      if (obj.length !== void 0) {
        if (typeof obj.length !== "number" || numberIsNaN(obj.length)) {
          return createBuffer(0);
        }
        return fromArrayLike(obj);
      }
      if (obj.type === "Buffer" && Array.isArray(obj.data)) {
        return fromArrayLike(obj.data);
      }
    }
    function checked(length) {
      if (length >= K_MAX_LENGTH) {
        throw new RangeError("Attempt to allocate Buffer larger than maximum size: 0x" + K_MAX_LENGTH.toString(16) + " bytes");
      }
      return length | 0;
    }
    function SlowBuffer(length) {
      if (+length != length) {
        length = 0;
      }
      return Buffer35.alloc(+length);
    }
    Buffer35.isBuffer = function isBuffer(b) {
      return b != null && b._isBuffer === true && b !== Buffer35.prototype;
    };
    Buffer35.compare = function compare(a, b) {
      if (isInstance(a, Uint8Array)) a = Buffer35.from(a, a.offset, a.byteLength);
      if (isInstance(b, Uint8Array)) b = Buffer35.from(b, b.offset, b.byteLength);
      if (!Buffer35.isBuffer(a) || !Buffer35.isBuffer(b)) {
        throw new TypeError(
          'The "buf1", "buf2" arguments must be one of type Buffer or Uint8Array'
        );
      }
      if (a === b) return 0;
      let x = a.length;
      let y = b.length;
      for (let i = 0, len = Math.min(x, y); i < len; ++i) {
        if (a[i] !== b[i]) {
          x = a[i];
          y = b[i];
          break;
        }
      }
      if (x < y) return -1;
      if (y < x) return 1;
      return 0;
    };
    Buffer35.isEncoding = function isEncoding(encoding) {
      switch (String(encoding).toLowerCase()) {
        case "hex":
        case "utf8":
        case "utf-8":
        case "ascii":
        case "latin1":
        case "binary":
        case "base64":
        case "ucs2":
        case "ucs-2":
        case "utf16le":
        case "utf-16le":
          return true;
        default:
          return false;
      }
    };
    Buffer35.concat = function concat(list, length) {
      if (!Array.isArray(list)) {
        throw new TypeError('"list" argument must be an Array of Buffers');
      }
      if (list.length === 0) {
        return Buffer35.alloc(0);
      }
      let i;
      if (length === void 0) {
        length = 0;
        for (i = 0; i < list.length; ++i) {
          length += list[i].length;
        }
      }
      const buffer = Buffer35.allocUnsafe(length);
      let pos = 0;
      for (i = 0; i < list.length; ++i) {
        let buf = list[i];
        if (isInstance(buf, Uint8Array)) {
          if (pos + buf.length > buffer.length) {
            if (!Buffer35.isBuffer(buf)) buf = Buffer35.from(buf);
            buf.copy(buffer, pos);
          } else {
            Uint8Array.prototype.set.call(
              buffer,
              buf,
              pos
            );
          }
        } else if (!Buffer35.isBuffer(buf)) {
          throw new TypeError('"list" argument must be an Array of Buffers');
        } else {
          buf.copy(buffer, pos);
        }
        pos += buf.length;
      }
      return buffer;
    };
    function byteLength(string, encoding) {
      if (Buffer35.isBuffer(string)) {
        return string.length;
      }
      if (ArrayBuffer.isView(string) || isInstance(string, ArrayBuffer)) {
        return string.byteLength;
      }
      if (typeof string !== "string") {
        throw new TypeError(
          'The "string" argument must be one of type string, Buffer, or ArrayBuffer. Received type ' + typeof string
        );
      }
      const len = string.length;
      const mustMatch = arguments.length > 2 && arguments[2] === true;
      if (!mustMatch && len === 0) return 0;
      let loweredCase = false;
      for (; ; ) {
        switch (encoding) {
          case "ascii":
          case "latin1":
          case "binary":
            return len;
          case "utf8":
          case "utf-8":
            return utf8ToBytes(string).length;
          case "ucs2":
          case "ucs-2":
          case "utf16le":
          case "utf-16le":
            return len * 2;
          case "hex":
            return len >>> 1;
          case "base64":
            return base64ToBytes(string).length;
          default:
            if (loweredCase) {
              return mustMatch ? -1 : utf8ToBytes(string).length;
            }
            encoding = ("" + encoding).toLowerCase();
            loweredCase = true;
        }
      }
    }
    Buffer35.byteLength = byteLength;
    function slowToString(encoding, start, end) {
      let loweredCase = false;
      if (start === void 0 || start < 0) {
        start = 0;
      }
      if (start > this.length) {
        return "";
      }
      if (end === void 0 || end > this.length) {
        end = this.length;
      }
      if (end <= 0) {
        return "";
      }
      end >>>= 0;
      start >>>= 0;
      if (end <= start) {
        return "";
      }
      if (!encoding) encoding = "utf8";
      while (true) {
        switch (encoding) {
          case "hex":
            return hexSlice(this, start, end);
          case "utf8":
          case "utf-8":
            return utf8Slice(this, start, end);
          case "ascii":
            return asciiSlice(this, start, end);
          case "latin1":
          case "binary":
            return latin1Slice(this, start, end);
          case "base64":
            return base64Slice(this, start, end);
          case "ucs2":
          case "ucs-2":
          case "utf16le":
          case "utf-16le":
            return utf16leSlice(this, start, end);
          default:
            if (loweredCase) throw new TypeError("Unknown encoding: " + encoding);
            encoding = (encoding + "").toLowerCase();
            loweredCase = true;
        }
      }
    }
    Buffer35.prototype._isBuffer = true;
    function swap(b, n, m) {
      const i = b[n];
      b[n] = b[m];
      b[m] = i;
    }
    Buffer35.prototype.swap16 = function swap16() {
      const len = this.length;
      if (len % 2 !== 0) {
        throw new RangeError("Buffer size must be a multiple of 16-bits");
      }
      for (let i = 0; i < len; i += 2) {
        swap(this, i, i + 1);
      }
      return this;
    };
    Buffer35.prototype.swap32 = function swap32() {
      const len = this.length;
      if (len % 4 !== 0) {
        throw new RangeError("Buffer size must be a multiple of 32-bits");
      }
      for (let i = 0; i < len; i += 4) {
        swap(this, i, i + 3);
        swap(this, i + 1, i + 2);
      }
      return this;
    };
    Buffer35.prototype.swap64 = function swap64() {
      const len = this.length;
      if (len % 8 !== 0) {
        throw new RangeError("Buffer size must be a multiple of 64-bits");
      }
      for (let i = 0; i < len; i += 8) {
        swap(this, i, i + 7);
        swap(this, i + 1, i + 6);
        swap(this, i + 2, i + 5);
        swap(this, i + 3, i + 4);
      }
      return this;
    };
    Buffer35.prototype.toString = function toString() {
      const length = this.length;
      if (length === 0) return "";
      if (arguments.length === 0) return utf8Slice(this, 0, length);
      return slowToString.apply(this, arguments);
    };
    Buffer35.prototype.toLocaleString = Buffer35.prototype.toString;
    Buffer35.prototype.equals = function equals(b) {
      if (!Buffer35.isBuffer(b)) throw new TypeError("Argument must be a Buffer");
      if (this === b) return true;
      return Buffer35.compare(this, b) === 0;
    };
    Buffer35.prototype.inspect = function inspect() {
      let str = "";
      const max = exports.INSPECT_MAX_BYTES;
      str = this.toString("hex", 0, max).replace(/(.{2})/g, "$1 ").trim();
      if (this.length > max) str += " ... ";
      return "<Buffer " + str + ">";
    };
    if (customInspectSymbol) {
      Buffer35.prototype[customInspectSymbol] = Buffer35.prototype.inspect;
    }
    Buffer35.prototype.compare = function compare(target, start, end, thisStart, thisEnd) {
      if (isInstance(target, Uint8Array)) {
        target = Buffer35.from(target, target.offset, target.byteLength);
      }
      if (!Buffer35.isBuffer(target)) {
        throw new TypeError(
          'The "target" argument must be one of type Buffer or Uint8Array. Received type ' + typeof target
        );
      }
      if (start === void 0) {
        start = 0;
      }
      if (end === void 0) {
        end = target ? target.length : 0;
      }
      if (thisStart === void 0) {
        thisStart = 0;
      }
      if (thisEnd === void 0) {
        thisEnd = this.length;
      }
      if (start < 0 || end > target.length || thisStart < 0 || thisEnd > this.length) {
        throw new RangeError("out of range index");
      }
      if (thisStart >= thisEnd && start >= end) {
        return 0;
      }
      if (thisStart >= thisEnd) {
        return -1;
      }
      if (start >= end) {
        return 1;
      }
      start >>>= 0;
      end >>>= 0;
      thisStart >>>= 0;
      thisEnd >>>= 0;
      if (this === target) return 0;
      let x = thisEnd - thisStart;
      let y = end - start;
      const len = Math.min(x, y);
      const thisCopy = this.slice(thisStart, thisEnd);
      const targetCopy = target.slice(start, end);
      for (let i = 0; i < len; ++i) {
        if (thisCopy[i] !== targetCopy[i]) {
          x = thisCopy[i];
          y = targetCopy[i];
          break;
        }
      }
      if (x < y) return -1;
      if (y < x) return 1;
      return 0;
    };
    function bidirectionalIndexOf(buffer, val, byteOffset, encoding, dir) {
      if (buffer.length === 0) return -1;
      if (typeof byteOffset === "string") {
        encoding = byteOffset;
        byteOffset = 0;
      } else if (byteOffset > 2147483647) {
        byteOffset = 2147483647;
      } else if (byteOffset < -2147483648) {
        byteOffset = -2147483648;
      }
      byteOffset = +byteOffset;
      if (numberIsNaN(byteOffset)) {
        byteOffset = dir ? 0 : buffer.length - 1;
      }
      if (byteOffset < 0) byteOffset = buffer.length + byteOffset;
      if (byteOffset >= buffer.length) {
        if (dir) return -1;
        else byteOffset = buffer.length - 1;
      } else if (byteOffset < 0) {
        if (dir) byteOffset = 0;
        else return -1;
      }
      if (typeof val === "string") {
        val = Buffer35.from(val, encoding);
      }
      if (Buffer35.isBuffer(val)) {
        if (val.length === 0) {
          return -1;
        }
        return arrayIndexOf(buffer, val, byteOffset, encoding, dir);
      } else if (typeof val === "number") {
        val = val & 255;
        if (typeof Uint8Array.prototype.indexOf === "function") {
          if (dir) {
            return Uint8Array.prototype.indexOf.call(buffer, val, byteOffset);
          } else {
            return Uint8Array.prototype.lastIndexOf.call(buffer, val, byteOffset);
          }
        }
        return arrayIndexOf(buffer, [val], byteOffset, encoding, dir);
      }
      throw new TypeError("val must be string, number or Buffer");
    }
    function arrayIndexOf(arr, val, byteOffset, encoding, dir) {
      let indexSize = 1;
      let arrLength = arr.length;
      let valLength = val.length;
      if (encoding !== void 0) {
        encoding = String(encoding).toLowerCase();
        if (encoding === "ucs2" || encoding === "ucs-2" || encoding === "utf16le" || encoding === "utf-16le") {
          if (arr.length < 2 || val.length < 2) {
            return -1;
          }
          indexSize = 2;
          arrLength /= 2;
          valLength /= 2;
          byteOffset /= 2;
        }
      }
      function read(buf, i2) {
        if (indexSize === 1) {
          return buf[i2];
        } else {
          return buf.readUInt16BE(i2 * indexSize);
        }
      }
      let i;
      if (dir) {
        let foundIndex = -1;
        for (i = byteOffset; i < arrLength; i++) {
          if (read(arr, i) === read(val, foundIndex === -1 ? 0 : i - foundIndex)) {
            if (foundIndex === -1) foundIndex = i;
            if (i - foundIndex + 1 === valLength) return foundIndex * indexSize;
          } else {
            if (foundIndex !== -1) i -= i - foundIndex;
            foundIndex = -1;
          }
        }
      } else {
        if (byteOffset + valLength > arrLength) byteOffset = arrLength - valLength;
        for (i = byteOffset; i >= 0; i--) {
          let found = true;
          for (let j = 0; j < valLength; j++) {
            if (read(arr, i + j) !== read(val, j)) {
              found = false;
              break;
            }
          }
          if (found) return i;
        }
      }
      return -1;
    }
    Buffer35.prototype.includes = function includes(val, byteOffset, encoding) {
      return this.indexOf(val, byteOffset, encoding) !== -1;
    };
    Buffer35.prototype.indexOf = function indexOf(val, byteOffset, encoding) {
      return bidirectionalIndexOf(this, val, byteOffset, encoding, true);
    };
    Buffer35.prototype.lastIndexOf = function lastIndexOf(val, byteOffset, encoding) {
      return bidirectionalIndexOf(this, val, byteOffset, encoding, false);
    };
    function hexWrite(buf, string, offset, length) {
      offset = Number(offset) || 0;
      const remaining = buf.length - offset;
      if (!length) {
        length = remaining;
      } else {
        length = Number(length);
        if (length > remaining) {
          length = remaining;
        }
      }
      const strLen = string.length;
      if (length > strLen / 2) {
        length = strLen / 2;
      }
      let i;
      for (i = 0; i < length; ++i) {
        const parsed = parseInt(string.substr(i * 2, 2), 16);
        if (numberIsNaN(parsed)) return i;
        buf[offset + i] = parsed;
      }
      return i;
    }
    function utf8Write(buf, string, offset, length) {
      return blitBuffer(utf8ToBytes(string, buf.length - offset), buf, offset, length);
    }
    function asciiWrite(buf, string, offset, length) {
      return blitBuffer(asciiToBytes(string), buf, offset, length);
    }
    function base64Write(buf, string, offset, length) {
      return blitBuffer(base64ToBytes(string), buf, offset, length);
    }
    function ucs2Write(buf, string, offset, length) {
      return blitBuffer(utf16leToBytes(string, buf.length - offset), buf, offset, length);
    }
    Buffer35.prototype.write = function write(string, offset, length, encoding) {
      if (offset === void 0) {
        encoding = "utf8";
        length = this.length;
        offset = 0;
      } else if (length === void 0 && typeof offset === "string") {
        encoding = offset;
        length = this.length;
        offset = 0;
      } else if (isFinite(offset)) {
        offset = offset >>> 0;
        if (isFinite(length)) {
          length = length >>> 0;
          if (encoding === void 0) encoding = "utf8";
        } else {
          encoding = length;
          length = void 0;
        }
      } else {
        throw new Error(
          "Buffer.write(string, encoding, offset[, length]) is no longer supported"
        );
      }
      const remaining = this.length - offset;
      if (length === void 0 || length > remaining) length = remaining;
      if (string.length > 0 && (length < 0 || offset < 0) || offset > this.length) {
        throw new RangeError("Attempt to write outside buffer bounds");
      }
      if (!encoding) encoding = "utf8";
      let loweredCase = false;
      for (; ; ) {
        switch (encoding) {
          case "hex":
            return hexWrite(this, string, offset, length);
          case "utf8":
          case "utf-8":
            return utf8Write(this, string, offset, length);
          case "ascii":
          case "latin1":
          case "binary":
            return asciiWrite(this, string, offset, length);
          case "base64":
            return base64Write(this, string, offset, length);
          case "ucs2":
          case "ucs-2":
          case "utf16le":
          case "utf-16le":
            return ucs2Write(this, string, offset, length);
          default:
            if (loweredCase) throw new TypeError("Unknown encoding: " + encoding);
            encoding = ("" + encoding).toLowerCase();
            loweredCase = true;
        }
      }
    };
    Buffer35.prototype.toJSON = function toJSON() {
      return {
        type: "Buffer",
        data: Array.prototype.slice.call(this._arr || this, 0)
      };
    };
    function base64Slice(buf, start, end) {
      if (start === 0 && end === buf.length) {
        return base64.fromByteArray(buf);
      } else {
        return base64.fromByteArray(buf.slice(start, end));
      }
    }
    function utf8Slice(buf, start, end) {
      end = Math.min(buf.length, end);
      const res = [];
      let i = start;
      while (i < end) {
        const firstByte = buf[i];
        let codePoint = null;
        let bytesPerSequence = firstByte > 239 ? 4 : firstByte > 223 ? 3 : firstByte > 191 ? 2 : 1;
        if (i + bytesPerSequence <= end) {
          let secondByte, thirdByte, fourthByte, tempCodePoint;
          switch (bytesPerSequence) {
            case 1:
              if (firstByte < 128) {
                codePoint = firstByte;
              }
              break;
            case 2:
              secondByte = buf[i + 1];
              if ((secondByte & 192) === 128) {
                tempCodePoint = (firstByte & 31) << 6 | secondByte & 63;
                if (tempCodePoint > 127) {
                  codePoint = tempCodePoint;
                }
              }
              break;
            case 3:
              secondByte = buf[i + 1];
              thirdByte = buf[i + 2];
              if ((secondByte & 192) === 128 && (thirdByte & 192) === 128) {
                tempCodePoint = (firstByte & 15) << 12 | (secondByte & 63) << 6 | thirdByte & 63;
                if (tempCodePoint > 2047 && (tempCodePoint < 55296 || tempCodePoint > 57343)) {
                  codePoint = tempCodePoint;
                }
              }
              break;
            case 4:
              secondByte = buf[i + 1];
              thirdByte = buf[i + 2];
              fourthByte = buf[i + 3];
              if ((secondByte & 192) === 128 && (thirdByte & 192) === 128 && (fourthByte & 192) === 128) {
                tempCodePoint = (firstByte & 15) << 18 | (secondByte & 63) << 12 | (thirdByte & 63) << 6 | fourthByte & 63;
                if (tempCodePoint > 65535 && tempCodePoint < 1114112) {
                  codePoint = tempCodePoint;
                }
              }
          }
        }
        if (codePoint === null) {
          codePoint = 65533;
          bytesPerSequence = 1;
        } else if (codePoint > 65535) {
          codePoint -= 65536;
          res.push(codePoint >>> 10 & 1023 | 55296);
          codePoint = 56320 | codePoint & 1023;
        }
        res.push(codePoint);
        i += bytesPerSequence;
      }
      return decodeCodePointsArray(res);
    }
    var MAX_ARGUMENTS_LENGTH = 4096;
    function decodeCodePointsArray(codePoints) {
      const len = codePoints.length;
      if (len <= MAX_ARGUMENTS_LENGTH) {
        return String.fromCharCode.apply(String, codePoints);
      }
      let res = "";
      let i = 0;
      while (i < len) {
        res += String.fromCharCode.apply(
          String,
          codePoints.slice(i, i += MAX_ARGUMENTS_LENGTH)
        );
      }
      return res;
    }
    function asciiSlice(buf, start, end) {
      let ret = "";
      end = Math.min(buf.length, end);
      for (let i = start; i < end; ++i) {
        ret += String.fromCharCode(buf[i] & 127);
      }
      return ret;
    }
    function latin1Slice(buf, start, end) {
      let ret = "";
      end = Math.min(buf.length, end);
      for (let i = start; i < end; ++i) {
        ret += String.fromCharCode(buf[i]);
      }
      return ret;
    }
    function hexSlice(buf, start, end) {
      const len = buf.length;
      if (!start || start < 0) start = 0;
      if (!end || end < 0 || end > len) end = len;
      let out = "";
      for (let i = start; i < end; ++i) {
        out += hexSliceLookupTable[buf[i]];
      }
      return out;
    }
    function utf16leSlice(buf, start, end) {
      const bytes2 = buf.slice(start, end);
      let res = "";
      for (let i = 0; i < bytes2.length - 1; i += 2) {
        res += String.fromCharCode(bytes2[i] + bytes2[i + 1] * 256);
      }
      return res;
    }
    Buffer35.prototype.slice = function slice(start, end) {
      const len = this.length;
      start = ~~start;
      end = end === void 0 ? len : ~~end;
      if (start < 0) {
        start += len;
        if (start < 0) start = 0;
      } else if (start > len) {
        start = len;
      }
      if (end < 0) {
        end += len;
        if (end < 0) end = 0;
      } else if (end > len) {
        end = len;
      }
      if (end < start) end = start;
      const newBuf = this.subarray(start, end);
      Object.setPrototypeOf(newBuf, Buffer35.prototype);
      return newBuf;
    };
    function checkOffset(offset, ext, length) {
      if (offset % 1 !== 0 || offset < 0) throw new RangeError("offset is not uint");
      if (offset + ext > length) throw new RangeError("Trying to access beyond buffer length");
    }
    Buffer35.prototype.readUintLE = Buffer35.prototype.readUIntLE = function readUIntLE(offset, byteLength2, noAssert) {
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) checkOffset(offset, byteLength2, this.length);
      let val = this[offset];
      let mul = 1;
      let i = 0;
      while (++i < byteLength2 && (mul *= 256)) {
        val += this[offset + i] * mul;
      }
      return val;
    };
    Buffer35.prototype.readUintBE = Buffer35.prototype.readUIntBE = function readUIntBE(offset, byteLength2, noAssert) {
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) {
        checkOffset(offset, byteLength2, this.length);
      }
      let val = this[offset + --byteLength2];
      let mul = 1;
      while (byteLength2 > 0 && (mul *= 256)) {
        val += this[offset + --byteLength2] * mul;
      }
      return val;
    };
    Buffer35.prototype.readUint8 = Buffer35.prototype.readUInt8 = function readUInt8(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 1, this.length);
      return this[offset];
    };
    Buffer35.prototype.readUint16LE = Buffer35.prototype.readUInt16LE = function readUInt16LE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 2, this.length);
      return this[offset] | this[offset + 1] << 8;
    };
    Buffer35.prototype.readUint16BE = Buffer35.prototype.readUInt16BE = function readUInt16BE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 2, this.length);
      return this[offset] << 8 | this[offset + 1];
    };
    Buffer35.prototype.readUint32LE = Buffer35.prototype.readUInt32LE = function readUInt32LE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return (this[offset] | this[offset + 1] << 8 | this[offset + 2] << 16) + this[offset + 3] * 16777216;
    };
    Buffer35.prototype.readUint32BE = Buffer35.prototype.readUInt32BE = function readUInt32BE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return this[offset] * 16777216 + (this[offset + 1] << 16 | this[offset + 2] << 8 | this[offset + 3]);
    };
    Buffer35.prototype.readBigUInt64LE = defineBigIntMethod(function readBigUInt64LE(offset) {
      offset = offset >>> 0;
      validateNumber(offset, "offset");
      const first = this[offset];
      const last = this[offset + 7];
      if (first === void 0 || last === void 0) {
        boundsError(offset, this.length - 8);
      }
      const lo = first + this[++offset] * 2 ** 8 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 24;
      const hi = this[++offset] + this[++offset] * 2 ** 8 + this[++offset] * 2 ** 16 + last * 2 ** 24;
      return BigInt(lo) + (BigInt(hi) << BigInt(32));
    });
    Buffer35.prototype.readBigUInt64BE = defineBigIntMethod(function readBigUInt64BE(offset) {
      offset = offset >>> 0;
      validateNumber(offset, "offset");
      const first = this[offset];
      const last = this[offset + 7];
      if (first === void 0 || last === void 0) {
        boundsError(offset, this.length - 8);
      }
      const hi = first * 2 ** 24 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 8 + this[++offset];
      const lo = this[++offset] * 2 ** 24 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 8 + last;
      return (BigInt(hi) << BigInt(32)) + BigInt(lo);
    });
    Buffer35.prototype.readIntLE = function readIntLE(offset, byteLength2, noAssert) {
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) checkOffset(offset, byteLength2, this.length);
      let val = this[offset];
      let mul = 1;
      let i = 0;
      while (++i < byteLength2 && (mul *= 256)) {
        val += this[offset + i] * mul;
      }
      mul *= 128;
      if (val >= mul) val -= Math.pow(2, 8 * byteLength2);
      return val;
    };
    Buffer35.prototype.readIntBE = function readIntBE(offset, byteLength2, noAssert) {
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) checkOffset(offset, byteLength2, this.length);
      let i = byteLength2;
      let mul = 1;
      let val = this[offset + --i];
      while (i > 0 && (mul *= 256)) {
        val += this[offset + --i] * mul;
      }
      mul *= 128;
      if (val >= mul) val -= Math.pow(2, 8 * byteLength2);
      return val;
    };
    Buffer35.prototype.readInt8 = function readInt8(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 1, this.length);
      if (!(this[offset] & 128)) return this[offset];
      return (255 - this[offset] + 1) * -1;
    };
    Buffer35.prototype.readInt16LE = function readInt16LE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 2, this.length);
      const val = this[offset] | this[offset + 1] << 8;
      return val & 32768 ? val | 4294901760 : val;
    };
    Buffer35.prototype.readInt16BE = function readInt16BE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 2, this.length);
      const val = this[offset + 1] | this[offset] << 8;
      return val & 32768 ? val | 4294901760 : val;
    };
    Buffer35.prototype.readInt32LE = function readInt32LE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return this[offset] | this[offset + 1] << 8 | this[offset + 2] << 16 | this[offset + 3] << 24;
    };
    Buffer35.prototype.readInt32BE = function readInt32BE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return this[offset] << 24 | this[offset + 1] << 16 | this[offset + 2] << 8 | this[offset + 3];
    };
    Buffer35.prototype.readBigInt64LE = defineBigIntMethod(function readBigInt64LE(offset) {
      offset = offset >>> 0;
      validateNumber(offset, "offset");
      const first = this[offset];
      const last = this[offset + 7];
      if (first === void 0 || last === void 0) {
        boundsError(offset, this.length - 8);
      }
      const val = this[offset + 4] + this[offset + 5] * 2 ** 8 + this[offset + 6] * 2 ** 16 + (last << 24);
      return (BigInt(val) << BigInt(32)) + BigInt(first + this[++offset] * 2 ** 8 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 24);
    });
    Buffer35.prototype.readBigInt64BE = defineBigIntMethod(function readBigInt64BE(offset) {
      offset = offset >>> 0;
      validateNumber(offset, "offset");
      const first = this[offset];
      const last = this[offset + 7];
      if (first === void 0 || last === void 0) {
        boundsError(offset, this.length - 8);
      }
      const val = (first << 24) + // Overflow
      this[++offset] * 2 ** 16 + this[++offset] * 2 ** 8 + this[++offset];
      return (BigInt(val) << BigInt(32)) + BigInt(this[++offset] * 2 ** 24 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 8 + last);
    });
    Buffer35.prototype.readFloatLE = function readFloatLE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return ieee754.read(this, offset, true, 23, 4);
    };
    Buffer35.prototype.readFloatBE = function readFloatBE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return ieee754.read(this, offset, false, 23, 4);
    };
    Buffer35.prototype.readDoubleLE = function readDoubleLE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 8, this.length);
      return ieee754.read(this, offset, true, 52, 8);
    };
    Buffer35.prototype.readDoubleBE = function readDoubleBE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 8, this.length);
      return ieee754.read(this, offset, false, 52, 8);
    };
    function checkInt(buf, value, offset, ext, max, min) {
      if (!Buffer35.isBuffer(buf)) throw new TypeError('"buffer" argument must be a Buffer instance');
      if (value > max || value < min) throw new RangeError('"value" argument is out of bounds');
      if (offset + ext > buf.length) throw new RangeError("Index out of range");
    }
    Buffer35.prototype.writeUintLE = Buffer35.prototype.writeUIntLE = function writeUIntLE(value, offset, byteLength2, noAssert) {
      value = +value;
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) {
        const maxBytes = Math.pow(2, 8 * byteLength2) - 1;
        checkInt(this, value, offset, byteLength2, maxBytes, 0);
      }
      let mul = 1;
      let i = 0;
      this[offset] = value & 255;
      while (++i < byteLength2 && (mul *= 256)) {
        this[offset + i] = value / mul & 255;
      }
      return offset + byteLength2;
    };
    Buffer35.prototype.writeUintBE = Buffer35.prototype.writeUIntBE = function writeUIntBE(value, offset, byteLength2, noAssert) {
      value = +value;
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) {
        const maxBytes = Math.pow(2, 8 * byteLength2) - 1;
        checkInt(this, value, offset, byteLength2, maxBytes, 0);
      }
      let i = byteLength2 - 1;
      let mul = 1;
      this[offset + i] = value & 255;
      while (--i >= 0 && (mul *= 256)) {
        this[offset + i] = value / mul & 255;
      }
      return offset + byteLength2;
    };
    Buffer35.prototype.writeUint8 = Buffer35.prototype.writeUInt8 = function writeUInt8(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 1, 255, 0);
      this[offset] = value & 255;
      return offset + 1;
    };
    Buffer35.prototype.writeUint16LE = Buffer35.prototype.writeUInt16LE = function writeUInt16LE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 2, 65535, 0);
      this[offset] = value & 255;
      this[offset + 1] = value >>> 8;
      return offset + 2;
    };
    Buffer35.prototype.writeUint16BE = Buffer35.prototype.writeUInt16BE = function writeUInt16BE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 2, 65535, 0);
      this[offset] = value >>> 8;
      this[offset + 1] = value & 255;
      return offset + 2;
    };
    Buffer35.prototype.writeUint32LE = Buffer35.prototype.writeUInt32LE = function writeUInt32LE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 4, 4294967295, 0);
      this[offset + 3] = value >>> 24;
      this[offset + 2] = value >>> 16;
      this[offset + 1] = value >>> 8;
      this[offset] = value & 255;
      return offset + 4;
    };
    Buffer35.prototype.writeUint32BE = Buffer35.prototype.writeUInt32BE = function writeUInt32BE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 4, 4294967295, 0);
      this[offset] = value >>> 24;
      this[offset + 1] = value >>> 16;
      this[offset + 2] = value >>> 8;
      this[offset + 3] = value & 255;
      return offset + 4;
    };
    function wrtBigUInt64LE(buf, value, offset, min, max) {
      checkIntBI(value, min, max, buf, offset, 7);
      let lo = Number(value & BigInt(4294967295));
      buf[offset++] = lo;
      lo = lo >> 8;
      buf[offset++] = lo;
      lo = lo >> 8;
      buf[offset++] = lo;
      lo = lo >> 8;
      buf[offset++] = lo;
      let hi = Number(value >> BigInt(32) & BigInt(4294967295));
      buf[offset++] = hi;
      hi = hi >> 8;
      buf[offset++] = hi;
      hi = hi >> 8;
      buf[offset++] = hi;
      hi = hi >> 8;
      buf[offset++] = hi;
      return offset;
    }
    function wrtBigUInt64BE(buf, value, offset, min, max) {
      checkIntBI(value, min, max, buf, offset, 7);
      let lo = Number(value & BigInt(4294967295));
      buf[offset + 7] = lo;
      lo = lo >> 8;
      buf[offset + 6] = lo;
      lo = lo >> 8;
      buf[offset + 5] = lo;
      lo = lo >> 8;
      buf[offset + 4] = lo;
      let hi = Number(value >> BigInt(32) & BigInt(4294967295));
      buf[offset + 3] = hi;
      hi = hi >> 8;
      buf[offset + 2] = hi;
      hi = hi >> 8;
      buf[offset + 1] = hi;
      hi = hi >> 8;
      buf[offset] = hi;
      return offset + 8;
    }
    Buffer35.prototype.writeBigUInt64LE = defineBigIntMethod(function writeBigUInt64LE(value, offset = 0) {
      return wrtBigUInt64LE(this, value, offset, BigInt(0), BigInt("0xffffffffffffffff"));
    });
    Buffer35.prototype.writeBigUInt64BE = defineBigIntMethod(function writeBigUInt64BE(value, offset = 0) {
      return wrtBigUInt64BE(this, value, offset, BigInt(0), BigInt("0xffffffffffffffff"));
    });
    Buffer35.prototype.writeIntLE = function writeIntLE(value, offset, byteLength2, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) {
        const limit = Math.pow(2, 8 * byteLength2 - 1);
        checkInt(this, value, offset, byteLength2, limit - 1, -limit);
      }
      let i = 0;
      let mul = 1;
      let sub = 0;
      this[offset] = value & 255;
      while (++i < byteLength2 && (mul *= 256)) {
        if (value < 0 && sub === 0 && this[offset + i - 1] !== 0) {
          sub = 1;
        }
        this[offset + i] = (value / mul >> 0) - sub & 255;
      }
      return offset + byteLength2;
    };
    Buffer35.prototype.writeIntBE = function writeIntBE(value, offset, byteLength2, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) {
        const limit = Math.pow(2, 8 * byteLength2 - 1);
        checkInt(this, value, offset, byteLength2, limit - 1, -limit);
      }
      let i = byteLength2 - 1;
      let mul = 1;
      let sub = 0;
      this[offset + i] = value & 255;
      while (--i >= 0 && (mul *= 256)) {
        if (value < 0 && sub === 0 && this[offset + i + 1] !== 0) {
          sub = 1;
        }
        this[offset + i] = (value / mul >> 0) - sub & 255;
      }
      return offset + byteLength2;
    };
    Buffer35.prototype.writeInt8 = function writeInt8(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 1, 127, -128);
      if (value < 0) value = 255 + value + 1;
      this[offset] = value & 255;
      return offset + 1;
    };
    Buffer35.prototype.writeInt16LE = function writeInt16LE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 2, 32767, -32768);
      this[offset] = value & 255;
      this[offset + 1] = value >>> 8;
      return offset + 2;
    };
    Buffer35.prototype.writeInt16BE = function writeInt16BE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 2, 32767, -32768);
      this[offset] = value >>> 8;
      this[offset + 1] = value & 255;
      return offset + 2;
    };
    Buffer35.prototype.writeInt32LE = function writeInt32LE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 4, 2147483647, -2147483648);
      this[offset] = value & 255;
      this[offset + 1] = value >>> 8;
      this[offset + 2] = value >>> 16;
      this[offset + 3] = value >>> 24;
      return offset + 4;
    };
    Buffer35.prototype.writeInt32BE = function writeInt32BE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 4, 2147483647, -2147483648);
      if (value < 0) value = 4294967295 + value + 1;
      this[offset] = value >>> 24;
      this[offset + 1] = value >>> 16;
      this[offset + 2] = value >>> 8;
      this[offset + 3] = value & 255;
      return offset + 4;
    };
    Buffer35.prototype.writeBigInt64LE = defineBigIntMethod(function writeBigInt64LE(value, offset = 0) {
      return wrtBigUInt64LE(this, value, offset, -BigInt("0x8000000000000000"), BigInt("0x7fffffffffffffff"));
    });
    Buffer35.prototype.writeBigInt64BE = defineBigIntMethod(function writeBigInt64BE(value, offset = 0) {
      return wrtBigUInt64BE(this, value, offset, -BigInt("0x8000000000000000"), BigInt("0x7fffffffffffffff"));
    });
    function checkIEEE754(buf, value, offset, ext, max, min) {
      if (offset + ext > buf.length) throw new RangeError("Index out of range");
      if (offset < 0) throw new RangeError("Index out of range");
    }
    function writeFloat(buf, value, offset, littleEndian, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) {
        checkIEEE754(buf, value, offset, 4, 34028234663852886e22, -34028234663852886e22);
      }
      ieee754.write(buf, value, offset, littleEndian, 23, 4);
      return offset + 4;
    }
    Buffer35.prototype.writeFloatLE = function writeFloatLE(value, offset, noAssert) {
      return writeFloat(this, value, offset, true, noAssert);
    };
    Buffer35.prototype.writeFloatBE = function writeFloatBE(value, offset, noAssert) {
      return writeFloat(this, value, offset, false, noAssert);
    };
    function writeDouble(buf, value, offset, littleEndian, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) {
        checkIEEE754(buf, value, offset, 8, 17976931348623157e292, -17976931348623157e292);
      }
      ieee754.write(buf, value, offset, littleEndian, 52, 8);
      return offset + 8;
    }
    Buffer35.prototype.writeDoubleLE = function writeDoubleLE(value, offset, noAssert) {
      return writeDouble(this, value, offset, true, noAssert);
    };
    Buffer35.prototype.writeDoubleBE = function writeDoubleBE(value, offset, noAssert) {
      return writeDouble(this, value, offset, false, noAssert);
    };
    Buffer35.prototype.copy = function copy(target, targetStart, start, end) {
      if (!Buffer35.isBuffer(target)) throw new TypeError("argument should be a Buffer");
      if (!start) start = 0;
      if (!end && end !== 0) end = this.length;
      if (targetStart >= target.length) targetStart = target.length;
      if (!targetStart) targetStart = 0;
      if (end > 0 && end < start) end = start;
      if (end === start) return 0;
      if (target.length === 0 || this.length === 0) return 0;
      if (targetStart < 0) {
        throw new RangeError("targetStart out of bounds");
      }
      if (start < 0 || start >= this.length) throw new RangeError("Index out of range");
      if (end < 0) throw new RangeError("sourceEnd out of bounds");
      if (end > this.length) end = this.length;
      if (target.length - targetStart < end - start) {
        end = target.length - targetStart + start;
      }
      const len = end - start;
      if (this === target && typeof Uint8Array.prototype.copyWithin === "function") {
        this.copyWithin(targetStart, start, end);
      } else {
        Uint8Array.prototype.set.call(
          target,
          this.subarray(start, end),
          targetStart
        );
      }
      return len;
    };
    Buffer35.prototype.fill = function fill(val, start, end, encoding) {
      if (typeof val === "string") {
        if (typeof start === "string") {
          encoding = start;
          start = 0;
          end = this.length;
        } else if (typeof end === "string") {
          encoding = end;
          end = this.length;
        }
        if (encoding !== void 0 && typeof encoding !== "string") {
          throw new TypeError("encoding must be a string");
        }
        if (typeof encoding === "string" && !Buffer35.isEncoding(encoding)) {
          throw new TypeError("Unknown encoding: " + encoding);
        }
        if (val.length === 1) {
          const code = val.charCodeAt(0);
          if (encoding === "utf8" && code < 128 || encoding === "latin1") {
            val = code;
          }
        }
      } else if (typeof val === "number") {
        val = val & 255;
      } else if (typeof val === "boolean") {
        val = Number(val);
      }
      if (start < 0 || this.length < start || this.length < end) {
        throw new RangeError("Out of range index");
      }
      if (end <= start) {
        return this;
      }
      start = start >>> 0;
      end = end === void 0 ? this.length : end >>> 0;
      if (!val) val = 0;
      let i;
      if (typeof val === "number") {
        for (i = start; i < end; ++i) {
          this[i] = val;
        }
      } else {
        const bytes2 = Buffer35.isBuffer(val) ? val : Buffer35.from(val, encoding);
        const len = bytes2.length;
        if (len === 0) {
          throw new TypeError('The value "' + val + '" is invalid for argument "value"');
        }
        for (i = 0; i < end - start; ++i) {
          this[i + start] = bytes2[i % len];
        }
      }
      return this;
    };
    var errors = {};
    function E(sym, getMessage2, Base) {
      errors[sym] = class NodeError extends Base {
        constructor() {
          super();
          Object.defineProperty(this, "message", {
            value: getMessage2.apply(this, arguments),
            writable: true,
            configurable: true
          });
          this.name = `${this.name} [${sym}]`;
          this.stack;
          delete this.name;
        }
        get code() {
          return sym;
        }
        set code(value) {
          Object.defineProperty(this, "code", {
            configurable: true,
            enumerable: true,
            value,
            writable: true
          });
        }
        toString() {
          return `${this.name} [${sym}]: ${this.message}`;
        }
      };
    }
    E(
      "ERR_BUFFER_OUT_OF_BOUNDS",
      function(name) {
        if (name) {
          return `${name} is outside of buffer bounds`;
        }
        return "Attempt to access memory outside buffer bounds";
      },
      RangeError
    );
    E(
      "ERR_INVALID_ARG_TYPE",
      function(name, actual) {
        return `The "${name}" argument must be of type number. Received type ${typeof actual}`;
      },
      TypeError
    );
    E(
      "ERR_OUT_OF_RANGE",
      function(str, range, input) {
        let msg = `The value of "${str}" is out of range.`;
        let received = input;
        if (Number.isInteger(input) && Math.abs(input) > 2 ** 32) {
          received = addNumericalSeparator(String(input));
        } else if (typeof input === "bigint") {
          received = String(input);
          if (input > BigInt(2) ** BigInt(32) || input < -(BigInt(2) ** BigInt(32))) {
            received = addNumericalSeparator(received);
          }
          received += "n";
        }
        msg += ` It must be ${range}. Received ${received}`;
        return msg;
      },
      RangeError
    );
    function addNumericalSeparator(val) {
      let res = "";
      let i = val.length;
      const start = val[0] === "-" ? 1 : 0;
      for (; i >= start + 4; i -= 3) {
        res = `_${val.slice(i - 3, i)}${res}`;
      }
      return `${val.slice(0, i)}${res}`;
    }
    function checkBounds(buf, offset, byteLength2) {
      validateNumber(offset, "offset");
      if (buf[offset] === void 0 || buf[offset + byteLength2] === void 0) {
        boundsError(offset, buf.length - (byteLength2 + 1));
      }
    }
    function checkIntBI(value, min, max, buf, offset, byteLength2) {
      if (value > max || value < min) {
        const n = typeof min === "bigint" ? "n" : "";
        let range;
        if (byteLength2 > 3) {
          if (min === 0 || min === BigInt(0)) {
            range = `>= 0${n} and < 2${n} ** ${(byteLength2 + 1) * 8}${n}`;
          } else {
            range = `>= -(2${n} ** ${(byteLength2 + 1) * 8 - 1}${n}) and < 2 ** ${(byteLength2 + 1) * 8 - 1}${n}`;
          }
        } else {
          range = `>= ${min}${n} and <= ${max}${n}`;
        }
        throw new errors.ERR_OUT_OF_RANGE("value", range, value);
      }
      checkBounds(buf, offset, byteLength2);
    }
    function validateNumber(value, name) {
      if (typeof value !== "number") {
        throw new errors.ERR_INVALID_ARG_TYPE(name, "number", value);
      }
    }
    function boundsError(value, length, type) {
      if (Math.floor(value) !== value) {
        validateNumber(value, type);
        throw new errors.ERR_OUT_OF_RANGE(type || "offset", "an integer", value);
      }
      if (length < 0) {
        throw new errors.ERR_BUFFER_OUT_OF_BOUNDS();
      }
      throw new errors.ERR_OUT_OF_RANGE(
        type || "offset",
        `>= ${type ? 1 : 0} and <= ${length}`,
        value
      );
    }
    var INVALID_BASE64_RE = /[^+/0-9A-Za-z-_]/g;
    function base64clean(str) {
      str = str.split("=")[0];
      str = str.trim().replace(INVALID_BASE64_RE, "");
      if (str.length < 2) return "";
      while (str.length % 4 !== 0) {
        str = str + "=";
      }
      return str;
    }
    function utf8ToBytes(string, units) {
      units = units || Infinity;
      let codePoint;
      const length = string.length;
      let leadSurrogate = null;
      const bytes2 = [];
      for (let i = 0; i < length; ++i) {
        codePoint = string.charCodeAt(i);
        if (codePoint > 55295 && codePoint < 57344) {
          if (!leadSurrogate) {
            if (codePoint > 56319) {
              if ((units -= 3) > -1) bytes2.push(239, 191, 189);
              continue;
            } else if (i + 1 === length) {
              if ((units -= 3) > -1) bytes2.push(239, 191, 189);
              continue;
            }
            leadSurrogate = codePoint;
            continue;
          }
          if (codePoint < 56320) {
            if ((units -= 3) > -1) bytes2.push(239, 191, 189);
            leadSurrogate = codePoint;
            continue;
          }
          codePoint = (leadSurrogate - 55296 << 10 | codePoint - 56320) + 65536;
        } else if (leadSurrogate) {
          if ((units -= 3) > -1) bytes2.push(239, 191, 189);
        }
        leadSurrogate = null;
        if (codePoint < 128) {
          if ((units -= 1) < 0) break;
          bytes2.push(codePoint);
        } else if (codePoint < 2048) {
          if ((units -= 2) < 0) break;
          bytes2.push(
            codePoint >> 6 | 192,
            codePoint & 63 | 128
          );
        } else if (codePoint < 65536) {
          if ((units -= 3) < 0) break;
          bytes2.push(
            codePoint >> 12 | 224,
            codePoint >> 6 & 63 | 128,
            codePoint & 63 | 128
          );
        } else if (codePoint < 1114112) {
          if ((units -= 4) < 0) break;
          bytes2.push(
            codePoint >> 18 | 240,
            codePoint >> 12 & 63 | 128,
            codePoint >> 6 & 63 | 128,
            codePoint & 63 | 128
          );
        } else {
          throw new Error("Invalid code point");
        }
      }
      return bytes2;
    }
    function asciiToBytes(str) {
      const byteArray = [];
      for (let i = 0; i < str.length; ++i) {
        byteArray.push(str.charCodeAt(i) & 255);
      }
      return byteArray;
    }
    function utf16leToBytes(str, units) {
      let c, hi, lo;
      const byteArray = [];
      for (let i = 0; i < str.length; ++i) {
        if ((units -= 2) < 0) break;
        c = str.charCodeAt(i);
        hi = c >> 8;
        lo = c % 256;
        byteArray.push(lo);
        byteArray.push(hi);
      }
      return byteArray;
    }
    function base64ToBytes(str) {
      return base64.toByteArray(base64clean(str));
    }
    function blitBuffer(src, dst, offset, length) {
      let i;
      for (i = 0; i < length; ++i) {
        if (i + offset >= dst.length || i >= src.length) break;
        dst[i + offset] = src[i];
      }
      return i;
    }
    function isInstance(obj, type) {
      return obj instanceof type || obj != null && obj.constructor != null && obj.constructor.name != null && obj.constructor.name === type.name;
    }
    function numberIsNaN(obj) {
      return obj !== obj;
    }
    var hexSliceLookupTable = (function() {
      const alphabet = "0123456789abcdef";
      const table = new Array(256);
      for (let i = 0; i < 16; ++i) {
        const i16 = i * 16;
        for (let j = 0; j < 16; ++j) {
          table[i16 + j] = alphabet[i] + alphabet[j];
        }
      }
      return table;
    })();
    function defineBigIntMethod(fn) {
      return typeof BigInt === "undefined" ? BufferBigIntNotDefined : fn;
    }
    function BufferBigIntNotDefined() {
      throw new Error("BigInt not supported");
    }
  }
});

// src/address.ts
var import_buffer = __toESM(require_buffer(), 1);

// node_modules/@noble/hashes/_u64.js
var U32_MASK64 = /* @__PURE__ */ (() => BigInt(2 ** 32 - 1))();
var _32n = /* @__PURE__ */ BigInt(32);
function fromBig(n, le = false) {
  if (le)
    return { h: Number(n & U32_MASK64), l: Number(n >> _32n & U32_MASK64) };
  return { h: Number(n >> _32n & U32_MASK64) | 0, l: Number(n & U32_MASK64) | 0 };
}
function split(lst, le = false) {
  const len = lst.length;
  let Ah = new Uint32Array(len);
  let Al = new Uint32Array(len);
  for (let i = 0; i < len; i++) {
    const { h, l } = fromBig(lst[i], le);
    [Ah[i], Al[i]] = [h, l];
  }
  return [Ah, Al];
}
var fromNumH = (n) => n / 2 ** 32 | 0;
var fromNumL = (n) => n >>> 0;
function setU64FromNum(view, byteOffset, n, isLE2) {
  const h = fromNumH(n);
  const l = fromNumL(n);
  view.setUint32(byteOffset, isLE2 ? l : h, isLE2);
  view.setUint32(byteOffset + 4, isLE2 ? h : l, isLE2);
}
var shrSH = (h, _l, s) => h >>> s;
var shrSL = (h, l, s) => h << 32 - s | l >>> s;
var rotrSH = (h, l, s) => h >>> s | l << 32 - s;
var rotrSL = (h, l, s) => h << 32 - s | l >>> s;
var rotrBH = (h, l, s) => h << 64 - s | l >>> s - 32;
var rotrBL = (h, l, s) => h >>> s - 32 | l << 64 - s;
function add(Ah, Al, Bh, Bl) {
  const l = (Al >>> 0) + (Bl >>> 0);
  return { h: Ah + Bh + (l / 2 ** 32 | 0) | 0, l: l | 0 };
}
var add3L = (Al, Bl, Cl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0);
var add3H = (low, Ah, Bh, Ch) => Ah + Bh + Ch + (low / 2 ** 32 | 0) | 0;
var add4L = (Al, Bl, Cl, Dl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0);
var add4H = (low, Ah, Bh, Ch, Dh) => Ah + Bh + Ch + Dh + (low / 2 ** 32 | 0) | 0;
var add5L = (Al, Bl, Cl, Dl, El) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0) + (El >>> 0);
var add5H = (low, Ah, Bh, Ch, Dh, Eh) => Ah + Bh + Ch + Dh + Eh + (low / 2 ** 32 | 0) | 0;

// node_modules/@noble/hashes/utils.js
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
var atitle = (title) => title ? `"${title}" ` : "";
function anumber(n, title = "") {
  if (typeof n !== "number")
    throw new TypeError(atitle(title) + "expected number, got " + typeof n);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
  return n;
}
function abool(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function abytes(value, length, title = "") {
  if (isBytes(value) && (length === void 0 || value.length === length))
    return value;
  if (length !== void 0)
    anumber(length, "length");
  const bytes2 = isBytes(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes2 ? `length=${value.length}` : `type=${typeof value}`;
  const message = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes2)
    throw new TypeError(message);
  throw new RangeError(message);
}
function ahash(h) {
  if (typeof h !== "function" || typeof h.create !== "function")
    throw new TypeError("expected hash wrapped by utils.createHasher");
  anumber(h.outputLen);
  anumber(h.blockLen);
  if (h.outputLen < 1 || h.blockLen < 1)
    throw new Error("hash blockLen / outputLen must be >= 1");
}
var aobject = (value, label) => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError((label === "object" ? "" : `"${label}" `) + "expected object, got type=" + typeof value);
};
var aopts = (value, label) => {
  aobject(value, label);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null)
    throw new TypeError(`"${label}" expected plain object`);
  if (Object.hasOwn(value, "__proto__"))
    throw new TypeError(`"${label}.__proto__" is not allowed`);
};
function aexists(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("hash was destroyed");
  if (checkFinished && instance.finished)
    throw new Error("digest() was already called");
}
function aoutput(out, instance) {
  abytes(out, void 0, "output");
  const min = instance.outputLen;
  if (!(out.length >= min)) {
    throw new RangeError('"output" expected length >= ' + min);
  }
}
function u32(arr) {
  return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function rotr(word3, shift) {
  return word3 << 32 - shift | word3 >>> shift;
}
var isLE = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
function byteSwap(word3) {
  return word3 << 24 & 4278190080 | word3 << 8 & 16711680 | word3 >>> 8 & 65280 | word3 >>> 24 & 255;
}
function byteSwap32(arr) {
  for (let i = 0; i < arr.length; i++) {
    arr[i] = byteSwap(arr[i]);
  }
  return arr;
}
var swap32IfBE = isLE ? (u3) => u3 : byteSwap32;
var hasHexBuiltin = /* @__PURE__ */ (() => (
  // @ts-ignore
  typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
))();
var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
function bytesToHex(bytes2) {
  abytes(bytes2);
  if (hasHexBuiltin)
    return bytes2.toHex();
  let hex = "";
  for (let i = 0; i < bytes2.length; i++) {
    hex += hexes[bytes2[i]];
  }
  return hex;
}
function asciiToBase16(ch) {
  return ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - (65 - 10) : ch >= 97 && ch <= 102 ? ch - (97 - 10) : void 0;
}
function hexToBytes(hex) {
  if (typeof hex !== "string")
    throw new TypeError("hex string expected, got " + typeof hex);
  if (hasHexBuiltin) {
    try {
      return Uint8Array.fromHex(hex);
    } catch (error) {
      if (error instanceof SyntaxError)
        throw new RangeError(error.message);
      throw error;
    }
  }
  const hl = hex.length;
  const al = hl / 2;
  if (hl % 2)
    throw new RangeError("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
    const n1 = asciiToBase16(hex.charCodeAt(hi));
    const n2 = asciiToBase16(hex.charCodeAt(hi + 1));
    if (n1 === void 0 || n2 === void 0) {
      const char = hex[hi] + hex[hi + 1];
      throw new RangeError('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
function concatBytes(...arrays) {
  let sum = 0;
  for (let i = 0; i < arrays.length; i++) {
    const a = arrays[i];
    abytes(a);
    sum += a.length;
  }
  const res = new Uint8Array(sum);
  for (let i = 0, pad = 0; i < arrays.length; i++) {
    const a = arrays[i];
    res.set(a, pad);
    pad += a.length;
  }
  return res;
}
function checkOpts(defaults, opts, title = "opts") {
  aopts(defaults, "defaults");
  if (opts !== void 0)
    aopts(opts, title);
  const merged = Object.assign(/* @__PURE__ */ Object.create(null), defaults, opts);
  return merged;
}
function createHasher(hashCons, info = {}) {
  if (typeof hashCons !== "function")
    throw new TypeError('"hashCons" expected function, got type=' + typeof hashCons);
  info = checkOpts({}, info, "info");
  const hashC = (msg, opts) => hashCons(opts).update(msg).digest();
  const tmp = hashCons(void 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.canXOF = tmp.canXOF;
  hashC.create = (opts) => hashCons(opts);
  Object.assign(hashC, info);
  return Object.freeze(hashC);
}
function randomBytes(bytesLength = 32) {
  anumber(bytesLength, "bytesLength");
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  if (bytesLength > 65536)
    throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
var oidNist = (suffix) => ({
  // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
  // Larger suffix values would need base-128 OID encoding and a different length byte.
  oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
});

// node_modules/@noble/hashes/_md.js
function Chi(a, b, c) {
  return a & b ^ ~a & c;
}
function Maj(a, b, c) {
  return a & b ^ a & c ^ b & c;
}
var HashMD = class {
  blockLen;
  outputLen;
  canXOF = false;
  padOffset;
  isLE;
  // For partial updates less than block size
  buffer;
  view;
  finished = false;
  length = 0;
  pos = 0;
  destroyed = false;
  constructor(blockLen, outputLen, padOffset, isLE2) {
    this.blockLen = blockLen;
    this.outputLen = outputLen;
    this.padOffset = padOffset;
    this.isLE = isLE2;
    this.buffer = new Uint8Array(blockLen);
    this.view = createView(this.buffer);
  }
  update(data) {
    aexists(this);
    abytes(data);
    const { view, buffer, blockLen } = this;
    const len = data.length;
    let processed = false;
    for (let pos = 0; pos < len; ) {
      const take = Math.min(blockLen - this.pos, len - pos);
      if (take === blockLen) {
        const dataView = createView(data);
        for (; blockLen <= len - pos; pos += blockLen)
          this.process(dataView, pos);
        processed = true;
        continue;
      }
      buffer.set(pos === 0 && take === len ? data : data.subarray(pos, pos + take), this.pos);
      this.pos += take;
      pos += take;
      if (this.pos === blockLen) {
        this.process(view, 0);
        this.pos = 0;
        processed = true;
      }
    }
    this.length += data.length;
    if (processed)
      this.roundClean();
    return this;
  }
  digestInto(out) {
    aexists(this);
    aoutput(out, this);
    this.finished = true;
    const { buffer, view, blockLen, isLE: isLE2 } = this;
    let { pos } = this;
    buffer[pos++] = 128;
    buffer.fill(0, pos);
    if (this.padOffset > blockLen - pos) {
      this.process(view, 0);
      buffer.fill(0);
    }
    setU64FromNum(view, blockLen - 8, this.length * 8, isLE2);
    this.process(view, 0);
    this.roundClean();
    const oview = out === buffer ? view : createView(out);
    const len = this.outputLen;
    const outLen = len / 4;
    const state = this.get();
    if (len % 4 || outLen > state.length)
      throw new Error("invalid outputLen");
    for (let i = 0; i < outLen; i++)
      oview.setUint32(4 * i, state[i], isLE2);
  }
  digest() {
    const { buffer, outputLen } = this;
    this.digestInto(buffer);
    const res = buffer.slice(0, outputLen);
    this.destroy();
    return res;
  }
  _cloneIntoMeta(to) {
    const { buffer, length, finished, destroyed, pos } = this;
    to.destroyed = destroyed;
    to.finished = finished;
    to.length = length;
    to.pos = pos;
    if (pos)
      to.buffer.set(buffer);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
};
var SHA256_IV = /* @__PURE__ */ Uint32Array.from([
  1779033703,
  3144134277,
  1013904242,
  2773480762,
  1359893119,
  2600822924,
  528734635,
  1541459225
]);
var SHA512_IV = /* @__PURE__ */ Uint32Array.from([
  1779033703,
  4089235720,
  3144134277,
  2227873595,
  1013904242,
  4271175723,
  2773480762,
  1595750129,
  1359893119,
  2917565137,
  2600822924,
  725511199,
  528734635,
  4215389547,
  1541459225,
  327033209
]);

// node_modules/@noble/hashes/sha2.js
var SHA256_K = /* @__PURE__ */ Uint32Array.from([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var SHA256_W = /* @__PURE__ */ new Uint32Array(64);
var SHA2_32B = class extends HashMD {
  // We cannot use array here since array allows indexing by variable
  // which means optimizer/compiler cannot use registers.
  // Numeric initializers matter: starting the fields as `undefined` changes
  // V8's field representation and makes sha256 3x slower (measured).
  A = 0;
  B = 0;
  C = 0;
  D = 0;
  E = 0;
  F = 0;
  G = 0;
  H = 0;
  constructor(outputLen, IV) {
    super(64, outputLen, 8, false);
    this.A = IV[0] | 0;
    this.B = IV[1] | 0;
    this.C = IV[2] | 0;
    this.D = IV[3] | 0;
    this.E = IV[4] | 0;
    this.F = IV[5] | 0;
    this.G = IV[6] | 0;
    this.H = IV[7] | 0;
  }
  get() {
    const { A, B: B2, C, D: D2, E, F: F2, G, H } = this;
    return [A, B2, C, D2, E, F2, G, H];
  }
  // prettier-ignore
  set(A, B2, C, D2, E, F2, G, H) {
    this.A = A | 0;
    this.B = B2 | 0;
    this.C = C | 0;
    this.D = D2 | 0;
    this.E = E | 0;
    this.F = F2 | 0;
    this.G = G | 0;
    this.H = H | 0;
  }
  _cloneInto(to) {
    (to ||= new this.constructor()).set(...this.get());
    return this._cloneIntoMeta(to);
  }
  process(view, offset) {
    for (let i = 0; i < 16; i++, offset += 4)
      SHA256_W[i] = view.getUint32(offset, false);
    for (let i = 16; i < 64; i++) {
      const W15 = SHA256_W[i - 15];
      const W2 = SHA256_W[i - 2];
      const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
      const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
      SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
    }
    let { A, B: B2, C, D: D2, E, F: F2, G, H } = this;
    for (let i = 0; i < 64; i++) {
      const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
      const T1 = H + sigma1 + Chi(E, F2, G) + SHA256_K[i] + SHA256_W[i] | 0;
      const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
      const T2 = sigma0 + Maj(A, B2, C) | 0;
      H = G;
      G = F2;
      F2 = E;
      E = D2 + T1 | 0;
      D2 = C;
      C = B2;
      B2 = A;
      A = T1 + T2 | 0;
    }
    A = A + this.A | 0;
    B2 = B2 + this.B | 0;
    C = C + this.C | 0;
    D2 = D2 + this.D | 0;
    E = E + this.E | 0;
    F2 = F2 + this.F | 0;
    G = G + this.G | 0;
    H = H + this.H | 0;
    this.set(A, B2, C, D2, E, F2, G, H);
  }
  roundClean() {
    clean(SHA256_W);
  }
  destroy() {
    this.destroyed = true;
    this.set(0, 0, 0, 0, 0, 0, 0, 0);
    clean(this.buffer);
  }
};
var _SHA256 = class extends SHA2_32B {
  constructor() {
    super(32, SHA256_IV);
  }
};
var K512 = /* @__PURE__ */ (() => split([
  "0x428a2f98d728ae22",
  "0x7137449123ef65cd",
  "0xb5c0fbcfec4d3b2f",
  "0xe9b5dba58189dbbc",
  "0x3956c25bf348b538",
  "0x59f111f1b605d019",
  "0x923f82a4af194f9b",
  "0xab1c5ed5da6d8118",
  "0xd807aa98a3030242",
  "0x12835b0145706fbe",
  "0x243185be4ee4b28c",
  "0x550c7dc3d5ffb4e2",
  "0x72be5d74f27b896f",
  "0x80deb1fe3b1696b1",
  "0x9bdc06a725c71235",
  "0xc19bf174cf692694",
  "0xe49b69c19ef14ad2",
  "0xefbe4786384f25e3",
  "0x0fc19dc68b8cd5b5",
  "0x240ca1cc77ac9c65",
  "0x2de92c6f592b0275",
  "0x4a7484aa6ea6e483",
  "0x5cb0a9dcbd41fbd4",
  "0x76f988da831153b5",
  "0x983e5152ee66dfab",
  "0xa831c66d2db43210",
  "0xb00327c898fb213f",
  "0xbf597fc7beef0ee4",
  "0xc6e00bf33da88fc2",
  "0xd5a79147930aa725",
  "0x06ca6351e003826f",
  "0x142929670a0e6e70",
  "0x27b70a8546d22ffc",
  "0x2e1b21385c26c926",
  "0x4d2c6dfc5ac42aed",
  "0x53380d139d95b3df",
  "0x650a73548baf63de",
  "0x766a0abb3c77b2a8",
  "0x81c2c92e47edaee6",
  "0x92722c851482353b",
  "0xa2bfe8a14cf10364",
  "0xa81a664bbc423001",
  "0xc24b8b70d0f89791",
  "0xc76c51a30654be30",
  "0xd192e819d6ef5218",
  "0xd69906245565a910",
  "0xf40e35855771202a",
  "0x106aa07032bbd1b8",
  "0x19a4c116b8d2d0c8",
  "0x1e376c085141ab53",
  "0x2748774cdf8eeb99",
  "0x34b0bcb5e19b48a8",
  "0x391c0cb3c5c95a63",
  "0x4ed8aa4ae3418acb",
  "0x5b9cca4f7763e373",
  "0x682e6ff3d6b2b8a3",
  "0x748f82ee5defb2fc",
  "0x78a5636f43172f60",
  "0x84c87814a1f0ab72",
  "0x8cc702081a6439ec",
  "0x90befffa23631e28",
  "0xa4506cebde82bde9",
  "0xbef9a3f7b2c67915",
  "0xc67178f2e372532b",
  "0xca273eceea26619c",
  "0xd186b8c721c0c207",
  "0xeada7dd6cde0eb1e",
  "0xf57d4f7fee6ed178",
  "0x06f067aa72176fba",
  "0x0a637dc5a2c898a6",
  "0x113f9804bef90dae",
  "0x1b710b35131c471b",
  "0x28db77f523047d84",
  "0x32caab7b40c72493",
  "0x3c9ebe0a15c9bebc",
  "0x431d67c49c100d4c",
  "0x4cc5d4becb3e42b6",
  "0x597f299cfc657e2a",
  "0x5fcb6fab3ad6faec",
  "0x6c44198c4a475817"
].map((n) => BigInt(n))))();
var SHA512_Kh = /* @__PURE__ */ (() => K512[0])();
var SHA512_Kl = /* @__PURE__ */ (() => K512[1])();
var SHA512_W_H = /* @__PURE__ */ new Uint32Array(80);
var SHA512_W_L = /* @__PURE__ */ new Uint32Array(80);
var SHA2_64B = class extends HashMD {
  // We cannot use array here since array allows indexing by variable
  // which means optimizer/compiler cannot use registers.
  // h -- high 32 bits, l -- low 32 bits
  // Numeric initializers matter: starting the fields as `undefined` changes
  // V8's field representation and slows hashing down (measured on sha256).
  Ah = 0;
  Al = 0;
  Bh = 0;
  Bl = 0;
  Ch = 0;
  Cl = 0;
  Dh = 0;
  Dl = 0;
  Eh = 0;
  El = 0;
  Fh = 0;
  Fl = 0;
  Gh = 0;
  Gl = 0;
  Hh = 0;
  Hl = 0;
  constructor(outputLen, IV) {
    super(128, outputLen, 16, false);
    this.Ah = IV[0] | 0;
    this.Al = IV[1] | 0;
    this.Bh = IV[2] | 0;
    this.Bl = IV[3] | 0;
    this.Ch = IV[4] | 0;
    this.Cl = IV[5] | 0;
    this.Dh = IV[6] | 0;
    this.Dl = IV[7] | 0;
    this.Eh = IV[8] | 0;
    this.El = IV[9] | 0;
    this.Fh = IV[10] | 0;
    this.Fl = IV[11] | 0;
    this.Gh = IV[12] | 0;
    this.Gl = IV[13] | 0;
    this.Hh = IV[14] | 0;
    this.Hl = IV[15] | 0;
  }
  // prettier-ignore
  get() {
    const { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
    return [Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl];
  }
  // prettier-ignore
  set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl) {
    this.Ah = Ah | 0;
    this.Al = Al | 0;
    this.Bh = Bh | 0;
    this.Bl = Bl | 0;
    this.Ch = Ch | 0;
    this.Cl = Cl | 0;
    this.Dh = Dh | 0;
    this.Dl = Dl | 0;
    this.Eh = Eh | 0;
    this.El = El | 0;
    this.Fh = Fh | 0;
    this.Fl = Fl | 0;
    this.Gh = Gh | 0;
    this.Gl = Gl | 0;
    this.Hh = Hh | 0;
    this.Hl = Hl | 0;
  }
  _cloneInto(to) {
    (to ||= new this.constructor()).set(...this.get());
    return this._cloneIntoMeta(to);
  }
  process(view, offset) {
    for (let i = 0; i < 16; i++, offset += 4) {
      SHA512_W_H[i] = view.getUint32(offset);
      SHA512_W_L[i] = view.getUint32(offset += 4);
    }
    for (let i = 16; i < 80; i++) {
      const W15h = SHA512_W_H[i - 15] | 0;
      const W15l = SHA512_W_L[i - 15] | 0;
      const s0h = rotrSH(W15h, W15l, 1) ^ rotrSH(W15h, W15l, 8) ^ shrSH(W15h, W15l, 7);
      const s0l = rotrSL(W15h, W15l, 1) ^ rotrSL(W15h, W15l, 8) ^ shrSL(W15h, W15l, 7);
      const W2h = SHA512_W_H[i - 2] | 0;
      const W2l = SHA512_W_L[i - 2] | 0;
      const s1h = rotrSH(W2h, W2l, 19) ^ rotrBH(W2h, W2l, 61) ^ shrSH(W2h, W2l, 6);
      const s1l = rotrSL(W2h, W2l, 19) ^ rotrBL(W2h, W2l, 61) ^ shrSL(W2h, W2l, 6);
      const SUMl = add4L(s0l, s1l, SHA512_W_L[i - 7], SHA512_W_L[i - 16]);
      const SUMh = add4H(SUMl, s0h, s1h, SHA512_W_H[i - 7], SHA512_W_H[i - 16]);
      SHA512_W_H[i] = SUMh | 0;
      SHA512_W_L[i] = SUMl | 0;
    }
    let { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
    for (let i = 0; i < 80; i++) {
      const sigma1h = rotrSH(Eh, El, 14) ^ rotrSH(Eh, El, 18) ^ rotrBH(Eh, El, 41);
      const sigma1l = rotrSL(Eh, El, 14) ^ rotrSL(Eh, El, 18) ^ rotrBL(Eh, El, 41);
      const CHIh = Eh & Fh ^ ~Eh & Gh;
      const CHIl = El & Fl ^ ~El & Gl;
      const T1ll = add5L(Hl, sigma1l, CHIl, SHA512_Kl[i], SHA512_W_L[i]);
      const T1h = add5H(T1ll, Hh, sigma1h, CHIh, SHA512_Kh[i], SHA512_W_H[i]);
      const T1l = T1ll | 0;
      const sigma0h = rotrSH(Ah, Al, 28) ^ rotrBH(Ah, Al, 34) ^ rotrBH(Ah, Al, 39);
      const sigma0l = rotrSL(Ah, Al, 28) ^ rotrBL(Ah, Al, 34) ^ rotrBL(Ah, Al, 39);
      const MAJh = Ah & Bh ^ Ah & Ch ^ Bh & Ch;
      const MAJl = Al & Bl ^ Al & Cl ^ Bl & Cl;
      Hh = Gh | 0;
      Hl = Gl | 0;
      Gh = Fh | 0;
      Gl = Fl | 0;
      Fh = Eh | 0;
      Fl = El | 0;
      ({ h: Eh, l: El } = add(Dh | 0, Dl | 0, T1h | 0, T1l | 0));
      Dh = Ch | 0;
      Dl = Cl | 0;
      Ch = Bh | 0;
      Cl = Bl | 0;
      Bh = Ah | 0;
      Bl = Al | 0;
      const All = add3L(T1l, sigma0l, MAJl);
      Ah = add3H(All, T1h, sigma0h, MAJh);
      Al = All | 0;
    }
    ({ h: Ah, l: Al } = add(this.Ah | 0, this.Al | 0, Ah | 0, Al | 0));
    ({ h: Bh, l: Bl } = add(this.Bh | 0, this.Bl | 0, Bh | 0, Bl | 0));
    ({ h: Ch, l: Cl } = add(this.Ch | 0, this.Cl | 0, Ch | 0, Cl | 0));
    ({ h: Dh, l: Dl } = add(this.Dh | 0, this.Dl | 0, Dh | 0, Dl | 0));
    ({ h: Eh, l: El } = add(this.Eh | 0, this.El | 0, Eh | 0, El | 0));
    ({ h: Fh, l: Fl } = add(this.Fh | 0, this.Fl | 0, Fh | 0, Fl | 0));
    ({ h: Gh, l: Gl } = add(this.Gh | 0, this.Gl | 0, Gh | 0, Gl | 0));
    ({ h: Hh, l: Hl } = add(this.Hh | 0, this.Hl | 0, Hh | 0, Hl | 0));
    this.set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl);
  }
  roundClean() {
    clean(SHA512_W_H, SHA512_W_L);
  }
  destroy() {
    this.destroyed = true;
    clean(this.buffer);
    this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  }
};
var _SHA512 = class extends SHA2_64B {
  constructor() {
    super(64, SHA512_IV);
  }
};
var sha256 = /* @__PURE__ */ createHasher(
  () => new _SHA256(),
  /* @__PURE__ */ oidNist(1)
);
var sha512 = /* @__PURE__ */ createHasher(
  () => new _SHA512(),
  /* @__PURE__ */ oidNist(3)
);

// node_modules/@noble/curves/utils.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
function aarray(item, title, inner = () => {
}) {
  if (!Array.isArray(item))
    throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
  for (let i = 0; i < item.length; i++)
    inner(item[i], `${title}[${i}]`);
  return item;
}
var abytes2 = (value, length, title) => abytes(value, length, title);
var anumber2 = anumber;
function astring(value, title = "") {
  if (typeof value !== "string") {
    const prefix = title && `"${title}" `;
    throw new TypeError(prefix + "expected string, got type=" + typeof value);
  }
  return value;
}
function aobject2(value, title = "object") {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
  return value;
}
function afunction(value, title) {
  if (typeof value !== "function")
    throw new TypeError(`"${title}" is invalid: expected function, got ${typeof value}`);
  return value;
}
var bytesToHex2 = bytesToHex;
var concatBytes2 = (...arrays) => concatBytes(...arrays);
var hexToBytes2 = (hex) => hexToBytes(hex);
var isBytes2 = isBytes;
var randomBytes2 = (bytesLength) => randomBytes(bytesLength);
var _0n = /* @__PURE__ */ BigInt(0);
var _1n = /* @__PURE__ */ BigInt(1);
var atitle2 = (title) => title ? `"${title}" ` : "";
function abool2(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle2(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function abignumber(n) {
  if (typeof n === "bigint") {
    if (!isPosBig(n))
      throw new RangeError("positive bigint expected, got " + n);
  } else
    anumber2(n);
  return n;
}
function asafenumber(value, title = "") {
  if (typeof value !== "number") {
    const prefix = title && `"${title}" `;
    throw new TypeError(prefix + "expected number, got type=" + typeof value);
  }
  if (!Number.isSafeInteger(value)) {
    const prefix = title && `"${title}" `;
    throw new RangeError(prefix + "expected safe integer, got " + value);
  }
}
function numberToHexUnpadded(num) {
  const hex = abignumber(num).toString(16);
  return hex.length & 1 ? "0" + hex : hex;
}
function hexToNumber(hex) {
  if (typeof hex !== "string")
    throw new TypeError("hex string expected, got " + typeof hex);
  return hex === "" ? _0n : BigInt("0x" + hex);
}
function bytesToNumberBE(bytes2) {
  return hexToNumber(bytesToHex(bytes2));
}
function bytesToNumberLE(bytes2) {
  return hexToNumber(bytesToHex(copyBytes(abytes(bytes2)).reverse()));
}
function numberToBytesBE(n, len) {
  anumber(len);
  if (len === 0)
    throw new Error("zero output length is invalid");
  n = abignumber(n);
  const expectedLen = len * 2;
  const hex = n.toString(16);
  if (hex.length > expectedLen)
    throw new RangeError("number is too large");
  return hexToBytes(hex.padStart(expectedLen, "0"));
}
function numberToBytesLE(n, len) {
  return numberToBytesBE(n, len).reverse();
}
function copyBytes(bytes2) {
  return Uint8Array.from(abytes2(bytes2));
}
function isPosBig(n) {
  return typeof n === "bigint" && _0n <= n;
}
function inRange(n, min, max) {
  return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
}
function aInRange(title, n, min, max) {
  if (!inRange(n, min, max))
    throw new RangeError("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
}
function bitLen(n) {
  if (n < _0n)
    throw new Error("expected non-negative bigint, got " + n);
  return n === _0n ? 0 : n.toString(2).length;
}
var bitMask = (n) => {
  asafenumber(n, "n");
  return (_1n << BigInt(n)) - _1n;
};
function createHmacDrbg(hashLen, qByteLen, hmacFn) {
  anumber(hashLen, "hashLen");
  anumber(qByteLen, "qByteLen");
  if (typeof hmacFn !== "function")
    throw new TypeError("hmacFn must be a function");
  const u8n = (len) => new Uint8Array(len);
  const NULL = Uint8Array.of();
  const byte0 = Uint8Array.of(0);
  const byte1 = Uint8Array.of(1);
  const _maxDrbgIters = 1e3;
  let v = u8n(hashLen);
  let k = u8n(hashLen);
  let i = 0;
  const reset = () => {
    v.fill(1);
    k.fill(0);
    i = 0;
  };
  const h = (...msgs) => hmacFn(k, concatBytes2(v, ...msgs));
  const reseed = (seed = NULL) => {
    k = h(byte0, seed);
    v = h();
    if (seed.length === 0)
      return;
    k = h(byte1, seed);
    v = h();
  };
  const gen = () => {
    if (i++ >= _maxDrbgIters)
      throw new Error("drbg: tried max amount of iterations");
    let len = 0;
    const out = [];
    while (len < qByteLen) {
      v = h();
      const sl = v.slice();
      out.push(sl);
      len += v.length;
    }
    return concatBytes2(...out);
  };
  const genUntil = (seed, pred) => {
    reset();
    reseed(seed);
    let res = void 0;
    while ((res = pred(gen())) === void 0)
      reseed();
    reset();
    return res;
  };
  return genUntil;
}
function validateObject(object, fields2 = {}, optFields = {}, title = "object") {
  aobject2(object, title);
  aobject2(fields2, "fields");
  aobject2(optFields, "optFields");
  function checkField(fieldName, expectedType, isOpt) {
    const label = title === "object" ? `param "${String(fieldName)}"` : `"${title}.${String(fieldName)}"`;
    const val = object[fieldName];
    if (!Object.hasOwn(object, fieldName) && (isOpt ? val !== void 0 : expectedType !== "function")) {
      throw new TypeError(`${label} is invalid: expected own property`);
    }
    if (isOpt && val === void 0)
      return;
    const current = typeof val;
    if (current !== expectedType || val === null)
      throw new TypeError(`${label} is invalid: expected ${expectedType}, got ${current}`);
  }
  const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
  iter(fields2, false);
  iter(optFields, true);
}

// node_modules/@noble/curves/abstract/modular.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var _0n2 = /* @__PURE__ */ BigInt(0);
var _1n2 = /* @__PURE__ */ BigInt(1);
var _2n = /* @__PURE__ */ BigInt(2);
var _3n = /* @__PURE__ */ BigInt(3);
var _4n = /* @__PURE__ */ BigInt(4);
var _5n = /* @__PURE__ */ BigInt(5);
var _7n = /* @__PURE__ */ BigInt(7);
var _8n = /* @__PURE__ */ BigInt(8);
var _9n = /* @__PURE__ */ BigInt(9);
var _15n = /* @__PURE__ */ BigInt(15);
var _16n = /* @__PURE__ */ BigInt(16);
var POW_WINDOWED_MIN = /* @__PURE__ */ BigInt("0x10000000000000000");
function mod(a, b) {
  if (b <= _0n2)
    throw new Error("mod: expected positive modulus, got " + b);
  const result = a % b;
  return result >= _0n2 ? result : b + result;
}
function pow(num, power, modulo) {
  if (modulo <= _1n2)
    throw new Error("pow: expected modulus > 1, got " + modulo);
  if (typeof power !== "bigint")
    throw new TypeError("invalid exponent: expected bigint, got " + typeof power);
  if (power < _0n2)
    throw new Error("invalid exponent, negatives unsupported");
  if (power === _0n2)
    return _1n2;
  if (power === _1n2)
    return num;
  let d = num % modulo;
  if (d < _0n2)
    d += modulo;
  if (power < POW_WINDOWED_MIN) {
    let p2 = _1n2;
    while (power > _0n2) {
      if (power & _1n2)
        p2 = p2 * d % modulo;
      d = d * d % modulo;
      power >>= _1n2;
    }
    return p2;
  }
  const digits = [];
  while (power > _0n2) {
    digits.push(Number(power & _15n));
    power >>= _4n;
  }
  const table = new Array(16);
  table[0] = _1n2;
  table[1] = d;
  for (let i = 2; i < 16; i++)
    table[i] = table[i - 1] * d % modulo;
  let p = table[digits[digits.length - 1]];
  for (let w = digits.length - 2; w >= 0; w--) {
    p = p * p % modulo;
    p = p * p % modulo;
    p = p * p % modulo;
    p = p * p % modulo;
    const digit = digits[w];
    if (digit !== 0)
      p = p * table[digit] % modulo;
  }
  return p;
}
function pow2(x, power, modulo) {
  if (modulo <= _1n2)
    throw new Error("pow2: expected modulus > 1, got " + modulo);
  if (power < _0n2)
    throw new Error("pow2: expected non-negative exponent, got " + power);
  let res = x;
  while (power-- > _0n2) {
    res *= res;
    res %= modulo;
  }
  return res;
}
function invert(number, modulo) {
  if (number === _0n2)
    throw new Error("invert: expected non-zero number");
  if (modulo <= _1n2)
    throw new Error("invert: expected modulus > 1, got " + modulo);
  let a = mod(number, modulo);
  let b = modulo;
  let x = _0n2, u3 = _1n2;
  while (a !== _0n2) {
    const q = b / a;
    const r = b - a * q;
    const m = x - u3 * q;
    b = a, a = r, x = u3, u3 = m;
  }
  const gcd = b;
  if (gcd !== _1n2)
    throw new Error("invert: does not exist");
  return mod(x, modulo);
}
function invertCt(a, prime) {
  if (prime <= _1n2)
    throw new Error("invertCt: expected prime modulus > 1, got " + prime);
  const an = mod(a, prime);
  if (an === _0n2)
    throw new Error("invertCt: expected non-zero number");
  const inverse = pow(an, prime - _2n, prime);
  if (mod(an * inverse, prime) !== _1n2)
    throw new Error("invertCt: does not exist");
  return inverse;
}
function assertIsSquare(Fp2, root, n) {
  const F2 = Fp2;
  if (!F2.eql(F2.sqr(root), n))
    throw new Error("Cannot find square root");
}
function aoddModulus(order2, fnName) {
  if ((order2 & _1n2) === _0n2)
    throw new Error(fnName + ": expected odd modulus, got " + order2);
}
function sqrt3mod4(Fp2, n) {
  const F2 = Fp2;
  const p1div4 = (F2.ORDER + _1n2) / _4n;
  const root = F2.pow(n, p1div4);
  assertIsSquare(F2, root, n);
  return root;
}
function sqrt5mod8(Fp2, n) {
  const F2 = Fp2;
  const p5div8 = (F2.ORDER - _5n) / _8n;
  const n2 = F2.mul(n, _2n);
  const v = F2.pow(n2, p5div8);
  const nv = F2.mul(n, v);
  const i = F2.mul(F2.mul(nv, _2n), v);
  const root = F2.mul(nv, F2.sub(i, F2.ONE));
  assertIsSquare(F2, root, n);
  return root;
}
function sqrt9mod16(P) {
  const Fp_ = Field(P);
  const tn = tonelliShanks(P);
  const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
  const c2 = tn(Fp_, c1);
  const c3 = tn(Fp_, Fp_.neg(c1));
  const c4 = (P + _7n) / _16n;
  return ((Fp2, n) => {
    const F2 = Fp2;
    let tv1 = F2.pow(n, c4);
    let tv2 = F2.mul(tv1, c1);
    const tv3 = F2.mul(tv1, c2);
    const tv4 = F2.mul(tv1, c3);
    const e1 = F2.eql(F2.sqr(tv2), n);
    const e2 = F2.eql(F2.sqr(tv3), n);
    tv1 = F2.cmov(tv1, tv2, e1);
    tv2 = F2.cmov(tv4, tv3, e2);
    const e3 = F2.eql(F2.sqr(tv2), n);
    const root = F2.cmov(tv1, tv2, e3);
    assertIsSquare(F2, root, n);
    return root;
  });
}
function tonelliShanks(P) {
  if (P < _3n)
    throw new Error("sqrt is not defined for small field");
  aoddModulus(P, "tonelliShanks");
  let Q2 = P - _1n2;
  let S = 0;
  while (Q2 % _2n === _0n2) {
    Q2 /= _2n;
    S++;
  }
  let Z = _2n;
  const _Fp = Field(P);
  while (FpLegendre(_Fp, Z) === 1) {
    if (Z++ > 1e3)
      throw new Error("Cannot find square root: probably non-prime P");
  }
  if (S === 1)
    return sqrt3mod4;
  let cc = _Fp.pow(Z, Q2);
  const Q1div2 = (Q2 + _1n2) / _2n;
  return function tonelliSlow(Fp2, n) {
    const F2 = Fp2;
    if (F2.is0(n))
      return n;
    if (FpLegendre(F2, n) !== 1)
      throw new Error("Cannot find square root");
    let M = S;
    let c = F2.mul(F2.ONE, cc);
    let t = F2.pow(n, Q2);
    let R = F2.pow(n, Q1div2);
    while (!F2.eql(t, F2.ONE)) {
      if (F2.is0(t))
        throw new Error("Cannot find square root: probably non-prime P");
      let i = 1;
      let t_tmp = F2.sqr(t);
      while (!F2.eql(t_tmp, F2.ONE)) {
        i++;
        t_tmp = F2.sqr(t_tmp);
        if (i === M)
          throw new Error("Cannot find square root");
      }
      const exponent = _1n2 << BigInt(M - i - 1);
      const b = F2.pow(c, exponent);
      M = i;
      c = F2.sqr(b);
      t = F2.mul(t, c);
      R = F2.mul(R, b);
    }
    return R;
  };
}
function FpSqrt(P) {
  aoddModulus(P, "Fp.sqrt");
  if (P % _4n === _3n)
    return sqrt3mod4;
  if (P % _8n === _5n)
    return sqrt5mod8;
  if (P % _16n === _9n)
    return sqrt9mod16(P);
  return tonelliShanks(P);
}
var isNegativeLE = (num, modulo) => (mod(num, modulo) & _1n2) === _1n2;
var FIELD_FIELDS = [
  "create",
  "isValid",
  "is0",
  "neg",
  "inv",
  "sqrt",
  "sqr",
  "eql",
  "add",
  "sub",
  "mul",
  "pow",
  "div",
  "addN",
  "subN",
  "mulN",
  "sqrN"
];
function validateField(field) {
  aobject2(field, "field");
  if (typeof field.ORDER !== "bigint")
    throw new TypeError('param "ORDER" is invalid: expected bigint, got ' + typeof field.ORDER);
  asafenumber(field.BYTES, "BYTES");
  asafenumber(field.BITS, "BITS");
  for (const name of FIELD_FIELDS)
    afunction(field[name], "field." + name);
  if (field.BYTES < 1 || field.BITS < 1)
    throw new Error("invalid field: expected BYTES/BITS > 0");
  if (field.ORDER <= _1n2)
    throw new Error("invalid field: expected ORDER > 1, got " + field.ORDER);
  return field;
}
function FpInvertBatch(Fp2, nums, passZero = false) {
  validateField(Fp2);
  aarray(nums, "nums");
  abool2(passZero, "passZero");
  const F2 = Fp2;
  const inverted = new Array(nums.length).fill(passZero ? F2.ZERO : void 0);
  const multipliedAcc = nums.reduce((acc, num, i) => {
    if (F2.is0(num))
      return acc;
    inverted[i] = acc;
    return F2.mul(acc, num);
  }, F2.ONE);
  const invertedAcc = F2.inv(multipliedAcc);
  nums.reduceRight((acc, num, i) => {
    if (F2.is0(num))
      return acc;
    inverted[i] = F2.mul(acc, inverted[i]);
    return F2.mul(acc, num);
  }, invertedAcc);
  return inverted;
}
function FpLegendre(Fp2, n) {
  validateField(Fp2);
  const F2 = Fp2;
  aoddModulus(F2.ORDER, "FpLegendre");
  const p1mod2 = (F2.ORDER - _1n2) / _2n;
  const powered = F2.pow(n, p1mod2);
  const yes = F2.eql(powered, F2.ONE);
  const zero2 = F2.eql(powered, F2.ZERO);
  const no = F2.eql(powered, F2.neg(F2.ONE));
  if (!yes && !zero2 && !no)
    throw new Error("invalid Legendre symbol result");
  return yes ? 1 : zero2 ? 0 : -1;
}
function nLength(n, nBitLength) {
  if (nBitLength !== void 0)
    anumber2(nBitLength);
  if (n <= _0n2)
    throw new Error("invalid n length: expected positive n, got " + n);
  if (nBitLength !== void 0 && nBitLength < 1)
    throw new Error("invalid n length: expected positive bit length, got " + nBitLength);
  const bits = bitLen(n);
  if (nBitLength !== void 0 && nBitLength < bits)
    throw new Error(`invalid n length: expected nBitLength (${nBitLength}) >= bitLen(n) (${bits})`);
  const _nBitLength = nBitLength !== void 0 ? nBitLength : bits;
  const nByteLength = Math.ceil(_nBitLength / 8);
  return { nBitLength: _nBitLength, nByteLength };
}
var FIELD_SQRT = /* @__PURE__ */ new WeakMap();
var _Field = class {
  ORDER;
  BITS;
  BYTES;
  isLE;
  ZERO = _0n2;
  ONE = _1n2;
  _lengths;
  _mod;
  constructor(ORDER, opts = {}) {
    if (ORDER <= _1n2)
      throw new Error("invalid field: expected ORDER > 1, got " + ORDER);
    let _nbitLength = void 0;
    this.isLE = false;
    if (opts != null && typeof opts === "object") {
      if (typeof opts.BITS === "number")
        _nbitLength = opts.BITS;
      if (typeof opts.sqrt === "function")
        Object.defineProperty(this, "sqrt", { value: opts.sqrt, enumerable: true });
      if (typeof opts.isLE === "boolean")
        this.isLE = opts.isLE;
      if (opts.allowedLengths)
        this._lengths = Object.freeze(opts.allowedLengths.slice());
      if (typeof opts.modFromBytes === "boolean")
        this._mod = opts.modFromBytes;
    }
    const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
    if (nByteLength > 2048)
      throw new Error("invalid field: expected ORDER of <= 2048 bytes");
    this.ORDER = ORDER;
    this.BITS = nBitLength;
    this.BYTES = nByteLength;
    Object.freeze(this);
  }
  create(num) {
    return mod(num, this.ORDER);
  }
  isValid(num) {
    if (typeof num !== "bigint")
      throw new TypeError("invalid field element: expected bigint, got " + typeof num);
    return _0n2 <= num && num < this.ORDER;
  }
  is0(num) {
    return num === _0n2;
  }
  // is valid and invertible
  isValidNot0(num) {
    return !this.is0(num) && this.isValid(num);
  }
  isOdd(num) {
    return (num & _1n2) === _1n2;
  }
  neg(num) {
    return mod(-num, this.ORDER);
  }
  eql(lhs, rhs) {
    return lhs === rhs;
  }
  sqr(num) {
    return mod(num * num, this.ORDER);
  }
  add(lhs, rhs) {
    return mod(lhs + rhs, this.ORDER);
  }
  sub(lhs, rhs) {
    return mod(lhs - rhs, this.ORDER);
  }
  mul(lhs, rhs) {
    return mod(lhs * rhs, this.ORDER);
  }
  pow(num, power) {
    return pow(num, power, this.ORDER);
  }
  div(lhs, rhs) {
    return mod(lhs * invert(rhs, this.ORDER), this.ORDER);
  }
  // Same as above, but doesn't normalize
  sqrN(num) {
    return num * num;
  }
  addN(lhs, rhs) {
    return lhs + rhs;
  }
  subN(lhs, rhs) {
    return lhs - rhs;
  }
  mulN(lhs, rhs) {
    return lhs * rhs;
  }
  inv(num) {
    return invert(num, this.ORDER);
  }
  sqrt(num) {
    let sqrt = FIELD_SQRT.get(this);
    if (!sqrt)
      FIELD_SQRT.set(this, sqrt = FpSqrt(this.ORDER));
    return sqrt(this, num);
  }
  toBytes(num) {
    return this.isLE ? numberToBytesLE(num, this.BYTES) : numberToBytesBE(num, this.BYTES);
  }
  fromBytes(bytes2, skipValidation = false) {
    abytes2(bytes2);
    const { _lengths: allowedLengths, BYTES, isLE: isLE2, ORDER, _mod: modFromBytes } = this;
    if (allowedLengths) {
      if (bytes2.length < 1 || !allowedLengths.includes(bytes2.length) || bytes2.length > BYTES) {
        throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes2.length);
      }
      const padded = new Uint8Array(BYTES);
      padded.set(bytes2, isLE2 ? 0 : padded.length - bytes2.length);
      bytes2 = padded;
    }
    if (bytes2.length !== BYTES)
      throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes2.length);
    let scalar = isLE2 ? bytesToNumberLE(bytes2) : bytesToNumberBE(bytes2);
    if (modFromBytes)
      scalar = mod(scalar, ORDER);
    if (!skipValidation) {
      if (!this.isValid(scalar))
        throw new Error("invalid field element: outside of range 0..ORDER");
    }
    return scalar;
  }
  // TODO: we don't need it here, move out to separate fn
  invertBatch(lst) {
    return FpInvertBatch(this, lst, true);
  }
  // We can't move this out because Fp6, Fp12 implement it
  // and it's unclear what to return in there.
  cmov(a, b, condition2) {
    abool2(condition2, "condition");
    return condition2 ? b : a;
  }
};
function Field(ORDER, opts = {}) {
  Object.freeze(_Field.prototype);
  return new _Field(ORDER, opts);
}
function getFieldBytesLength(fieldOrder) {
  if (typeof fieldOrder !== "bigint")
    throw new Error("field order must be bigint");
  if (fieldOrder <= _1n2)
    throw new Error("field order must be greater than 1");
  const bitLength = bitLen(fieldOrder - _1n2);
  return Math.ceil(bitLength / 8);
}
function getMinHashLength(fieldOrder) {
  const length = getFieldBytesLength(fieldOrder);
  return length + Math.ceil(length / 2);
}
function mapHashToField(key, fieldOrder, isLE2 = false) {
  abytes2(key);
  const len = key.length;
  const fieldLen = getFieldBytesLength(fieldOrder);
  const minLen = Math.max(getMinHashLength(fieldOrder), 16);
  if (len < minLen || len > 1024)
    throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
  const num = isLE2 ? bytesToNumberLE(key) : bytesToNumberBE(key);
  const reduced = mod(num, fieldOrder - _1n2) + _1n2;
  return isLE2 ? numberToBytesLE(reduced, fieldLen) : numberToBytesBE(reduced, fieldLen);
}

// node_modules/@noble/curves/abstract/curve.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var _0n3 = /* @__PURE__ */ BigInt(0);
var _1n3 = /* @__PURE__ */ BigInt(1);
var _4n2 = /* @__PURE__ */ BigInt(4);
var BLIND_BYTES = 16;
var BLIND_BITS = 128;
var FW_WINDOW = 5;
var TABLE_BYTES_MAX = /* @__PURE__ */ (() => 2 ** 31)();
function validatePointCons(Point) {
  const pc = Point;
  if (typeof pc !== "function")
    throw new TypeError('"Point" expected constructor, got type=' + typeof Point);
  afunction(pc.fromAffine, "Point.fromAffine");
  afunction(pc.fromBytes, "Point.fromBytes");
  afunction(pc.fromHex, "Point.fromHex");
  aobject2(pc.BASE, "Point.BASE");
  aobject2(pc.ZERO, "Point.ZERO");
  validateField(pc.Fp);
  validateField(pc.Fn);
}
function normalizeZ(c, points) {
  validatePointCons(c);
  validateMSMPoints(points, c);
  const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
  return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
}
function validateW(W, bits, min = 1) {
  if (!Number.isSafeInteger(W) || W < min || W > bits)
    throw new Error("invalid window size, expected [" + min + ".." + bits + "], got W=" + W);
}
function validateTableBytes(numPoints, fpBytes) {
  const bytes2 = numPoints * (4 * fpBytes + 128);
  if (bytes2 > TABLE_BYTES_MAX)
    throw new Error("invalid window size: table would need ~" + Math.ceil(bytes2 / 2 ** 20) + " MiB, max " + TABLE_BYTES_MAX / 2 ** 20 + " MiB");
}
function probeRandomBytes(randomBytes4, length) {
  if (randomBytes4 === void 0)
    return void 0;
  afunction(randomBytes4, "randomBytes");
  try {
    const probe = randomBytes4(length);
    if (!isBytes2(probe) || probe.length !== length)
      return void 0;
  } catch {
    return void 0;
  }
  return randomBytes4;
}
function validateMSMPoints(points, c) {
  aarray(points, "points");
  points.forEach((p, i) => {
    if (!(p instanceof c))
      throw new Error("invalid point at index " + i);
  });
}
function validateMSMScalars(scalars, field, maxScalar) {
  if (!Array.isArray(scalars))
    throw new Error("array of scalars expected");
  scalars.forEach((s, i) => {
    const ok = maxScalar === void 0 ? field.isValid(s) : isPosBig(s) && s < maxScalar;
    if (!ok)
      throw new Error("invalid scalar at index " + i);
  });
}
var pointWindowSizes = /* @__PURE__ */ new WeakMap();
function getWindowSize(P) {
  return pointWindowSizes.get(P) || 1;
}
function oddMultiples(p, size) {
  const dbl = p.double();
  const t = [p];
  for (let j = 1; j < size; j++)
    t.push(t[j - 1].add(dbl));
  return t;
}
function wnafDigits(n, W) {
  const size = 2 ** W;
  const half = size / 2;
  const mask = BigInt(size - 1);
  const d = [];
  while (n > _0n3) {
    let w = 0;
    if (n & _1n3) {
      w = Number(n & mask);
      if (w >= half)
        w -= size;
      n -= BigInt(w);
    }
    d.push(w);
    n >>= _1n3;
  }
  return d;
}
function signedWindowDigits(n, W, windows) {
  const size = 2 ** W;
  const half = size / 2;
  const mask = BigInt(size - 1);
  const shiftBy = BigInt(W);
  const d = [];
  for (let w = 0; w < windows; w++) {
    let v = Number(n & mask);
    n >>= shiftBy;
    if (v > half) {
      v -= size;
      n += _1n3;
    }
    d.push(v);
  }
  if (n !== _0n3)
    throw new Error("invalid wnaf");
  return d;
}
function wnafWalk(zero2, tables, digits) {
  let max = 0;
  for (const d of digits)
    max = Math.max(max, d.length);
  let acc = zero2;
  for (let bit = max - 1; bit >= 0; bit--) {
    if (bit !== max - 1)
      acc = acc.double();
    for (let i = 0; i < digits.length; i++) {
      const w = digits[i][bit];
      if (w) {
        const item = tables[i][Math.abs(w) - 1 >> 1];
        acc = acc.add(w < 0 ? item.negate() : item);
      }
    }
  }
  return acc;
}
var ScalarMultiplier = class {
  Point;
  BASE;
  ZERO;
  randomBytes;
  wnafPrecomputes = /* @__PURE__ */ new WeakMap();
  baseCanBeBlinded;
  bits;
  // Parametrized with a given Point class (not individual point)
  constructor(Point, randomBytes4) {
    validatePointCons(Point);
    this.randomBytes = probeRandomBytes(randomBytes4, BLIND_BYTES);
    this.Point = Point;
    this.BASE = Point.BASE;
    this.ZERO = Point.ZERO;
    this.bits = Point.Fn.BITS;
  }
  /**
   * Creates a signed fixed-window wNAF precomputation table: for every window w, the
   * multiples `[1..2^(W−1)]⋅2^(w⋅W)⋅P`, flattened. All doublings are baked into the table,
   * so cached multiplication is additions-only. `windows = ceil(bits/W) + 1`: the extra
   * window absorbs the final carry of signed-digit recoding.
   * For a 256-bit curve and W=6, the table is 44⋅32 = 1408 points.
   * @param point - Point instance
   * @param W - window size
   * @param bits - scalar bitlength the table must cover
   */
  buildWnafTable(point, W, bits) {
    const windows = Math.ceil(bits / W) + 1;
    const half = 2 ** (W - 1);
    const comp = [];
    let base = point;
    for (let w = 0; w < windows; w++) {
      let acc = base;
      for (let i = 0; i < half; i++) {
        comp.push(acc);
        acc = acc.add(base);
      }
      base = comp[comp.length - 1].double();
    }
    return { W, bits, windows, comp };
  }
  /**
   * Implements ec multiplication using precomputed signed fixed-window wNAF tables.
   * Constant-time: fixed window count with one table addition per window — zero digits feed
   * the fake accumulator — and no doublings; the lookup scans the whole window slice.
   * Scalar bounds are validated by the public entry points ({@link ScalarMultiplier.mulCT},
   * {@link ScalarMultiplier.mulCTBlinded}, {@link ScalarMultiplier.mulUnsafe});
   * signedWindowDigits throws if `n` exceeds the table.
   * @returns real and fake (for const-time) points
   */
  wnafCachedCT(precomputes, n) {
    const { W, windows, comp } = precomputes;
    const half = 2 ** (W - 1);
    const digits = signedWindowDigits(n, W, windows);
    let p = this.ZERO;
    let f = this.BASE;
    for (let w = 0; w < windows; w++) {
      const digit = digits[w];
      const start = w * half;
      const idx = Math.abs(digit) - 1;
      let sel = comp[start];
      for (let i = 1; i < half; i++)
        sel = i === idx ? comp[start + i] : sel;
      const neg = sel.negate();
      if (digit === 0)
        f = f.add(comp[start]);
      else
        p = p.add(digit < 0 ? neg : sel);
    }
    return { p, f };
  }
  // Cache key is point identity plus (W, bits); at most two entries exist per point (public-width
  // `Fn.BITS` and blinded `Fn.BITS + BLIND_BITS`). Callers must not reuse the same point with
  // incompatible `transform(...)` layouts and expect a separate cache entry.
  getWnafPrecomputes(W, point, bits, transform) {
    let entries = this.wnafPrecomputes.get(point);
    let comp = entries?.find((entry) => entry.W === W && entry.bits === bits);
    if (!comp) {
      comp = this.buildWnafTable(point, W, bits);
      if (typeof transform === "function")
        comp = { ...comp, comp: transform(comp.comp) };
      if (!entries) {
        entries = [];
        this.wnafPrecomputes.set(point, entries);
      }
      entries.push(comp);
    }
    return comp;
  }
  assertPoint(point) {
    if (!(point instanceof this.Point))
      throw new TypeError('"point" expected Point instance, got type=' + typeof point);
  }
  // Shared prologue of the constant-time entry points. Rejects scalar 0: in key/signature-style
  // callers a zero scalar means broken upstream plumbing, and concrete Points already reject it.
  // Uses inRange instead of Fn.isValidNot0: validateField() only certifies the arithmetic subset.
  validateMulInput(point, scalar) {
    this.assertPoint(point);
    if (!inRange(scalar, _1n3, this.Point.Fn.ORDER))
      throw new Error("invalid scalar");
  }
  // Constant-time dispatch shared by mulCT / mulCTBlinded. Un-precomputed points (W===1, e.g.
  // ECDH peer keys) skip building a throwaway cached table in favor of a small fixed-window
  // multiply. `n` must be < 2^bits.
  runCT(point, n, bits, transform) {
    const W = getWindowSize(point);
    if (W === 1)
      return this.fixedWindowCT(point, n, bits);
    return this.wnafCachedCT(this.getWnafPrecomputes(W, point, bits, transform), n);
  }
  mulCT(point, scalar, transform) {
    this.validateMulInput(point, scalar);
    return this.runCT(point, scalar, this.bits, transform);
  }
  mulCTBlinded(point, scalar, transform) {
    this.validateMulInput(point, scalar);
    if (this.randomBytes === void 0)
      throw new Error("randomBytes is required for scalar blinding");
    const bits = this.Point.Fn.BITS + BLIND_BITS;
    const blind = this.randomBytes(BLIND_BYTES);
    if (!isBytes2(blind) || blind.length !== BLIND_BYTES)
      throw new Error("randomBytes returned invalid byte array");
    blind[0] = blind[0] & 63 | 128;
    const n = scalar + bytesToNumberBE(blind) * this.Point.Fn.ORDER;
    return this.runCT(point, n, bits, transform);
  }
  /**
   * Constant-time multiplication `n*point` for an un-precomputed point, via a small fixed window.
   * A cached wNAF table only pays off when reused; a flat 2^FW_WINDOW table (`size-1` adds) is
   * far cheaper to build for a single use. The point-operation sequence is independent of `n`:
   * build the table, then per window exactly FW_WINDOW doublings, a data-oblivious scan over
   * every table entry, and one addition (adds the identity when the window digit is 0 — never
   * skipped).
   *
   * `n` must be `< 2^bits`. Assumes complete addition (adding the identity costs the same as any
   * add), which holds for the Weierstrass/Edwards point types used here. The table is left in
   * projective form (no normalizeZ): normalizing this small a table costs more than the
   * mixed-add savings it would buy for a single multiply.
   * @returns real point `p`; `f` duplicates it only to match {@link wnafCachedCT}'s return shape
   * (this path needs no fake accumulator — its op-count is already scalar-independent).
   */
  fixedWindowCT(point, n, bits) {
    const W = FW_WINDOW;
    const size = 1 << W;
    const mask = bitMask(W);
    const table = new Array(size);
    table[0] = this.ZERO;
    for (let i = 1; i < size; i++)
      table[i] = table[i - 1].add(point);
    const windows = Math.ceil(bits / W);
    let acc = this.ZERO;
    for (let window2 = windows - 1; window2 >= 0; window2--) {
      if (window2 !== windows - 1)
        for (let d = 0; d < W; d++)
          acc = acc.double();
      const digit = Number(n >> BigInt(window2 * W) & mask);
      let sel = table[0];
      for (let i = 1; i < size; i++)
        sel = i === digit ? table[i] : sel;
      acc = acc.add(sel);
    }
    return { p: acc, f: acc };
  }
  shouldBlind(point, cofactor) {
    if (this.randomBytes === void 0)
      return false;
    if (cofactor === _1n3)
      return true;
    if (point !== this.BASE)
      return false;
    if (this.baseCanBeBlinded === void 0)
      this.baseCanBeBlinded = this.mulUnsafe(this.BASE, this.Point.Fn.ORDER).is0();
    return this.baseCanBeBlinded;
  }
  mulSecret(point, scalar, cofactor, transform) {
    return this.shouldBlind(point, cofactor) ? this.mulCTBlinded(point, scalar, transform) : this.mulCT(point, scalar, transform);
  }
  mulUnsafe(point, scalar, transform) {
    this.assertPoint(point);
    if (!isPosBig(scalar))
      throw new Error("invalid scalar");
    const W = getWindowSize(point);
    if (W === 1 || scalar >= this.Point.Fn.ORDER)
      return mulAddUnsafe(this.Point, [point], [scalar], true);
    const precomputes = this.getWnafPrecomputes(W, point, this.bits, transform);
    return this.wnafCachedCT(precomputes, scalar).p;
  }
  // Remembers the window size used for precomputed wNAF multiplication of the given point
  // and drops any previously built tables. Usually only the base point is precomputed.
  // W=1 resets the point to the un-precomputed (table-less) paths.
  // W is additionally capped so tables stay under ~2 GiB ({@link TABLE_BYTES_MAX}).
  setWindowSize(point, W) {
    this.assertPoint(point);
    validateW(W, this.bits);
    const windows = Math.ceil((this.bits + BLIND_BITS) / W) + 1;
    validateTableBytes(windows * 2 ** (W - 1), this.Point.Fp.BYTES);
    pointWindowSizes.set(point, W);
    this.wnafPrecomputes.delete(point);
  }
  // True when a window size is set: tables themselves are built lazily on first multiply.
  hasWindowSize(point) {
    return getWindowSize(point) !== 1;
  }
};
function mulAddUnsafe(c, points, scalars, allowOversized = false) {
  validatePointCons(c);
  validateMSMPoints(points, c);
  abool2(allowOversized, "allowOversized");
  validateMSMScalars(scalars, c.Fn, allowOversized ? c.Fn.ORDER ** _4n2 : void 0);
  if (points.length !== scalars.length)
    throw new Error("arrays of points and scalars must have equal length");
  const tables = points.map((p) => oddMultiples(p, 4));
  const digits = scalars.map((n) => wnafDigits(n, 4));
  return wnafWalk(c.ZERO, tables, digits);
}
function createField(order2, field, isLE2) {
  if (field) {
    if (field.ORDER !== order2)
      throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
    validateField(field);
    return field;
  } else {
    return Field(order2, { isLE: isLE2 });
  }
}
function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
  if (type !== "weierstrass" && type !== "edwards")
    throw new Error('expected curve type "weierstrass" or "edwards"');
  if (FpFnLE === void 0)
    FpFnLE = type === "edwards";
  if (!CURVE || typeof CURVE !== "object")
    throw new Error(`expected valid ${type} CURVE object`);
  validateObject(curveOpts);
  for (const p of ["p", "n", "h"]) {
    const val = CURVE[p];
    if (!(isPosBig(val) && val !== _0n3))
      throw new Error(`CURVE.${p} must be positive bigint`);
  }
  const Fp2 = createField(CURVE.p, curveOpts.Fp, FpFnLE);
  const Fn = createField(CURVE.n, curveOpts.Fn, FpFnLE);
  const _b = type === "weierstrass" ? "b" : "d";
  const params = ["Gx", "Gy", "a", _b];
  for (const p of params) {
    if (!Fp2.isValid(CURVE[p]))
      throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
  }
  CURVE = Object.freeze(Object.assign({}, CURVE));
  return { CURVE, Fp: Fp2, Fn };
}
function createKeygen(randomSecretKey, getPublicKey) {
  return function keygen(seed) {
    const secretKey = randomSecretKey(seed);
    return { secretKey, publicKey: getPublicKey(secretKey) };
  };
}

// node_modules/@noble/curves/abstract/fft.js
function checkU32(n, title = "n") {
  if (typeof n !== "number")
    throw new TypeError(`wrong u32 integer "${title}": expected number, got type=${typeof n}`);
  if (!Number.isSafeInteger(n) || n < 0 || n > 4294967295)
    throw new RangeError(`wrong u32 integer "${title}": expected 0..4294967295, got ${n}`);
  return n;
}
function isPowerOfTwo(x) {
  checkU32(x, "x");
  return (x & x - 1) === 0 && x !== 0;
}
function reverseBits(n, bits) {
  checkU32(n);
  if (typeof bits !== "number")
    throw new TypeError('"bits" expected number, got type=' + typeof bits);
  if (!Number.isSafeInteger(bits) || bits < 0 || bits > 32)
    throw new Error(`expected integer 0 <= bits <= 32, got ${bits}`);
  let reversed = 0;
  for (let i = 0; i < bits; i++, n >>>= 1)
    reversed = reversed << 1 | n & 1;
  return reversed >>> 0;
}
function log2(n) {
  checkU32(n);
  return 31 - Math.clz32(n);
}
function bitReversalInplace(values) {
  if (!values || typeof values !== "object" || typeof values.length !== "number")
    throw new TypeError('"values" expected array-like, got type=' + typeof values);
  const n = values.length;
  if (!isPowerOfTwo(n))
    throw new Error("expected positive power-of-two length, got " + n);
  const bits = log2(n);
  for (let i = 0; i < n; i++) {
    const j = reverseBits(i, bits);
    if (i < j) {
      const tmp = values[i];
      values[i] = values[j];
      values[j] = tmp;
    }
  }
  return values;
}
var FFTCore = (F2, coreOpts) => {
  validateObject(coreOpts, { N: "number", roots: "object", dit: "boolean" }, { invertButterflies: "boolean", skipStages: "number", brp: "boolean" }, "coreOpts");
  const { N: N2, roots, dit, invertButterflies = false, skipStages = 0, brp = true } = coreOpts;
  checkU32(N2, "coreOpts.N");
  const bits = log2(N2);
  if (!isPowerOfTwo(N2))
    throw new Error("FFT: Polynomial size should be power of two");
  checkU32(skipStages, "coreOpts.skipStages");
  const maxSkipStages = bits === 0 ? 0 : bits - 1;
  if (skipStages > maxSkipStages)
    throw new Error(`FFT: wrong skipStages: expected 0 <= skipStages <= ${maxSkipStages}`);
  if (roots.length !== N2)
    throw new Error(`FFT: wrong roots length: expected ${N2}, got ${roots.length}`);
  const isDit = dit !== invertButterflies;
  return (values) => {
    if (values.length !== N2)
      throw new Error("FFT: wrong Polynomial length");
    if (dit && brp)
      bitReversalInplace(values);
    for (let i = 0, g = 1; i < bits - skipStages; i++) {
      const s = dit ? i + 1 + skipStages : bits - i;
      const m = 1 << s;
      const m2 = m >> 1;
      const stride = N2 >> s;
      for (let k = 0; k < N2; k += m) {
        for (let j = 0, grp = g++; j < m2; j++) {
          const rootPos = invertButterflies ? dit ? N2 - grp : grp : j * stride;
          const i0 = k + j;
          const i1 = k + j + m2;
          const omega = roots[rootPos];
          const b = values[i1];
          const a = values[i0];
          if (isDit) {
            const t = F2.mul(b, omega);
            values[i0] = F2.add(a, t);
            values[i1] = F2.sub(a, t);
          } else if (invertButterflies) {
            values[i0] = F2.add(b, a);
            values[i1] = F2.mul(F2.sub(b, a), omega);
          } else {
            values[i0] = F2.add(a, b);
            values[i1] = F2.mul(F2.sub(a, b), omega);
          }
        }
      }
    }
    if (!dit && brp)
      bitReversalInplace(values);
    return values;
  };
};

// node_modules/@noble/hashes/hmac.js
var _HMAC = class {
  oHash;
  iHash;
  blockLen;
  outputLen;
  canXOF = false;
  finished = false;
  destroyed = false;
  constructor(hash, key) {
    ahash(hash);
    abytes(key, void 0, "key");
    this.iHash = hash.create();
    if (typeof this.iHash.update !== "function")
      throw new Error("expected Hash instance");
    this.blockLen = this.iHash.blockLen;
    this.outputLen = this.iHash.outputLen;
    const blockLen = this.blockLen;
    const pad = new Uint8Array(blockLen);
    pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
    for (let i = 0; i < pad.length; i++)
      pad[i] ^= 54;
    this.iHash.update(pad);
    this.oHash = hash.create();
    for (let i = 0; i < pad.length; i++)
      pad[i] ^= 54 ^ 92;
    this.oHash.update(pad);
    clean(pad);
  }
  update(buf) {
    aexists(this);
    this.iHash.update(buf);
    return this;
  }
  digestInto(out) {
    aexists(this);
    aoutput(out, this);
    this.finished = true;
    const buf = out.subarray(0, this.outputLen);
    this.iHash.digestInto(buf);
    this.oHash.update(buf);
    this.oHash.digestInto(buf);
    this.destroy();
  }
  digest() {
    const out = new Uint8Array(this.oHash.outputLen);
    this.digestInto(out);
    return out;
  }
  _cloneInto(to) {
    to ||= Object.create(Object.getPrototypeOf(this), {});
    const { oHash, iHash, finished, destroyed, blockLen, outputLen, canXOF } = this;
    to = to;
    to.finished = finished;
    to.destroyed = destroyed;
    to.blockLen = blockLen;
    to.outputLen = outputLen;
    to.canXOF = canXOF;
    to.oHash = oHash._cloneInto(to.oHash);
    to.iHash = iHash._cloneInto(to.iHash);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
  destroy() {
    this.destroyed = true;
    this.oHash.destroy();
    this.iHash.destroy();
  }
};
var hmac = /* @__PURE__ */ (() => {
  const hmac_ = ((hash, key, message) => new _HMAC(hash, key).update(message).digest());
  hmac_.create = (hash, key) => new _HMAC(hash, key);
  return hmac_;
})();

// node_modules/@noble/curves/abstract/der.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var _0n4 = /* @__PURE__ */ BigInt(0);
var DERErr = class extends Error {
  constructor(m = "") {
    super(m);
  }
};
var _DER = {
  // asn.1 DER encoding utils
  Err: DERErr,
  // Basic building block is TLV (Tag-Length-Value)
  _tlv: {
    encode: (tag, data) => {
      const { Err: E } = _DER;
      asafenumber(tag, "tag");
      if (tag < 0 || tag > 255)
        throw new E("tlv.encode: wrong tag");
      astring(data, "data");
      if (data.length & 1)
        throw new E("tlv.encode: unpadded data");
      const dataLen = data.length / 2;
      const len = numberToHexUnpadded(dataLen);
      if (len.length / 2 & 128)
        throw new E("tlv.encode: long form length too big");
      const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
      const t = numberToHexUnpadded(tag);
      return t + lenLen + len + data;
    },
    // v - value, l - left bytes (unparsed)
    decode(tag, data) {
      const { Err: E } = _DER;
      data = abytes2(data, void 0, "DER data");
      let pos = 0;
      if (tag < 0 || tag > 255)
        throw new E("tlv.decode: wrong tag");
      if (data.length < 2 || data[pos++] !== tag)
        throw new E("tlv.decode: wrong tlv");
      const first = data[pos++];
      const isLong = !!(first & 128);
      let length = 0;
      if (!isLong)
        length = first;
      else {
        const lenLen = first & 127;
        if (!lenLen)
          throw new E("tlv.decode(long): indefinite length not supported");
        if (lenLen > 4)
          throw new E("tlv.decode(long): byte length is too big");
        const lengthBytes = data.subarray(pos, pos + lenLen);
        if (lengthBytes.length !== lenLen)
          throw new E("tlv.decode: length bytes not complete");
        if (lengthBytes[0] === 0)
          throw new E("tlv.decode(long): zero leftmost byte");
        for (const b of lengthBytes)
          length = length << 8 | b;
        pos += lenLen;
        if (length < 128)
          throw new E("tlv.decode(long): not minimal encoding");
      }
      const v = data.subarray(pos, pos + length);
      if (v.length !== length)
        throw new E("tlv.decode: wrong value length");
      return { v, l: data.subarray(pos + length) };
    }
  },
  // https://crypto.stackexchange.com/a/57734 Leftmost bit of first byte is 'negative' flag,
  // since we always use positive integers here. It must always be empty:
  // - add zero byte if exists
  // - if next byte doesn't have a flag, leading zero is not allowed (minimal encoding)
  _int: {
    encode(num) {
      const { Err: E } = _DER;
      abignumber(num);
      if (num < _0n4)
        throw new E("integer: negative integers are not allowed");
      let hex = numberToHexUnpadded(num);
      if (Number.parseInt(hex[0], 16) & 8)
        hex = "00" + hex;
      if (hex.length & 1)
        throw new E("unexpected DER parsing assertion: unpadded hex");
      return hex;
    },
    decode(data) {
      const { Err: E } = _DER;
      if (data.length < 1)
        throw new E("invalid signature integer: empty");
      if (data[0] & 128)
        throw new E("invalid signature integer: negative");
      if (data.length > 1 && data[0] === 0 && !(data[1] & 128))
        throw new E("invalid signature integer: unnecessary leading zero");
      return bytesToNumberBE(data);
    }
  },
  toSig(bytes2, maxScalarBytes) {
    const { Err: E, _int: int, _tlv: tlv } = _DER;
    if (maxScalarBytes !== void 0) {
      asafenumber(maxScalarBytes, "maxScalarBytes");
      if (maxScalarBytes < 1)
        throw new E("invalid signature: maxScalarBytes must be positive");
    }
    const data = abytes2(bytes2, void 0, "signature");
    const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
    if (seqLeftBytes.length)
      throw new E("invalid signature: left bytes after parsing");
    const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
    const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
    if (sLeftBytes.length)
      throw new E("invalid signature: left bytes after parsing");
    if (maxScalarBytes !== void 0 && (rBytes.length > maxScalarBytes || sBytes.length > maxScalarBytes))
      throw new E("invalid signature: integer too large");
    return { r: int.decode(rBytes), s: int.decode(sBytes) };
  },
  hexFromSig(sig) {
    const { _tlv: tlv, _int: int } = _DER;
    validateObject(sig, { r: "bigint", s: "bigint" }, {}, "sig");
    const rs = tlv.encode(2, int.encode(sig.r));
    const ss = tlv.encode(2, int.encode(sig.s));
    const seq = rs + ss;
    return tlv.encode(48, seq);
  }
};
var DER = /* @__PURE__ */ (() => {
  Object.freeze(_DER._tlv);
  Object.freeze(_DER._int);
  return Object.freeze(_DER);
})();

// node_modules/@noble/curves/abstract/weierstrass.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var divNearest = (num, den) => (num + (num >= 0 ? den : -den) / _2n2) / den;
function _splitEndoScalar(k, basis, n) {
  aInRange("scalar", k, _0n5, n);
  const [[a1, b1], [a2, b2]] = basis;
  const c1 = divNearest(b2 * k, n);
  const c2 = divNearest(-b1 * k, n);
  let k1 = k - c1 * a1 - c2 * a2;
  let k2 = -c1 * b1 - c2 * b2;
  const k1neg = k1 < _0n5;
  const k2neg = k2 < _0n5;
  if (k1neg)
    k1 = -k1;
  if (k2neg)
    k2 = -k2;
  const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n4;
  if (k1 < _0n5 || k1 >= MAX_NUM || k2 < _0n5 || k2 >= MAX_NUM) {
    throw new Error("splitScalar (endomorphism): failed for k");
  }
  return { k1neg, k1, k2neg, k2 };
}
function validateSigFormat(format) {
  if (!["compact", "recovered", "der"].includes(format))
    throw new Error('Signature format must be "compact", "recovered", or "der"');
  return format;
}
function validateSigOpts(opts, def) {
  validateObject(opts);
  const optsn = {};
  for (let optName of Object.keys(def)) {
    optsn[optName] = opts[optName] === void 0 ? def[optName] : opts[optName];
  }
  abool2(optsn.lowS, "lowS");
  abool2(optsn.prehash, "prehash");
  if (optsn.format !== void 0)
    validateSigFormat(optsn.format);
  return optsn;
}
var _0n5 = /* @__PURE__ */ BigInt(0);
var _1n4 = /* @__PURE__ */ BigInt(1);
var _2n2 = /* @__PURE__ */ BigInt(2);
var _3n2 = /* @__PURE__ */ BigInt(3);
var _4n3 = /* @__PURE__ */ BigInt(4);
function weierstrass(params, extraOpts = {}) {
  const validated = createCurveFields("weierstrass", params, extraOpts);
  const Fp2 = validated.Fp;
  const Fn = validated.Fn;
  let CURVE = validated.CURVE;
  const { h: cofactor, n: CURVE_ORDER } = CURVE;
  validateObject(extraOpts, {}, {
    allowInfinityPoint: "boolean",
    clearCofactor: "function",
    isTorsionFree: "function",
    fromBytes: "function",
    toBytes: "function",
    endo: "object",
    randomBytes: "function"
  });
  const { endo: endoOpts, allowInfinityPoint, clearCofactor, isTorsionFree, fromBytes, toBytes } = extraOpts;
  const randomBytes4 = extraOpts.randomBytes === void 0 ? randomBytes2 : extraOpts.randomBytes;
  if (endoOpts) {
    if (!Fp2.is0(CURVE.a) || typeof endoOpts.beta !== "bigint" || !Array.isArray(endoOpts.basises)) {
      throw new Error('invalid endo: expected "beta": bigint and "basises": array');
    }
  }
  const endo = endoOpts ? {
    beta: endoOpts.beta,
    basises: endoOpts.basises.map((basis) => [...basis])
  } : void 0;
  const lengths = getWLengths(Fp2, Fn);
  function assertCompressionIsSupported() {
    if (!Fp2.isOdd)
      throw new Error("compression is not supported: Field does not have .isOdd()");
  }
  function pointToBytes(_c, point, isCompressed) {
    if (point.is0()) {
      if (!allowInfinityPoint)
        throw new Error("bad point: ZERO");
      return Uint8Array.of(0);
    }
    const { x, y } = point.toAffine();
    const bx = Fp2.toBytes(x);
    abool2(isCompressed, "isCompressed");
    if (isCompressed) {
      assertCompressionIsSupported();
      const hasEvenY = !Fp2.isOdd(y);
      return concatBytes2(pprefix(hasEvenY), bx);
    } else {
      return concatBytes2(Uint8Array.of(4), bx, Fp2.toBytes(y));
    }
  }
  function pointFromBytes(bytes2) {
    abytes2(bytes2, void 0, "Point");
    const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
    const length = bytes2.length;
    const head = bytes2[0];
    const tail = bytes2.subarray(1);
    if (allowInfinityPoint && length === 1 && head === 0)
      return { x: Fp2.ZERO, y: Fp2.ZERO };
    if (length === comp && (head === 2 || head === 3)) {
      const x = Fp2.fromBytes(tail);
      if (!Fp2.isValid(x))
        throw new Error("bad point: is not on curve, wrong x");
      const y2 = weierstrassEquation(x);
      let y;
      try {
        y = Fp2.sqrt(y2);
      } catch (sqrtError) {
        const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
        throw new Error("bad point: is not on curve, sqrt error" + err);
      }
      assertCompressionIsSupported();
      const evenY = Fp2.isOdd(y);
      const evenH = (head & 1) === 1;
      if (evenH !== evenY)
        y = Fp2.neg(y);
      return { x, y };
    } else if (length === uncomp && head === 4) {
      const L = Fp2.BYTES;
      const x = Fp2.fromBytes(tail.subarray(0, L));
      const y = Fp2.fromBytes(tail.subarray(L, L * 2));
      if (!isValidXY(x, y))
        throw new Error("bad point: is not on curve");
      return { x, y };
    } else {
      throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
    }
  }
  const encodePoint = toBytes === void 0 ? pointToBytes : toBytes;
  const decodePoint = fromBytes === void 0 ? pointFromBytes : fromBytes;
  const b3 = Fp2.mul(CURVE.b, _3n2);
  const mulA = Fp2.is0(CURVE.a) ? (_) => Fp2.ZERO : (x) => Fp2.mul(CURVE.a, x);
  function weierstrassEquation(x) {
    const x2 = Fp2.sqr(x);
    const x3 = Fp2.mul(x2, x);
    return Fp2.add(Fp2.add(x3, Fp2.mul(x, CURVE.a)), CURVE.b);
  }
  function isValidXY(x, y) {
    const left = Fp2.sqr(y);
    const right = weierstrassEquation(x);
    return Fp2.eql(left, right);
  }
  if (!isValidXY(CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const _4a3 = Fp2.mul(Fp2.pow(CURVE.a, _3n2), _4n3);
  const _27b2 = Fp2.mul(Fp2.sqr(CURVE.b), BigInt(27));
  if (Fp2.is0(Fp2.add(_4a3, _27b2)))
    throw new Error("bad curve params: a or b");
  function acoord(title, n, banZero = false) {
    if (!Fp2.isValid(n) || banZero && Fp2.is0(n))
      throw new Error(`bad point coordinate ${title}`);
    return typeof n === "object" && n !== null ? Fp2.create(n) : n;
  }
  function aprjpoint(other) {
    if (!(other instanceof Point))
      throw new Error("Weierstrass Point expected");
  }
  function splitEndoScalarN(k) {
    if (!endo || !endo.basises)
      throw new Error("no endo");
    return _splitEndoScalar(k, endo.basises, Fn.ORDER);
  }
  function pushWnafPair(points, scalars, p, k) {
    if (!Fn.isValid(k))
      throw new RangeError("invalid scalar: out of range");
    if (endo) {
      const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(k);
      const psi = new Point(Fp2.mul(p.X, endo.beta), p.Y, p.Z);
      points.push(k1neg ? p.negate() : p, k2neg ? psi.negate() : psi);
      scalars.push(k1, k2);
    } else {
      points.push(p);
      scalars.push(k);
    }
  }
  const validityCache = /* @__PURE__ */ new WeakSet();
  class Point {
    static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp2.ONE);
    static ZERO = new Point(Fp2.ZERO, Fp2.ONE, Fp2.ZERO);
    static Fp = Fp2;
    static Fn = Fn;
    X;
    Y;
    Z;
    /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
    constructor(X, Y, Z) {
      this.X = acoord("x", X);
      this.Y = acoord("y", Y, true);
      this.Z = acoord("z", Z);
      Object.freeze(this);
    }
    static CURVE() {
      return CURVE;
    }
    /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
    static fromAffine(p) {
      const { x, y } = p || {};
      if (!p || !Fp2.isValid(x) || !Fp2.isValid(y))
        throw new Error("invalid affine point");
      if (p instanceof Point)
        throw new Error("projective point not allowed");
      if (Fp2.is0(x) && Fp2.is0(y))
        return Point.ZERO;
      return new Point(x, y, Fp2.ONE);
    }
    static fromBytes(bytes2) {
      const P = Point.fromAffine(decodePoint(abytes2(bytes2, void 0, "point")));
      P.assertValidity();
      return P;
    }
    static fromHex(hex) {
      return Point.fromBytes(hexToBytes2(hex));
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    /**
     * @param isLazy - true will defer table computation until the first multiplication
     */
    precompute(windowSize = 6, isLazy = true) {
      wnaf.setWindowSize(this, windowSize);
      if (!isLazy)
        this.multiply(_3n2);
      return this;
    }
    // TODO: return `this`
    /** A point on curve is valid if it conforms to equation. */
    assertValidity() {
      const p = this;
      if (p.is0()) {
        if (allowInfinityPoint && Fp2.is0(p.X) && Fp2.eql(p.Y, Fp2.ONE) && Fp2.is0(p.Z))
          return;
        throw new Error("bad point: ZERO");
      }
      if (validityCache.has(p))
        return;
      const { x, y } = p.toAffine();
      if (!Fp2.isValid(x) || !Fp2.isValid(y))
        throw new Error("bad point: x or y not field elements");
      if (!isValidXY(x, y))
        throw new Error("bad point: equation left != right");
      if (!p.isTorsionFree())
        throw new Error("bad point: not in prime-order subgroup");
      validityCache.add(p);
    }
    hasEvenY() {
      const { y } = this.toAffine();
      if (!Fp2.isOdd)
        throw new Error("Field doesn't support isOdd");
      return !Fp2.isOdd(y);
    }
    /** Compare one point to another. */
    equals(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const U1 = Fp2.eql(Fp2.mul(X1, Z2), Fp2.mul(X2, Z1));
      const U2 = Fp2.eql(Fp2.mul(Y1, Z2), Fp2.mul(Y2, Z1));
      return U1 && U2;
    }
    /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
    negate() {
      return new Point(this.X, Fp2.neg(this.Y), this.Z);
    }
    // Renes-Costello-Batina exception-free doubling formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 3
    // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
    double() {
      const { X: X1, Y: Y1, Z: Z1 } = this;
      let X3 = Fp2.ZERO, Y3 = Fp2.ZERO, Z3 = Fp2.ZERO;
      let t0 = Fp2.mul(X1, X1);
      let t1 = Fp2.mul(Y1, Y1);
      let t2 = Fp2.mul(Z1, Z1);
      let t3 = Fp2.mul(X1, Y1);
      t3 = Fp2.add(t3, t3);
      Z3 = Fp2.mul(X1, Z1);
      Z3 = Fp2.add(Z3, Z3);
      X3 = mulA(Z3);
      Y3 = Fp2.mul(b3, t2);
      Y3 = Fp2.add(X3, Y3);
      X3 = Fp2.sub(t1, Y3);
      Y3 = Fp2.add(t1, Y3);
      Y3 = Fp2.mul(X3, Y3);
      X3 = Fp2.mul(t3, X3);
      Z3 = Fp2.mul(b3, Z3);
      t2 = mulA(t2);
      t3 = Fp2.sub(t0, t2);
      t3 = mulA(t3);
      t3 = Fp2.add(t3, Z3);
      Z3 = Fp2.add(t0, t0);
      t0 = Fp2.add(Z3, t0);
      t0 = Fp2.add(t0, t2);
      t0 = Fp2.mul(t0, t3);
      Y3 = Fp2.add(Y3, t0);
      t2 = Fp2.mul(Y1, Z1);
      t2 = Fp2.add(t2, t2);
      t0 = Fp2.mul(t2, t3);
      X3 = Fp2.sub(X3, t0);
      Z3 = Fp2.mul(t2, t1);
      Z3 = Fp2.add(Z3, Z3);
      Z3 = Fp2.add(Z3, Z3);
      return new Point(X3, Y3, Z3);
    }
    // Renes-Costello-Batina exception-free addition formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 1
    // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
    add(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      let X3 = Fp2.ZERO, Y3 = Fp2.ZERO, Z3 = Fp2.ZERO;
      let t0 = Fp2.mul(X1, X2);
      let t1 = Fp2.mul(Y1, Y2);
      let t2 = Fp2.mul(Z1, Z2);
      let t3 = Fp2.add(X1, Y1);
      let t4 = Fp2.add(X2, Y2);
      t3 = Fp2.mul(t3, t4);
      t4 = Fp2.add(t0, t1);
      t3 = Fp2.sub(t3, t4);
      t4 = Fp2.add(X1, Z1);
      let t5 = Fp2.add(X2, Z2);
      t4 = Fp2.mul(t4, t5);
      t5 = Fp2.add(t0, t2);
      t4 = Fp2.sub(t4, t5);
      t5 = Fp2.add(Y1, Z1);
      X3 = Fp2.add(Y2, Z2);
      t5 = Fp2.mul(t5, X3);
      X3 = Fp2.add(t1, t2);
      t5 = Fp2.sub(t5, X3);
      Z3 = mulA(t4);
      X3 = Fp2.mul(b3, t2);
      Z3 = Fp2.add(X3, Z3);
      X3 = Fp2.sub(t1, Z3);
      Z3 = Fp2.add(t1, Z3);
      Y3 = Fp2.mul(X3, Z3);
      t1 = Fp2.add(t0, t0);
      t1 = Fp2.add(t1, t0);
      t2 = mulA(t2);
      t4 = Fp2.mul(b3, t4);
      t1 = Fp2.add(t1, t2);
      t2 = Fp2.sub(t0, t2);
      t2 = mulA(t2);
      t4 = Fp2.add(t4, t2);
      t0 = Fp2.mul(t1, t4);
      Y3 = Fp2.add(Y3, t0);
      t0 = Fp2.mul(t5, t4);
      X3 = Fp2.mul(t3, X3);
      X3 = Fp2.sub(X3, t0);
      t0 = Fp2.mul(t3, t1);
      Z3 = Fp2.mul(t5, Z3);
      Z3 = Fp2.add(Z3, t0);
      return new Point(X3, Y3, Z3);
    }
    subtract(other) {
      aprjpoint(other);
      return this.add(other.negate());
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    /**
     * Constant time multiplication.
     * Uses precomputed tables (signed fixed-window wNAF) when available.
     * Uses scalar blinding and avoids endomorphism splitting in the secret-scalar path.
     * @param scalar - by which the point would be multiplied
     * @returns New point
     */
    multiply(scalar) {
      if (!Fn.isValidNot0(scalar))
        throw new RangeError("invalid scalar: out of range");
      const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
      return normalize([p, f])[0];
    }
    /**
     * Non-constant-time multiplication. Uses width-4 wNAF with GLV endomorphism splitting
     * when available (two half-width scalars sharing one halved doubling chain).
     * It's faster, but should only be used when you don't care about
     * an exposed secret key e.g. sig verification, which works over *public* keys.
     */
    multiplyUnsafe(scalar) {
      const p = this;
      const sc = scalar;
      if (!Fn.isValid(sc))
        throw new RangeError("invalid scalar: out of range");
      if (sc === _0n5 || p.is0())
        return Point.ZERO;
      if (sc === _1n4)
        return p;
      if (wnaf.hasWindowSize(this))
        return wnaf.mulUnsafe(p, sc, normalize);
      const points = [];
      const scalars = [];
      pushWnafPair(points, scalars, p, sc);
      return mulAddUnsafe(Point, points, scalars);
    }
    /**
     * Non-constant-time double-scalar multiplication `a⋅this + b⋅other` (Strauss–Shamir).
     * Both walks share one doubling chain via {@link mulAddUnsafe}, and GLV endomorphism
     * (when available) halves the chain again by splitting each scalar into two half-width
     * parts. Used by ECDSA verification and public-key recovery for `R = u1⋅G + u2⋅P`.
     * Only for public scalars.
     */
    mulAddUnsafe(a, other, b) {
      aprjpoint(other);
      const points = [];
      const scalars = [];
      pushWnafPair(points, scalars, this, a);
      pushWnafPair(points, scalars, other, b);
      return mulAddUnsafe(Point, points, scalars);
    }
    /**
     * Converts Projective point to affine (x, y) coordinates.
     * (X, Y, Z) ∋ (x=X/Z, y=Y/Z).
     * @param invertedZ - Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
     */
    toAffine(invertedZ) {
      const p = this;
      let iz = invertedZ;
      if (iz != null && !Fp2.isValid(iz))
        throw new RangeError('"invertedZ" expected valid field element');
      const { X, Y, Z } = p;
      if (Fp2.eql(Z, Fp2.ONE))
        return { x: X, y: Y };
      const is0 = p.is0();
      if (iz == null)
        iz = is0 ? Fp2.ONE : Fp2.inv(Z);
      const x = Fp2.mul(X, iz);
      const y = Fp2.mul(Y, iz);
      const zz = Fp2.mul(Z, iz);
      if (is0)
        return { x: Fp2.ZERO, y: Fp2.ZERO };
      if (!Fp2.eql(zz, Fp2.ONE))
        throw new Error("invZ was invalid");
      return { x, y };
    }
    /**
     * Checks whether Point is free of torsion elements (is in prime subgroup).
     * Always torsion-free for cofactor=1 curves.
     */
    isTorsionFree() {
      if (cofactor === _1n4)
        return true;
      if (isTorsionFree)
        return isTorsionFree(Point, this);
      return wnaf.mulUnsafe(this, CURVE_ORDER).is0();
    }
    clearCofactor() {
      if (cofactor === _1n4)
        return this;
      if (clearCofactor)
        return clearCofactor(Point, this);
      return this.multiplyUnsafe(cofactor);
    }
    isSmallOrder() {
      if (cofactor === _1n4)
        return this.is0();
      return this.clearCofactor().is0();
    }
    toBytes(isCompressed = true) {
      abool2(isCompressed, "isCompressed");
      this.assertValidity();
      return encodePoint(Point, this, isCompressed);
    }
    toHex(isCompressed = true) {
      return bytesToHex2(this.toBytes(isCompressed));
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
  }
  const normalize = (points) => normalizeZ(Point, points);
  const wnaf = new ScalarMultiplier(Point, randomBytes4);
  if (wnaf.bits >= 6)
    Point.BASE.precompute(6);
  Object.freeze(Point.prototype);
  Object.freeze(Point);
  return Point;
}
function pprefix(hasEvenY) {
  return Uint8Array.of(hasEvenY ? 2 : 3);
}
function getWLengths(Fp2, Fn) {
  return {
    secretKey: Fn.BYTES,
    publicKey: 1 + Fp2.BYTES,
    publicKeyUncompressed: 1 + 2 * Fp2.BYTES,
    publicKeyHasPrefix: true,
    // Raw compact `(r || s)` signature width; DER and recovered signatures use
    // different lengths outside this helper.
    signature: 2 * Fn.BYTES
  };
}
function ecdh(Point, ecdhOpts = {}) {
  validatePointCons(Point);
  const { Fn } = Point;
  const randomBytes_ = ecdhOpts.randomBytes === void 0 ? randomBytes2 : ecdhOpts.randomBytes;
  const lengths = Object.assign(getWLengths(Point.Fp, Fn), {
    seed: Math.max(getMinHashLength(Fn.ORDER), 16)
  });
  function isValidSecretKey(secretKey) {
    try {
      const num = Fn.fromBytes(secretKey);
      return Fn.isValidNot0(num);
    } catch (error) {
      return false;
    }
  }
  function isValidPublicKey(publicKey, isCompressed) {
    const { publicKey: comp, publicKeyUncompressed } = lengths;
    try {
      const l = publicKey.length;
      if (isCompressed === true && l !== comp)
        return false;
      if (isCompressed === false && l !== publicKeyUncompressed)
        return false;
      return !Point.fromBytes(publicKey).is0();
    } catch (error) {
      return false;
    }
  }
  function randomSecretKey(seed) {
    seed = seed === void 0 ? randomBytes_(lengths.seed) : seed;
    return mapHashToField(abytes2(seed, lengths.seed, "seed"), Fn.ORDER);
  }
  function getPublicKey(secretKey, isCompressed = true) {
    return Point.BASE.multiply(Fn.fromBytes(secretKey)).toBytes(isCompressed);
  }
  function isProbPub(item) {
    const { secretKey, publicKey, publicKeyUncompressed } = lengths;
    const allowedLengths = Fn._lengths;
    if (!isBytes2(item))
      return void 0;
    const l = abytes2(item, void 0, "key").length;
    const isPub = l === publicKey || l === publicKeyUncompressed;
    const isSec = l === secretKey || !!allowedLengths?.includes(l);
    if (isPub && isSec)
      return void 0;
    return isPub;
  }
  function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
    if (isProbPub(secretKeyA) === true)
      throw new Error("first arg must be private key");
    if (isProbPub(publicKeyB) === false)
      throw new Error("second arg must be public key");
    const s = Fn.fromBytes(secretKeyA);
    const b = Point.fromBytes(publicKeyB);
    if (b.is0())
      throw new Error("invalid public key: point at infinity");
    return b.multiply(s).toBytes(isCompressed);
  }
  const utils = {
    isValidSecretKey,
    isValidPublicKey,
    randomSecretKey
  };
  const keygen = createKeygen(randomSecretKey, getPublicKey);
  Object.freeze(utils);
  Object.freeze(lengths);
  return Object.freeze({ getPublicKey, getSharedSecret, keygen, Point, utils, lengths });
}
function ecdsa(Point, hash, ecdsaOpts = {}) {
  validatePointCons(Point);
  const hash_ = hash;
  ahash(hash_);
  validateObject(ecdsaOpts, {}, {
    hmac: "function",
    lowS: "boolean",
    randomBytes: "function",
    bits2int: "function",
    bits2int_modN: "function"
  });
  const opts = Object.assign({}, ecdsaOpts);
  const randomBytes4 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const hmac2 = opts.hmac === void 0 ? (key, msg) => hmac(hash_, key, msg) : opts.hmac;
  const { Fp: Fp2, Fn } = Point;
  const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
  const blindLength = getMinHashLength(CURVE_ORDER);
  const csprng = probeRandomBytes(randomBytes4, blindLength);
  const { keygen, getPublicKey, getSharedSecret, utils, lengths } = ecdh(Point, opts);
  const defaultSigOpts = {
    prehash: true,
    lowS: typeof opts.lowS === "boolean" ? opts.lowS : true,
    format: "compact",
    extraEntropy: false
  };
  const hasLargeRecoveryLifts = CURVE_ORDER * _2n2 + _1n4 < Fp2.ORDER;
  function isBiggerThanHalfOrder(number) {
    const HALF = CURVE_ORDER >> _1n4;
    return number > HALF;
  }
  function validateRS(title, num) {
    if (!Fn.isValidNot0(num))
      throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
    return num;
  }
  function assertFieldSignIsSupported() {
    if (!Fp2.isOdd)
      throw new Error("Field doesn't support isOdd");
  }
  function getRecoveryBit(x, y, r) {
    assertFieldSignIsSupported();
    return (x === r ? 0 : 2) | Number(Fp2.isOdd(y));
  }
  function assertRecoverableCurve() {
    if (hasLargeRecoveryLifts)
      throw new Error('"recovered" sig type is not supported for cofactor >2 curves');
  }
  function validateSigLength(bytes2, format) {
    validateSigFormat(format);
    const size = lengths.signature;
    const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : void 0;
    return abytes2(bytes2, sizer);
  }
  class Signature {
    r;
    s;
    recovery;
    constructor(r, s, recovery) {
      this.r = validateRS("r", r);
      this.s = validateRS("s", s);
      if (recovery != null) {
        assertRecoverableCurve();
        if (![0, 1, 2, 3].includes(recovery))
          throw new Error("invalid recovery id");
        this.recovery = recovery;
      }
      Object.freeze(this);
    }
    static fromBytes(bytes2, format = defaultSigOpts.format) {
      validateSigLength(bytes2, format);
      let recid;
      if (format === "der") {
        if (bytes2.length > 2 * Fn.BYTES + 16)
          throw new DER.Err("invalid signature: DER signature too long");
        const { r: r2, s: s2 } = DER.toSig(abytes2(bytes2), Fn.BYTES + 1);
        return new Signature(r2, s2);
      }
      if (format === "recovered") {
        recid = bytes2[0];
        format = "compact";
        bytes2 = bytes2.subarray(1);
      }
      const L = lengths.signature / 2;
      const r = bytes2.subarray(0, L);
      const s = bytes2.subarray(L, L * 2);
      return new Signature(Fn.fromBytes(r), Fn.fromBytes(s), recid);
    }
    static fromHex(hex, format) {
      return this.fromBytes(hexToBytes2(hex), format);
    }
    assertRecovery() {
      const { recovery } = this;
      if (recovery == null)
        throw new Error("invalid recovery id: must be present");
      return recovery;
    }
    addRecoveryBit(recovery) {
      return new Signature(this.r, this.s, recovery);
    }
    // Unlike the top-level helper below, this method expects a digest that has
    // already been hashed to the curve's message representative.
    recoverPublicKey(messageHash) {
      const { r, s } = this;
      const recovery = this.assertRecovery();
      const radj = recovery === 2 || recovery === 3 ? r + CURVE_ORDER : r;
      if (!Fp2.isValid(radj))
        throw new Error("invalid recovery id: sig.r+curve.n != R.x");
      const x = Fp2.toBytes(radj);
      const R = Point.fromBytes(concatBytes2(pprefix((recovery & 1) === 0), x));
      const ir = Fn.inv(radj);
      const h = bits2int_modN(abytes2(messageHash, void 0, "msgHash"));
      const u1 = Fn.create(-h * ir);
      const u22 = Fn.create(s * ir);
      const Q2 = Point.BASE.mulAddUnsafe(u1, R, u22);
      if (Q2.is0())
        throw new Error("invalid recovery: point at infinify");
      Q2.assertValidity();
      return Q2;
    }
    // Signatures should be low-s, to prevent malleability.
    hasHighS() {
      return isBiggerThanHalfOrder(this.s);
    }
    toBytes(format = defaultSigOpts.format) {
      validateSigFormat(format);
      if (format === "der")
        return hexToBytes2(DER.hexFromSig(this));
      const { r, s } = this;
      const rb = Fn.toBytes(r);
      const sb = Fn.toBytes(s);
      if (format === "recovered") {
        assertRecoverableCurve();
        return concatBytes2(Uint8Array.of(this.assertRecovery()), rb, sb);
      }
      return concatBytes2(rb, sb);
    }
    toHex(format) {
      return bytesToHex2(this.toBytes(format));
    }
  }
  Object.freeze(Signature.prototype);
  Object.freeze(Signature);
  const bits2int = opts.bits2int === void 0 ? function bits2int_def(bytes2) {
    if (bytes2.length > 8192)
      throw new Error("input is too large");
    const num = bytesToNumberBE(bytes2);
    const delta = bytes2.length * 8 - fnBits;
    return delta > 0 ? num >> BigInt(delta) : num;
  } : opts.bits2int;
  const bits2int_modN = opts.bits2int_modN === void 0 ? function bits2int_modN_def(bytes2) {
    return Fn.create(bits2int(bytes2));
  } : opts.bits2int_modN;
  const ORDER_MASK = bitMask(fnBits);
  function int2octets(num) {
    aInRange("num < 2^" + fnBits, num, _0n5, ORDER_MASK);
    return Fn.toBytes(num);
  }
  function validateMsgAndHash(message, prehash) {
    abytes2(message, void 0, "message");
    return prehash ? abytes2(hash_(message), void 0, "prehashed message") : message;
  }
  function prepSig(message, secretKey, opts2) {
    const { lowS, prehash, extraEntropy } = validateSigOpts(opts2, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    const h1int = bits2int_modN(message);
    const d = Fn.fromBytes(secretKey);
    if (!Fn.isValidNot0(d))
      throw new Error("invalid private key");
    const seedArgs = [int2octets(d), int2octets(h1int)];
    if (extraEntropy != null && extraEntropy !== false) {
      const e = extraEntropy === true ? randomBytes4(lengths.secretKey) : extraEntropy;
      seedArgs.push(abytes2(e, void 0, "extraEntropy"));
    }
    const seed = concatBytes2(...seedArgs);
    const m = h1int;
    function k2sig(kBytes) {
      const k = bits2int(kBytes);
      if (!Fn.isValidNot0(k))
        return;
      const q = Point.BASE.multiply(k).toAffine();
      const r = Fn.create(q.x);
      if (r === _0n5)
        return;
      let s;
      if (csprng !== void 0) {
        const b = bytesToNumberBE(mapHashToField(csprng(blindLength), CURVE_ORDER));
        const ibk = Fn.inv(Fn.mul(b, k));
        const bm = Fn.mul(b, m);
        const bd = Fn.mul(b, d);
        s = Fn.create(ibk * Fn.create(bm + bd * r));
      } else {
        const ik = invertCt(k, CURVE_ORDER);
        s = Fn.create(ik * Fn.create(m + r * d));
      }
      if (s === _0n5)
        return;
      let recovery = getRecoveryBit(q.x, q.y, r);
      let normS = s;
      if (lowS && isBiggerThanHalfOrder(s)) {
        normS = Fn.neg(s);
        recovery ^= 1;
      }
      return new Signature(r, normS, hasLargeRecoveryLifts ? void 0 : recovery);
    }
    return { seed, k2sig };
  }
  function sign(message, secretKey, opts2 = {}) {
    const { seed, k2sig } = prepSig(message, secretKey, opts2);
    const drbg = createHmacDrbg(hash_.outputLen, Fn.BYTES, hmac2);
    const sig = drbg(seed, k2sig);
    return sig.toBytes(opts2.format);
  }
  function verify(signature, message, publicKey, opts2 = {}) {
    const { lowS, prehash, format } = validateSigOpts(opts2, defaultSigOpts);
    publicKey = abytes2(publicKey, void 0, "publicKey");
    message = validateMsgAndHash(message, prehash);
    if (!isBytes2(signature)) {
      const end = signature instanceof Signature ? ", use sig.toBytes()" : "";
      throw new Error("verify expects Uint8Array signature" + end);
    }
    validateSigLength(signature, format);
    try {
      const sig = Signature.fromBytes(signature, format);
      const P = Point.fromBytes(publicKey);
      if (P.is0())
        return false;
      if (lowS && sig.hasHighS())
        return false;
      const { r, s } = sig;
      const h = bits2int_modN(message);
      const is = Fn.inv(s);
      const u1 = Fn.create(h * is);
      const u22 = Fn.create(r * is);
      const R = Point.BASE.mulAddUnsafe(u1, P, u22);
      if (R.is0())
        return false;
      const q = R.toAffine();
      const v = Fn.create(q.x);
      if (v !== r)
        return false;
      if (format === "recovered" && sig.recovery !== getRecoveryBit(q.x, q.y, r))
        return false;
      return true;
    } catch (e) {
      return false;
    }
  }
  function recoverPublicKey(signature, message, opts2 = {}) {
    const { prehash } = validateSigOpts(opts2, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    return Signature.fromBytes(signature, "recovered").recoverPublicKey(message).toBytes();
  }
  return Object.freeze({
    keygen,
    getPublicKey,
    getSharedSecret,
    utils,
    lengths,
    Point,
    sign,
    verify,
    recoverPublicKey,
    Signature,
    hash: hash_
  });
}

// node_modules/@noble/curves/secp256k1.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var secp256k1_CURVE = {
  p: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f"),
  n: BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141"),
  h: BigInt(1),
  a: BigInt(0),
  b: BigInt(7),
  Gx: BigInt("0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"),
  Gy: BigInt("0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8")
};
var secp256k1_ENDO = {
  beta: BigInt("0x7ae96a2b657c07106e64479eac3434e99cf0497512f58995c1396c28719501ee"),
  basises: [
    [BigInt("0x3086d221a7d46bcde86c90e49284eb15"), -BigInt("0xe4437ed6010e88286f547fa90abfe4c3")],
    [BigInt("0x114ca50f7a8e2f3f657c1108d9d44cfd8"), BigInt("0x3086d221a7d46bcde86c90e49284eb15")]
  ]
};
var _2n3 = /* @__PURE__ */ BigInt(2);
function sqrtMod(y) {
  const P = secp256k1_CURVE.p;
  const _3n3 = BigInt(3), _6n = BigInt(6), _11n = BigInt(11), _22n = BigInt(22);
  const _23n = BigInt(23), _44n = BigInt(44), _88n = BigInt(88);
  const b2 = y * y * y % P;
  const b3 = b2 * b2 * y % P;
  const b6 = pow2(b3, _3n3, P) * b3 % P;
  const b9 = pow2(b6, _3n3, P) * b3 % P;
  const b11 = pow2(b9, _2n3, P) * b2 % P;
  const b22 = pow2(b11, _11n, P) * b11 % P;
  const b44 = pow2(b22, _22n, P) * b22 % P;
  const b88 = pow2(b44, _44n, P) * b44 % P;
  const b176 = pow2(b88, _88n, P) * b88 % P;
  const b220 = pow2(b176, _44n, P) * b44 % P;
  const b223 = pow2(b220, _3n3, P) * b3 % P;
  const t1 = pow2(b223, _23n, P) * b22 % P;
  const t2 = pow2(t1, _6n, P) * b2 % P;
  const root = pow2(t2, _2n3, P);
  if (!Fpk1.eql(Fpk1.sqr(root), y))
    throw new Error("Cannot find square root");
  return root;
}
var Fpk1 = /* @__PURE__ */ Field(secp256k1_CURVE.p, { sqrt: sqrtMod });
var Pointk1 = /* @__PURE__ */ weierstrass(secp256k1_CURVE, {
  Fp: Fpk1,
  endo: secp256k1_ENDO
});
var secp256k1 = /* @__PURE__ */ ecdsa(Pointk1, sha256);

// node_modules/@noble/hashes/sha3.js
var _0n6 = BigInt(0);
var _1n5 = BigInt(1);
var _2n4 = BigInt(2);
var _7n2 = BigInt(7);
var _256n = BigInt(256);
var _0x71n = BigInt(113);
var SHA3_PI = [];
var SHA3_ROTL = [];
var _SHA3_IOTA = [];
for (let round = 0, R = _1n5, x = 1, y = 0; round < 24; round++) {
  [x, y] = [y, (2 * x + 3 * y) % 5];
  SHA3_PI.push(2 * (5 * y + x));
  SHA3_ROTL.push((round + 1) * (round + 2) / 2 % 64);
  let t = _0n6;
  for (let j = 0; j < 7; j++) {
    R = (R << _1n5 ^ (R >> _7n2) * _0x71n) % _256n;
    if (R & _2n4)
      t ^= _1n5 << (_1n5 << BigInt(j)) - _1n5;
  }
  _SHA3_IOTA.push(t);
}
var IOTAS = split(_SHA3_IOTA, true);
var SHA3_IOTA_H = IOTAS[0];
var SHA3_IOTA_L = IOTAS[1];
var rotlSH = (h, l, s) => h << s | l >>> 32 - s;
var rotlSL = (h, l, s) => l << s | h >>> 32 - s;
var rotlBH = (h, l, s) => l << s - 32 | h >>> 64 - s;
var rotlBL = (h, l, s) => h << s - 32 | l >>> 64 - s;
var rotlH = (h, l, s) => s > 32 ? rotlBH(h, l, s) : rotlSH(h, l, s);
var rotlL = (h, l, s) => s > 32 ? rotlBL(h, l, s) : rotlSL(h, l, s);
var B = new Uint32Array(5 * 2);
function keccakP(s, rounds = 24) {
  if (!(s instanceof Uint32Array))
    throw new TypeError('"s" expected Uint32Array(50), got type=' + typeof s);
  if (s.length !== 50)
    throw new RangeError('"s" expected Uint32Array(50), got length=' + s.length);
  anumber(rounds, "rounds");
  if (rounds < 1 || rounds > 24)
    throw new Error('"rounds" expected integer 1..24');
  for (let round = 24 - rounds; round < 24; round++) {
    for (let x = 0; x < 10; x++)
      B[x] = s[x] ^ s[x + 10] ^ s[x + 20] ^ s[x + 30] ^ s[x + 40];
    for (let x = 0; x < 10; x += 2) {
      const idx1 = (x + 8) % 10;
      const idx0 = (x + 2) % 10;
      const B0 = B[idx0];
      const B1 = B[idx0 + 1];
      const Th = rotlH(B0, B1, 1) ^ B[idx1];
      const Tl = rotlL(B0, B1, 1) ^ B[idx1 + 1];
      for (let y = 0; y < 50; y += 10) {
        s[x + y] ^= Th;
        s[x + y + 1] ^= Tl;
      }
    }
    let curH = s[2];
    let curL = s[3];
    for (let t = 0; t < 24; t++) {
      const shift = SHA3_ROTL[t];
      const Th = rotlH(curH, curL, shift);
      const Tl = rotlL(curH, curL, shift);
      const PI = SHA3_PI[t];
      curH = s[PI];
      curL = s[PI + 1];
      s[PI] = Th;
      s[PI + 1] = Tl;
    }
    for (let y = 0; y < 50; y += 10) {
      const b0 = s[y], b1 = s[y + 1], b2 = s[y + 2], b3 = s[y + 3];
      s[y] ^= ~s[y + 2] & s[y + 4];
      s[y + 1] ^= ~s[y + 3] & s[y + 5];
      s[y + 2] ^= ~s[y + 4] & s[y + 6];
      s[y + 3] ^= ~s[y + 5] & s[y + 7];
      s[y + 4] ^= ~s[y + 6] & s[y + 8];
      s[y + 5] ^= ~s[y + 7] & s[y + 9];
      s[y + 6] ^= ~s[y + 8] & b0;
      s[y + 7] ^= ~s[y + 9] & b1;
      s[y + 8] ^= ~b0 & b2;
      s[y + 9] ^= ~b1 & b3;
    }
    s[0] ^= SHA3_IOTA_H[round];
    s[1] ^= SHA3_IOTA_L[round];
  }
  clean(B);
}
var Keccak = class _Keccak {
  state;
  pos = 0;
  posOut = 0;
  finished = false;
  state32;
  destroyed = false;
  blockLen;
  suffix;
  outputLen;
  canXOF;
  enableXOF = false;
  rounds;
  // NOTE: we accept arguments in bytes instead of bits here.
  constructor(blockLen, suffix, outputLen, enableXOF = false, rounds = 24) {
    anumber(blockLen, "blockLen");
    anumber(suffix, "suffix");
    anumber(rounds, "rounds");
    abool(enableXOF, "enableXOF");
    this.blockLen = blockLen;
    this.suffix = suffix;
    this.outputLen = outputLen;
    this.enableXOF = enableXOF;
    this.canXOF = enableXOF;
    this.rounds = rounds;
    anumber(outputLen, "outputLen");
    if (!(0 < blockLen && blockLen < 200))
      throw new Error('"blockLen" must be 1..199');
    this.state = new Uint8Array(200);
    this.state32 = u32(this.state);
  }
  clone() {
    return this._cloneInto();
  }
  keccak() {
    swap32IfBE(this.state32);
    keccakP(this.state32, this.rounds);
    swap32IfBE(this.state32);
    this.posOut = 0;
    this.pos = 0;
  }
  update(data) {
    aexists(this);
    abytes(data);
    const { blockLen, state, state32 } = this;
    const len = data.length;
    const canUseU32 = blockLen % 4 === 0 && data.byteOffset % 4 === 0;
    const blockLen32 = blockLen / 4;
    const data32 = canUseU32 && len >= blockLen ? u32(data) : void 0;
    for (let pos = 0; pos < len; ) {
      if (data32 !== void 0 && this.pos === 0 && pos % 4 === 0 && len - pos >= blockLen) {
        for (let i = 0, o = pos / 4; i < blockLen32; i++)
          state32[i] ^= data32[o + i];
        pos += blockLen;
        this.pos = blockLen;
        this.keccak();
        continue;
      }
      const take = Math.min(blockLen - this.pos, len - pos);
      for (let i = 0; i < take; i++)
        state[this.pos++] ^= data[pos++];
      if (this.pos === blockLen)
        this.keccak();
    }
    return this;
  }
  finish() {
    if (this.finished)
      return;
    this.finished = true;
    const { state, suffix, pos, blockLen } = this;
    state[pos] ^= suffix;
    if ((suffix & 128) !== 0 && pos === blockLen - 1)
      this.keccak();
    state[blockLen - 1] ^= 128;
    this.keccak();
  }
  writeInto(out) {
    aexists(this, false);
    abytes(out);
    this.finish();
    const bufferOut = this.state;
    const { blockLen } = this;
    for (let pos = 0, len = out.length; pos < len; ) {
      if (this.posOut >= blockLen)
        this.keccak();
      const take = Math.min(blockLen - this.posOut, len - pos);
      out.set(bufferOut.subarray(this.posOut, this.posOut + take), pos);
      this.posOut += take;
      pos += take;
    }
    return out;
  }
  xofInto(out) {
    if (!this.enableXOF)
      throw new Error("XOF is not enabled");
    return this.writeInto(out);
  }
  xof(bytes2) {
    anumber(bytes2);
    return this.xofInto(new Uint8Array(bytes2));
  }
  digestInto(out) {
    aoutput(out, this);
    if (this.finished)
      throw new Error("digest() was already called");
    this.writeInto(out.length === this.outputLen ? out : out.subarray(0, this.outputLen));
    this.destroy();
  }
  digest() {
    const out = new Uint8Array(this.outputLen);
    this.digestInto(out);
    return out;
  }
  destroy() {
    this.destroyed = true;
    clean(this.state);
  }
  _cloneInto(to) {
    const { blockLen, suffix, outputLen, rounds, enableXOF } = this;
    to ||= new _Keccak(blockLen, suffix, outputLen, enableXOF, rounds);
    to.blockLen = blockLen;
    to.state32.set(this.state32);
    to.pos = this.pos;
    to.posOut = this.posOut;
    to.finished = this.finished;
    to.rounds = rounds;
    to.suffix = suffix;
    to.outputLen = outputLen;
    to.enableXOF = enableXOF;
    to.canXOF = this.canXOF;
    to.destroyed = this.destroyed;
    return to;
  }
};
var genKeccak = (suffix, blockLen, outputLen, info = {}) => createHasher(() => new Keccak(blockLen, suffix, outputLen), info);
var keccak_256 = /* @__PURE__ */ genKeccak(1, 136, 32);
var genShake = (suffix, blockLen, outputLen, info = {}) => createHasher((opts = {}) => {
  opts = checkOpts({}, opts);
  return new Keccak(blockLen, suffix, opts.dkLen === void 0 ? outputLen : opts.dkLen, true);
}, info);
var shake128 = /* @__PURE__ */ genShake(31, 168, 16, /* @__PURE__ */ oidNist(11));
var shake256 = /* @__PURE__ */ genShake(31, 136, 32, /* @__PURE__ */ oidNist(12));

// src/address.ts
var ADDRESS_BYTES = 20;
var keccak = (...parts) => import_buffer.Buffer.from(keccak_256(import_buffer.Buffer.concat(parts)));
function parseAddress(value, label = "address") {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new TypeError(`${label} must be a 0x-prefixed 20-byte address`);
  }
  const lower = value.toLowerCase();
  if (value !== lower && value !== `0x${value.slice(2).toUpperCase()}` && checksumAddress(lower) !== value) {
    throw new TypeError(`${label} has an invalid EIP-55 checksum`);
  }
  return lower;
}
function accountBytes(value, label = "account") {
  const bytes2 = import_buffer.Buffer.from(parseAddress(value, label).slice(2), "hex");
  if (bytes2.every((byte) => byte === 0)) throw new TypeError(`${label} must be nonzero`);
  if (isProtocolAddress(bytes2)) throw new TypeError(`${label} is a protocol-owned address`);
  return bytes2;
}
function addressBytes(value, label = "address") {
  return import_buffer.Buffer.from(parseAddress(value, label).slice(2), "hex");
}
function addressFromBytes(bytes2) {
  if (bytes2.length !== ADDRESS_BYTES) throw new TypeError("Expected 20 address bytes");
  return `0x${import_buffer.Buffer.from(bytes2).toString("hex")}`;
}
function checksumAddress(value) {
  const lower = parseLowercase(value);
  const hash = keccak(import_buffer.Buffer.from(lower, "ascii")).toString("hex");
  let out = "0x";
  for (let i = 0; i < 40; i += 1) {
    const c = lower[i];
    out += parseInt(hash[i], 16) >= 8 ? c.toUpperCase() : c;
  }
  return out;
}
function parseLowercase(value) {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value)) throw new TypeError("Expected a 20-byte address");
  return value.slice(2).toLowerCase();
}
function ed25519Address(publicKey) {
  if (publicKey.length !== 32) throw new TypeError("Expected a 32-byte Ed25519 public key");
  return addressFromBytes(keccak(import_buffer.Buffer.from("Hydoria/ed25519-account/v1", "ascii"), publicKey).subarray(12));
}
function fnDsa512Address(publicKey) {
  if (publicKey.length !== 897) throw new TypeError("Expected an 897-byte FN-DSA-512 public key");
  return addressFromBytes(keccak(import_buffer.Buffer.from("Hydoria/fndsa512-account/v1", "ascii"), publicKey).subarray(12));
}
function mlDsa65Address(publicKey) {
  if (publicKey.length !== 1952) throw new TypeError("Expected a 1952-byte ML-DSA-65 public key");
  return addressFromBytes(keccak(import_buffer.Buffer.from("Hydoria/mldsa65-account/v1", "ascii"), publicKey).subarray(12));
}
var MAX_SUBACCOUNTS_V1 = 32;
function subAccountAddressV1(master, index) {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_SUBACCOUNTS_V1) throw new TypeError(`Sub-account index must be 0..${MAX_SUBACCOUNTS_V1 - 1}`);
  return addressFromBytes(keccak(import_buffer.Buffer.from("Hydoria/subaccount/v1\0", "latin1"), accountBytes(master, "master"), import_buffer.Buffer.from([index])).subarray(12));
}
function accountOwnerV1(account, subAccount) {
  const own = parseAddress(account, "account");
  if (subAccount === void 0) return own;
  if (subAccountAddressV1(subAccount.master, subAccount.index) !== own) throw new TypeError("The account is not that master's sub-account");
  return parseAddress(subAccount.master, "master");
}
function walletAddress(publicKey) {
  if (publicKey.length !== 33 && publicKey.length !== 65) throw new TypeError("Expected a secp256k1 public key");
  const point = secp256k1.Point.fromBytes(publicKey).toBytes(false);
  return addressFromBytes(keccak(point.subarray(1)).subarray(12));
}
var PROTOCOL_ADDRESSES = Object.freeze({
  hydoCoreTransfer: "0xabfc0195fdc60c91e008278708f717e6b5803afc",
  peerRead: "0xabfc02acf9673593023244692218535860b7c3f8",
  systemCustody: "0xab8364649f8c9f84b83aecf8ea6659b451e97512"
});
function isProtocolAddress(address) {
  const hex = typeof address === "string" ? parseAddress(address) : addressFromBytes(address);
  return hex === PROTOCOL_ADDRESSES.hydoCoreTransfer || hex === PROTOCOL_ADDRESSES.peerRead || hex === PROTOCOL_ADDRESSES.systemCustody;
}

// src/signing.ts
var import_buffer6 = __toESM(require_buffer(), 1);

// src/codec/codec.ts
var import_buffer3 = __toESM(require_buffer(), 1);

// src/crypto.ts
var import_buffer2 = __toESM(require_buffer(), 1);

// node_modules/@noble/curves/abstract/edwards.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var _0n7 = /* @__PURE__ */ BigInt(0);
var _1n6 = /* @__PURE__ */ BigInt(1);
var _2n5 = /* @__PURE__ */ BigInt(2);
var _4n4 = /* @__PURE__ */ BigInt(4);
var _8n2 = /* @__PURE__ */ BigInt(8);
function isEdValidXY(Fp2, CURVE, x, y) {
  const x2 = Fp2.sqr(x);
  const y2 = Fp2.sqr(y);
  const left = Fp2.add(Fp2.mul(CURVE.a, x2), y2);
  const right = Fp2.add(Fp2.ONE, Fp2.mul(CURVE.d, Fp2.mul(x2, y2)));
  return Fp2.eql(left, right);
}
function edwards(params, extraOpts = {}) {
  validateObject(extraOpts, {}, {}, "extraOpts");
  const opts = extraOpts;
  const validated = createCurveFields("edwards", params, opts, opts.FpFnLE);
  const { Fp: Fp2, Fn } = validated;
  let CURVE = validated.CURVE;
  const { h: cofactor } = CURVE;
  if (FpLegendre(Fp2, CURVE.a) !== 1)
    throw new Error("edwards: CURVE.a must be a square in Fp for complete addition formulas");
  if (FpLegendre(Fp2, CURVE.d) !== -1)
    throw new Error("edwards: CURVE.d must be a non-square in Fp for complete addition formulas");
  validateObject(opts, {}, { uvRatio: "function", randomBytes: "function" });
  const randomBytes4 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const MASK = _2n5 << BigInt(Fp2.BYTES * 8) - _1n6;
  function isOdd(n) {
    if (!Fp2.isOdd)
      throw new Error("Field does not have .isOdd()");
    return Fp2.isOdd(n);
  }
  const uvRatio2 = opts.uvRatio === void 0 ? (u3, v) => {
    try {
      return { isValid: true, value: Fp2.sqrt(Fp2.div(u3, v)) };
    } catch (e) {
      return { isValid: false, value: _0n7 };
    }
  } : opts.uvRatio;
  if (!isEdValidXY(Fp2, CURVE, CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const mulA = Fp2.eql(CURVE.a, Fp2.neg(Fp2.ONE)) ? (x) => Fp2.neg(x) : Fp2.eql(CURVE.a, Fp2.ONE) ? (x) => x : (x) => Fp2.mul(CURVE.a, x);
  function acoord(title, n, banZero = false) {
    const min = banZero ? _1n6 : _0n7;
    aInRange("coordinate " + title, n, min, MASK);
    return n;
  }
  function aedpoint(other) {
    if (!(other instanceof Point))
      throw new Error("EdwardsPoint expected");
  }
  class Point {
    static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp2.ONE, Fp2.mul(CURVE.Gx, CURVE.Gy));
    static ZERO = new Point(Fp2.ZERO, Fp2.ONE, Fp2.ONE, Fp2.ZERO);
    static Fp = Fp2;
    static Fn = Fn;
    X;
    Y;
    Z;
    T;
    constructor(X, Y, Z, T) {
      this.X = acoord("x", X);
      this.Y = acoord("y", Y);
      this.Z = acoord("z", Z, true);
      this.T = acoord("t", T);
      Object.freeze(this);
    }
    static CURVE() {
      return CURVE;
    }
    /**
     * Create one extended Edwards point from affine coordinates.
     * Does NOT validate that the point is on-curve or torsion-free.
     * Use `.assertValidity()` on adversarial inputs.
     */
    static fromAffine(p) {
      if (p instanceof Point)
        throw new Error("extended point not allowed");
      const { x, y } = p || {};
      acoord("x", x);
      acoord("y", y);
      return new Point(x, y, Fp2.ONE, Fp2.mul(x, y));
    }
    // Uses algo from RFC8032 5.1.3.
    static fromBytes(bytes2, zip215 = false) {
      const len = Fp2.BYTES;
      const { a, d } = CURVE;
      bytes2 = copyBytes(abytes2(bytes2, len, "point"));
      abool2(zip215, "zip215");
      const normed = copyBytes(bytes2);
      const lastByte = bytes2[len - 1];
      normed[len - 1] = lastByte & ~128;
      const y = bytesToNumberLE(normed);
      const max = zip215 ? MASK : Fp2.ORDER;
      aInRange("point.y", y, _0n7, max);
      const y2 = Fp2.sqr(y);
      const u3 = Fp2.sub(y2, Fp2.ONE);
      const v = Fp2.sub(Fp2.mulN(d, y2), a);
      let { isValid, value: x } = uvRatio2(u3, v);
      if (!isValid)
        throw new Error("bad point: invalid y coordinate");
      const isXOdd = isOdd(x);
      const isLastByteOdd = (lastByte & 128) !== 0;
      if (!zip215 && Fp2.is0(x) && isLastByteOdd)
        throw new Error("bad point: x=0 and x_0=1");
      if (isLastByteOdd !== isXOdd)
        x = Fp2.neg(x);
      return Point.fromAffine({ x, y });
    }
    static fromHex(hex, zip215 = false) {
      return Point.fromBytes(hexToBytes2(hex), zip215);
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    precompute(windowSize = 6, isLazy = true) {
      wnaf.setWindowSize(this, windowSize);
      if (!isLazy)
        this.multiply(_2n5);
      return this;
    }
    // Useful in fromAffine() - not for fromBytes(), which always created valid points.
    assertValidity() {
      const p = this;
      const { a, d } = CURVE;
      if (p.is0())
        throw new Error("bad point: ZERO");
      const { X, Y, Z, T } = p;
      const X2 = Fp2.sqr(X);
      const Y2 = Fp2.sqr(Y);
      const Z2 = Fp2.sqr(Z);
      const Z4 = Fp2.sqr(Z2);
      const aX2 = Fp2.mul(X2, a);
      const left = Fp2.mul(Fp2.add(aX2, Y2), Z2);
      const right = Fp2.add(Z4, Fp2.mul(d, Fp2.mul(X2, Y2)));
      if (!Fp2.eql(left, right))
        throw new Error("bad point: equation left != right (1)");
      const XY = Fp2.mul(X, Y);
      const ZT = Fp2.mul(Z, T);
      if (!Fp2.eql(XY, ZT))
        throw new Error("bad point: equation left != right (2)");
    }
    // Compare one point to another.
    equals(other) {
      aedpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const X1Z2 = Fp2.mul(X1, Z2);
      const X2Z1 = Fp2.mul(X2, Z1);
      const Y1Z2 = Fp2.mul(Y1, Z2);
      const Y2Z1 = Fp2.mul(Y2, Z1);
      return Fp2.eql(X1Z2, X2Z1) && Fp2.eql(Y1Z2, Y2Z1);
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    negate() {
      return new Point(Fp2.neg(this.X), this.Y, this.Z, Fp2.neg(this.T));
    }
    // Fast algo for doubling Extended Point.
    // https://hyperelliptic.org/EFD/g1p/auto-twisted-extended.html#doubling-dbl-2008-hwcd
    // Cost: 4M + 4S + 1*a + 6add + 1*2.
    double() {
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const A = Fp2.sqr(X1);
      const B2 = Fp2.sqr(Y1);
      const C = Fp2.mul(Fp2.sqr(Z1), _2n5);
      const D2 = mulA(A);
      const x1y1 = Fp2.addN(X1, Y1);
      const E = Fp2.sub(Fp2.subN(Fp2.sqr(x1y1), A), B2);
      const G = Fp2.addN(D2, B2);
      const F2 = Fp2.subN(G, C);
      const H = Fp2.subN(D2, B2);
      const X3 = Fp2.mul(E, F2);
      const Y3 = Fp2.mul(G, H);
      const T3 = Fp2.mul(E, H);
      const Z3 = Fp2.mul(F2, G);
      return new Point(X3, Y3, Z3, T3);
    }
    // Fast algo for adding 2 Extended Points.
    // https://hyperelliptic.org/EFD/g1p/auto-twisted-extended.html#addition-add-2008-hwcd
    // Cost: 9M + 1*a + 1*d + 7add.
    add(other) {
      aedpoint(other);
      const { d } = CURVE;
      const { X: X1, Y: Y1, Z: Z1, T: T1 } = this;
      const { X: X2, Y: Y2, Z: Z2, T: T2 } = other;
      const A = Fp2.mul(X1, X2);
      const B2 = Fp2.mul(Y1, Y2);
      const C = Fp2.mul(Fp2.mulN(T1, d), T2);
      const D2 = Fp2.mul(Z1, Z2);
      const E = Fp2.sub(Fp2.subN(Fp2.mulN(Fp2.addN(X1, Y1), Fp2.addN(X2, Y2)), A), B2);
      const F2 = Fp2.subN(D2, C);
      const G = Fp2.addN(D2, C);
      const H = Fp2.sub(B2, mulA(A));
      const X3 = Fp2.mul(E, F2);
      const Y3 = Fp2.mul(G, H);
      const T3 = Fp2.mul(E, H);
      const Z3 = Fp2.mul(F2, G);
      return new Point(X3, Y3, Z3, T3);
    }
    subtract(other) {
      aedpoint(other);
      return this.add(other.negate());
    }
    // Constant-time multiplication.
    multiply(scalar) {
      if (!Fn.isValidNot0(scalar))
        throw new RangeError("invalid scalar: expected 1 <= sc < curve.n");
      const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
      return normalize([p, f])[0];
    }
    // Non-constant-time multiplication. Uses double-and-add algorithm.
    // It's faster, but should only be used when you don't care about
    // an exposed private key e.g. sig verification.
    // Keeps the same subgroup-scalar contract: 0 is allowed for public-scalar callers, but
    // n and larger values are rejected instead of being reduced mod n to the identity point.
    multiplyUnsafe(scalar) {
      if (!Fn.isValid(scalar))
        throw new RangeError("invalid scalar: expected 0 <= sc < curve.n");
      if (scalar === _0n7)
        return Point.ZERO;
      if (this.is0() || scalar === _1n6)
        return this;
      return wnaf.mulUnsafe(this, scalar, normalize);
    }
    // Checks if point is of small order.
    // If you add something to small order point, you will have "dirty"
    // point with torsion component.
    // Clears cofactor and checks if the result is 0.
    isSmallOrder() {
      return this.clearCofactor().is0();
    }
    // Multiplies point by curve order and checks if the result is 0.
    // Returns `false` is the point is dirty.
    isTorsionFree() {
      return wnaf.mulUnsafe(this, CURVE.n).is0();
    }
    // Converts Extended point to default (x, y) coordinates.
    // Can accept precomputed Z^-1 - for example, from invertBatch.
    toAffine(invertedZ) {
      const p = this;
      let iz = invertedZ;
      if (iz != null && typeof iz !== "bigint")
        throw new TypeError('"invertedZ" expected bigint, got type=' + typeof iz);
      const { X, Y, Z } = p;
      const is0 = p.is0();
      if (iz == null)
        iz = is0 ? Fp2.create(_8n2) : Fp2.inv(Z);
      const x = Fp2.mul(X, iz);
      const y = Fp2.mul(Y, iz);
      const zz = Fp2.mul(Z, iz);
      if (is0)
        return { x: Fp2.ZERO, y: Fp2.ONE };
      if (!Fp2.eql(zz, Fp2.ONE))
        throw new Error("invZ was invalid");
      return { x, y };
    }
    clearCofactor() {
      if (cofactor === _1n6)
        return this;
      if (cofactor === _2n5)
        return this.double();
      if (cofactor === _4n4)
        return this.double().double();
      if (cofactor === _8n2)
        return this.double().double().double();
      return this.multiplyUnsafe(cofactor);
    }
    toBytes() {
      const { x, y } = this.toAffine();
      const bytes2 = Fp2.toBytes(y);
      bytes2[bytes2.length - 1] |= isOdd(x) ? 128 : 0;
      return bytes2;
    }
    toHex() {
      return bytesToHex2(this.toBytes());
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
  }
  const normalize = (points) => normalizeZ(Point, points);
  const wnaf = new ScalarMultiplier(Point, randomBytes4);
  if (wnaf.bits >= 6)
    Point.BASE.precompute(6);
  Object.freeze(Point.prototype);
  Object.freeze(Point);
  return Point;
}
function eddsa(Point, cHash, eddsaOpts = {}) {
  validatePointCons(Point);
  if (typeof cHash !== "function")
    throw new Error('"hash" function param is required');
  const hash = cHash;
  const opts = eddsaOpts;
  validateObject(opts, {}, {
    adjustScalarBytes: "function",
    randomBytes: "function",
    domain: "function",
    prehash: "function",
    zip215: "boolean",
    mapToCurve: "function",
    toMontgomery: "function",
    toMontgomerySecret: "function"
  });
  const { prehash } = opts;
  const { BASE, Fp: Fp2, Fn } = Point;
  const outputLen = hash.outputLen;
  const expectedLen = 2 * Fp2.BYTES;
  if (outputLen !== void 0) {
    asafenumber(outputLen, "hash.outputLen");
    if (outputLen !== expectedLen)
      throw new Error(`hash.outputLen must be ${expectedLen}, got ${outputLen}`);
  }
  const randomBytes4 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const toMontgomery2 = opts.toMontgomery;
  const toMontgomerySecret2 = opts.toMontgomerySecret;
  const adjustScalarBytes2 = opts.adjustScalarBytes === void 0 ? (bytes2) => bytes2 : opts.adjustScalarBytes;
  const domain = opts.domain === void 0 ? (data, ctx, phflag) => {
    abool2(phflag, "phflag");
    if (ctx.length || phflag)
      throw new Error("Contexts/pre-hash are not supported");
    return data;
  } : opts.domain;
  function modN_LE(hash2) {
    return Fn.create(bytesToNumberLE(hash2));
  }
  function getPrivateScalar(key) {
    const len = lengths.secretKey;
    abytes2(key, lengths.secretKey, "secretKey");
    const hashed = abytes2(hash(key), 2 * len, "hashedSecretKey");
    const head = adjustScalarBytes2(hashed.slice(0, len));
    const prefix = hashed.slice(len, 2 * len);
    const scalar = modN_LE(head);
    return { head, prefix, scalar };
  }
  function getExtendedPublicKey(secretKey) {
    const { head, prefix, scalar } = getPrivateScalar(secretKey);
    const point = BASE.multiply(scalar);
    const pointBytes = point.toBytes();
    return { head, prefix, scalar, point, pointBytes };
  }
  function getPublicKey(secretKey) {
    return getExtendedPublicKey(secretKey).pointBytes;
  }
  function hashDomainToScalar(context = Uint8Array.of(), ...msgs) {
    const msg = concatBytes2(...msgs);
    return modN_LE(hash(domain(msg, abytes2(context, void 0, "context"), !!prehash)));
  }
  function sign(msg, secretKey, options = {}) {
    validateObject(options, {}, {}, "options");
    msg = copyBytes(abytes2(msg, void 0, "message"));
    if (prehash)
      msg = prehash(msg);
    const { prefix, scalar, pointBytes } = getExtendedPublicKey(secretKey);
    const r = hashDomainToScalar(options.context, prefix, msg);
    const R = BASE.multiply(r).toBytes();
    const k = hashDomainToScalar(options.context, R, pointBytes, msg);
    const s = Fn.create(r + k * scalar);
    if (!Fn.isValid(s))
      throw new Error("sign failed: invalid s");
    const rs = concatBytes2(R, Fn.toBytes(s));
    return abytes2(rs, lengths.signature, "result");
  }
  const verifyOpts = {
    zip215: opts.zip215
  };
  function verify(sig, msg, publicKey, options = verifyOpts) {
    validateObject(options);
    const { context } = options;
    const zip215 = options.zip215 === void 0 ? !!verifyOpts.zip215 : options.zip215;
    const len = lengths.signature;
    sig = abytes2(sig, len, "signature");
    msg = abytes2(msg, void 0, "message");
    publicKey = abytes2(publicKey, lengths.publicKey, "publicKey");
    if (zip215 !== void 0)
      abool2(zip215, "zip215");
    if (prehash)
      msg = prehash(msg);
    const mid = len / 2;
    const r = sig.subarray(0, mid);
    const s = bytesToNumberLE(sig.subarray(mid, len));
    let A, R, SB;
    try {
      A = Point.fromBytes(publicKey, zip215);
      R = Point.fromBytes(r, zip215);
      SB = BASE.multiplyUnsafe(s);
    } catch (error) {
      return false;
    }
    if (!zip215 && A.isSmallOrder())
      return false;
    const k = hashDomainToScalar(context, r, publicKey, msg);
    const RkA = R.add(A.multiplyUnsafe(k));
    return RkA.subtract(SB).clearCofactor().is0();
  }
  const _size = Fp2.BYTES;
  const lengths = {
    secretKey: _size,
    publicKey: _size,
    signature: 2 * _size,
    seed: _size
  };
  function randomSecretKey(seed) {
    seed = seed === void 0 ? randomBytes4(lengths.seed) : seed;
    return abytes2(seed, lengths.seed, "seed");
  }
  function isValidSecretKey(key) {
    return isBytes2(key) && key.length === lengths.secretKey;
  }
  function isValidPublicKey(key, zip215) {
    try {
      return !!Point.fromBytes(key, zip215 === void 0 ? verifyOpts.zip215 : zip215);
    } catch (error) {
      return false;
    }
  }
  const utils = {
    getExtendedPublicKey,
    randomSecretKey,
    isValidSecretKey,
    isValidPublicKey,
    /** Converts an Edwards public key to a companion Montgomery public key. */
    toMontgomery(publicKey) {
      if (toMontgomery2 === void 0)
        throw new Error("Montgomery conversion is not supported for this curve");
      return toMontgomery2(Point.fromBytes(publicKey));
    },
    toMontgomerySecret(secretKey) {
      if (toMontgomerySecret2 === void 0)
        throw new Error("Montgomery conversion is not supported for this curve");
      return toMontgomerySecret2(secretKey);
    }
  };
  Object.freeze(lengths);
  Object.freeze(utils);
  return Object.freeze({
    keygen: createKeygen(randomSecretKey, getPublicKey),
    getPublicKey,
    sign,
    verify,
    utils,
    Point,
    lengths
  });
}

// node_modules/@noble/curves/ed25519.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var _1n7 = /* @__PURE__ */ BigInt(1);
var _2n6 = /* @__PURE__ */ BigInt(2);
var _5n2 = /* @__PURE__ */ BigInt(5);
var _8n3 = /* @__PURE__ */ BigInt(8);
var ed25519_CURVE_p = /* @__PURE__ */ BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed");
var ed25519_CURVE = /* @__PURE__ */ (() => ({
  p: ed25519_CURVE_p,
  n: BigInt("0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed"),
  h: _8n3,
  a: BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffec"),
  d: BigInt("0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3"),
  Gx: BigInt("0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51a"),
  Gy: BigInt("0x6666666666666666666666666666666666666666666666666666666666666658")
}))();
function ed25519_pow_2_252_3(x) {
  const _10n = BigInt(10), _20n = BigInt(20), _40n = BigInt(40), _80n = BigInt(80);
  const P = ed25519_CURVE_p;
  const x2 = x * x % P;
  const b2 = x2 * x % P;
  const b4 = pow2(b2, _2n6, P) * b2 % P;
  const b5 = pow2(b4, _1n7, P) * x % P;
  const b10 = pow2(b5, _5n2, P) * b5 % P;
  const b20 = pow2(b10, _10n, P) * b10 % P;
  const b40 = pow2(b20, _20n, P) * b20 % P;
  const b80 = pow2(b40, _40n, P) * b40 % P;
  const b160 = pow2(b80, _80n, P) * b80 % P;
  const b240 = pow2(b160, _80n, P) * b80 % P;
  const b250 = pow2(b240, _10n, P) * b10 % P;
  const pow_p_5_8 = pow2(b250, _2n6, P) * x % P;
  return { pow_p_5_8, b2 };
}
function adjustScalarBytes(bytes2) {
  bytes2[0] &= 248;
  bytes2[31] &= 127;
  bytes2[31] |= 64;
  return bytes2;
}
var ED25519_SQRT_M1 = /* @__PURE__ */ BigInt("19681161376707505956807079304988542015446066515923890162744021073123829784752");
function uvRatio(u3, v) {
  const P = ed25519_CURVE_p;
  const v3 = mod(v * v * v, P);
  const v7 = mod(v3 * v3 * v, P);
  const pow3 = ed25519_pow_2_252_3(u3 * v7).pow_p_5_8;
  let x = mod(u3 * v3 * pow3, P);
  const vx2 = mod(v * x * x, P);
  const root1 = x;
  const root2 = mod(x * ED25519_SQRT_M1, P);
  const useRoot1 = vx2 === u3;
  const useRoot2 = vx2 === mod(-u3, P);
  const noRoot = vx2 === mod(-u3 * ED25519_SQRT_M1, P);
  if (useRoot1)
    x = root1;
  if (useRoot2 || noRoot)
    x = root2;
  if (isNegativeLE(x, P))
    x = mod(-x, P);
  return { isValid: useRoot1 || useRoot2, value: x };
}
var ed25519_Point = /* @__PURE__ */ edwards(ed25519_CURVE, { uvRatio });
var Fp = /* @__PURE__ */ (() => ed25519_Point.Fp)();
function toMontgomery(point) {
  const { y } = point;
  return Fp.toBytes(Fp.div(_1n7 + y, _1n7 - y));
}
function toMontgomerySecret(secretKey) {
  const size = ed25519_Point.Fp.BYTES;
  abytes(secretKey, size);
  return adjustScalarBytes(sha512(secretKey.subarray(0, size))).subarray(0, size);
}
function ed(opts) {
  return eddsa(ed25519_Point, sha512, Object.assign({ adjustScalarBytes, toMontgomery, toMontgomerySecret, zip215: true }, opts));
}
var ed25519 = /* @__PURE__ */ ed({});

// src/crypto-ed25519-browser.ts
function verifyEquation(message, publicKey, signature) {
  if (!ed25519.verify(signature, message, publicKey, { zip215: false })) return false;
  const r = ed25519.Point.fromBytes(signature.subarray(0, 32));
  return !r.isSmallOrder() && r.isTorsionFree();
}

// src/crypto.ts
var verifiedProofs = /* @__PURE__ */ new Map();
var verifiedPublicKeys = /* @__PURE__ */ new Map();
var VERIFIED_PUBLIC_KEY_CAPACITY = 2048;
function sha256Bytes(...parts) {
  const hash = sha256.create();
  for (const part of parts) hash.update(part);
  return import_buffer2.Buffer.from(hash.digest());
}
function verifyEd25519(message, publicKey, signature) {
  if (publicKey.length !== 32 || signature.length !== 64) return false;
  const key = sha256Bytes(publicKey, signature, message).toString("hex");
  if (verifiedProofs.delete(key)) {
    verifiedProofs.set(key, true);
    return true;
  }
  try {
    const publicHex = import_buffer2.Buffer.from(publicKey).toString("hex");
    if (!verifiedPublicKeys.delete(publicHex)) {
      const point = ed25519.Point.fromBytes(publicKey);
      if (point.isSmallOrder() || !point.isTorsionFree()) return false;
      if (verifiedPublicKeys.size === VERIFIED_PUBLIC_KEY_CAPACITY) verifiedPublicKeys.delete(verifiedPublicKeys.keys().next().value);
    }
    verifiedPublicKeys.set(publicHex, true);
    if (!verifyEquation(message, publicKey, signature)) return false;
    if (verifiedProofs.size === 256) verifiedProofs.delete(verifiedProofs.keys().next().value);
    verifiedProofs.set(key, true);
    return true;
  } catch {
    return false;
  }
}

// src/codec/codec.ts
var FRAME_V2_FORMAT = import_buffer3.Buffer.from("843f36b2b881ab3a", "hex");
var FRAME_V2_ENVELOPE_SCHEMA = 1;
var FRAME_V2_FLAGS = 0;
var NATIVE_INTENT_SCHEMA_V2 = 4;
var MAX_NATIVE_INTENT_BYTES_V2 = 2108197;
var MAX_NATIVE_MODULE_BATCH_PAYLOAD_BYTES_V2 = 2100005;
var MAX_NATIVE_CONTROL_PAYLOAD_BYTES_V2 = 64 * 1024;
function controlPayloadLimit(kind, version) {
  return kind === NATIVE_CONTROL_KINDS_V2.setMultisig && version === 2 ? 13 + 2 + MAX_MULTISIG_MEMBERS_V1 * (20 + 1 + KEY_SCHEMES_V1.mldsa65.publicKeyBytes + KEY_SCHEMES_V1.mldsa65.signatureBytes) : MAX_NATIVE_CONTROL_PAYLOAD_BYTES_V2;
}
function unsignedBigEndianV1(value, width) {
  if (typeof value !== "bigint" || !Number.isInteger(width) || width <= 0 || value < 0n || value >= 1n << BigInt(8 * width)) {
    throw new TypeError(`Expected unsigned ${width * 8}-bit bigint`);
  }
  const bytes2 = import_buffer3.Buffer.alloc(width);
  let remaining = value;
  for (let index = width - 1; index >= 0; index -= 1) {
    bytes2[index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  return bytes2;
}
function unsignedLeb128V1(value, width) {
  if (typeof value !== "bigint" || !Number.isInteger(width) || width <= 0 || width > 128 || value < 0n || value >= 1n << BigInt(width)) {
    throw new TypeError(`Expected unsigned ${width}-bit bigint`);
  }
  const bytes2 = [];
  let remaining = value;
  do {
    let byte = Number(remaining & 0x7fn);
    remaining >>= 7n;
    if (remaining !== 0n) byte |= 128;
    bytes2.push(byte);
  } while (remaining !== 0n);
  return import_buffer3.Buffer.from(bytes2);
}
var KEY_SCHEMES_V1 = {
  secp256k1: { byte: 1, publicKeyBytes: 33, signatureBytes: 64 },
  ed25519: { byte: 2, publicKeyBytes: 32, signatureBytes: 64 },
  mldsa65: { byte: 3, publicKeyBytes: 1952, signatureBytes: 3309 },
  fndsa512: { byte: 4, publicKeyBytes: 897, signatureBytes: 666 }
};
function keySchemeV1(scheme, label) {
  if (!Object.hasOwn(KEY_SCHEMES_V1, scheme)) throw new TypeError(`${label} names no key scheme`);
  return KEY_SCHEMES_V1[scheme];
}
function encodeSchemeKeyV1(value, label) {
  const scheme = keySchemeV1(value.scheme, label);
  return import_buffer3.Buffer.concat([import_buffer3.Buffer.from([scheme.byte]), fixedHexV1(value.key, scheme.publicKeyBytes, label)]);
}
function decodeSchemeKeyV1(bytes2, label) {
  for (const [scheme, { byte, publicKeyBytes }] of Object.entries(KEY_SCHEMES_V1))
    if (bytes2[0] === byte && bytes2.length === 1 + publicKeyBytes)
      return { scheme, key: import_buffer3.Buffer.from(bytes2.subarray(1)).toString("hex") };
  throw new TypeError(`${label} is not a key of a known scheme`);
}
function schemeKeyIdV1(key) {
  return sha256Bytes(import_buffer3.Buffer.from("Hydoria/key-id/v1\0"), encodeSchemeKeyV1(key, "key")).toString("hex");
}
function encodeSchemeSignatureV1(value, label) {
  const scheme = keySchemeV1(value.scheme, label);
  return import_buffer3.Buffer.concat([import_buffer3.Buffer.from([scheme.byte]), fixedHexV1(value.signature, scheme.signatureBytes, label)]);
}
function fixedHexV1(value, length, label, nonzero2 = false) {
  if (typeof value !== "string" || value.length !== length * 2 || !/^[0-9a-fA-F]+$/.test(value)) {
    throw new TypeError(`${label} must be ${length}-byte hex without prefix`);
  }
  const bytes2 = import_buffer3.Buffer.from(value, "hex");
  if (nonzero2 && bytes2.every((byte) => byte === 0)) {
    throw new TypeError(`${label} must be nonzero`);
  }
  return bytes2;
}
function sha256DomainV1(domain, bytes2) {
  return sha256Bytes(import_buffer3.Buffer.from(domain, "utf8"), bytes2);
}
function canonicalFrameV2(tag, schema, payload2, maximumPayloadBytes) {
  if (!/^[A-Z0-9]{4}$/.test(tag)) {
    throw new TypeError("Canonical frame tag must be four uppercase ASCII bytes");
  }
  if (!Number.isInteger(schema) || schema <= 0 || schema > 65535) {
    throw new TypeError("Canonical frame schema must be a nonzero u16");
  }
  if (!Number.isSafeInteger(maximumPayloadBytes) || maximumPayloadBytes <= 0 || payload2.byteLength > maximumPayloadBytes || payload2.byteLength > 4294967295) {
    throw new TypeError("Canonical frame payload exceeds its registered bound");
  }
  return import_buffer3.Buffer.concat([
    FRAME_V2_FORMAT,
    import_buffer3.Buffer.from([FRAME_V2_ENVELOPE_SCHEMA, FRAME_V2_FLAGS]),
    import_buffer3.Buffer.from(tag, "ascii"),
    unsignedBigEndianV1(BigInt(schema), 2),
    unsignedBigEndianV1(BigInt(payload2.byteLength), 4),
    payload2
  ]);
}
function encodeIntentPreconditionsV2(value) {
  const notBefore = value?.notBeforeHeight;
  const last = value?.lastHeight;
  if (notBefore !== void 0 && last !== void 0 && notBefore > last) {
    throw new TypeError("Invalid precondition window");
  }
  return import_buffer3.Buffer.concat([
    import_buffer3.Buffer.from([(value?.expectedStateRoot === void 0 ? 0 : 1) | (value?.gas === void 0 ? 0 : 2)]),
    ...value?.expectedStateRoot === void 0 ? [] : [fixedHexV1(value.expectedStateRoot, 32, "expectedStateRoot")],
    optionalU64BigEndianV1(notBefore),
    optionalU64BigEndianV1(last),
    ...value?.gas === void 0 ? [] : [encodeNativeGasBudgetV1(value.gas)]
  ]);
}
function encodeNativeGasBudgetV1(value) {
  if (value.policyRevision <= 0n || value.maximumUnits <= 0n) throw new TypeError("Invalid Native gas budget");
  return import_buffer3.Buffer.concat([unsignedBigEndianV1(value.policyRevision, 8), unsignedBigEndianV1(value.maximumUnits, 8)]);
}
function nativeExecutionTagV1(execution2) {
  switch (execution2) {
    case "single":
      return 1;
    case "atomic-batch":
      return 2;
    case "ordered-batch":
      return 4;
    default:
      throw new TypeError("Unknown Native execution kind");
  }
}
function decodeNativeExecutionKindV1(tag) {
  switch (tag) {
    case 1:
      return "single";
    case 2:
      return "atomic-batch";
    case 4:
      return "ordered-batch";
    default:
      throw new TypeError("Unknown Native execution tag");
  }
}
function validateNativeExecutionCountV1(execution2, count2) {
  nativeExecutionTagV1(execution2);
  if (!Number.isInteger(count2) || (execution2 === "single" ? count2 !== 1 : count2 < 2 || count2 > 32)) {
    throw new TypeError("Native execution kind/action count mismatch");
  }
}
function encodeModulePaymentV1(payment) {
  const asset = fixedHexV1(payment.asset, 32, "payment.asset", true);
  if (payment.domain !== "spot" && payment.domain !== "perp" || payment.maximumAmount < 0n) {
    throw new TypeError("Invalid Native module payment allowance");
  }
  return import_buffer3.Buffer.concat([
    import_buffer3.Buffer.from([payment.domain === "spot" ? 1 : 2]),
    asset,
    accountBytes(payment.recipient, "payment.recipient"),
    unsignedBigEndianV1(payment.maximumAmount, 16)
  ]);
}
function encodeNativeModuleBodyV2(canonicalBatch, execution2, preconditions, payment) {
  if (preconditions?.gas !== void 0) throw new TypeError("Application requests do not accept Native gas");
  if (canonicalBatch.byteLength === 0 || canonicalBatch.byteLength > MAX_NATIVE_INTENT_BYTES_V2) {
    throw new TypeError("Invalid canonical module batch length");
  }
  return import_buffer3.Buffer.concat([
    import_buffer3.Buffer.from([payment === void 0 ? 3 : 4, nativeExecutionTagV1(execution2)]),
    ...payment === void 0 ? [] : [encodeModulePaymentV1(payment)],
    encodeIntentPreconditionsV2(preconditions),
    unsignedBigEndianV1(BigInt(canonicalBatch.byteLength), 4),
    canonicalBatch
  ]);
}
var NATIVE_CONTROL_KINDS_V2 = Object.freeze({
  approveAgent: 1,
  revokeAgent: 2,
  revokeAllAgents: 3,
  setMultisig: 4,
  ledgerTransfer: 6,
  fundPosRewardReserve: 8,
  hydoDomainTransfer: 9,
  createSpotMarket: 10,
  posControl: 11,
  governanceControl: 12,
  applicationCall: 13,
  setSubAccount: 14
});
function nativeControlOwnerDomainV2(kind) {
  if (!Object.values(NATIVE_CONTROL_KINDS_V2).includes(kind)) throw new TypeError("Unknown Native control kind");
  if (kind >= 6 && kind <= 10) return 5;
  if (kind === 11) return 6;
  if (kind === 12) return 7;
  return 3;
}
function nativeControlRevisionedV2(kind) {
  const owner = nativeControlOwnerDomainV2(kind);
  return owner === 5 || owner === 6;
}
function encodeNativeKernelControlBodyV2(control) {
  const owner = nativeControlOwnerDomainV2(control.kind);
  if (control.expectedRevision !== void 0 !== nativeControlRevisionedV2(control.kind)) {
    throw new TypeError("Only Ledger and PoS controls name an expected revision, and they always do");
  }
  if (!Number.isInteger(control.version) || control.version < 1 || control.version > 65535) {
    throw new TypeError("Invalid Native control version");
  }
  if (control.payload.byteLength > controlPayloadLimit(control.kind, control.version)) {
    throw new TypeError("Native control payload exceeds its byte limit");
  }
  return import_buffer3.Buffer.concat([
    import_buffer3.Buffer.from([2]),
    unsignedBigEndianV1(BigInt(owner), 2),
    import_buffer3.Buffer.from([control.kind]),
    unsignedBigEndianV1(BigInt(control.version), 2),
    optionalU64BigEndianV1(control.expectedRevision),
    encodeIntentPreconditionsV2(control.preconditions),
    unsignedBigEndianV1(BigInt(control.payload.byteLength), 4),
    control.payload
  ]);
}
function nextNativeNonceV1(last = 0n, now = BigInt(Date.now())) {
  return now > last ? now : last + 1n;
}
function prepareNativeIntentV2(header2, body) {
  const chainDomain = fixedHexV1(header2.domain?.chainDomain, 32, "chainDomain", true);
  const account = accountBytes(header2.account);
  const signer = accountBytes(header2.signer ?? accountOwnerV1(header2.account, header2.subAccount), "signer");
  if (typeof header2.nonce !== "bigint" || header2.nonce < 0n || header2.nonce >= 1n << 64n) {
    throw new TypeError("nonce must be an unsigned 64-bit bigint");
  }
  const canonical = canonicalFrameV2("NUI6", NATIVE_INTENT_SCHEMA_V2, import_buffer3.Buffer.concat([
    chainDomain,
    account,
    signer,
    unsignedBigEndianV1(header2.nonce, 8),
    body
  ]), MAX_NATIVE_INTENT_BYTES_V2);
  const inspected = inspectNativeIntentBytesV2(canonical);
  const digest = actionDigestV1(header2.domain, {
    account: inspected.account,
    signer: inspected.signer,
    nonce: inspected.nonce,
    module: inspected.module,
    action: inspected.action,
    payload: canonical
  });
  return Object.freeze({
    canonicalIntent: canonical.toString("hex"),
    requestId: inspected.requestId,
    signingDigest: digest.toString("hex"),
    domain: Object.freeze({ evmChainId: header2.domain.evmChainId, chainDomain: chainDomain.toString("hex") }),
    account: inspected.account,
    signer: inspected.signer,
    nonce: inspected.nonce,
    module: inspected.module,
    action: inspected.action
  });
}
function nativeIntentTypedDataV2(prepared) {
  return actionTypedDataV1(prepared.domain, {
    account: prepared.account,
    signer: prepared.signer,
    nonce: prepared.nonce,
    module: prepared.module,
    action: prepared.action,
    payload: import_buffer3.Buffer.from(prepared.canonicalIntent, "hex")
  });
}
function assembleSignedNativeIntentV2(prepared, proof) {
  const intent = import_buffer3.Buffer.from(prepared.canonicalIntent, "hex");
  const inspected = inspectNativeIntentBytesV2(intent);
  const digest = actionDigestV1(prepared.domain, { ...inspected, payload: intent });
  if (inspected.requestId !== prepared.requestId || digest.toString("hex") !== prepared.signingDigest) {
    throw new TypeError("Native signing material does not bind the exact intent");
  }
  const encoded = encodeNativeProofV1(proof, digest, inspected.account, inspected.signer);
  const canonicalFrame = canonicalFrameV2("NUP7", NATIVE_INTENT_SCHEMA_V2, import_buffer3.Buffer.concat([
    unsignedBigEndianV1(BigInt(intent.length), 4),
    intent,
    encoded
  ]), MAX_NATIVE_INTENT_BYTES_V2);
  return Object.freeze({ canonicalFrame: canonicalFrame.toString("hex"), requestId: inspected.requestId });
}
function encodeNativeProofV1(proof, digest, account, signer) {
  if (proof?.kind === "key") {
    if (keyProofSignerV1(proof.proof, digest) !== signer) throw new TypeError("The proof is not the header signer's");
    return import_buffer3.Buffer.concat([import_buffer3.Buffer.from([1]), encodeKeyProofV1(proof.proof)]);
  }
  if (proof?.kind !== "multisig" || !Array.isArray(proof.proofs) || proof.proofs.length === 0 || proof.proofs.length > MAX_MULTISIG_MEMBERS_V1) {
    throw new TypeError(`A multisig proof carries 1 to ${MAX_MULTISIG_MEMBERS_V1} member proofs`);
  }
  if (signer !== account) throw new TypeError("A multisig signs only as its account");
  let previous;
  for (const member of proof.proofs) {
    const address = keyProofSignerV1(member, digest);
    if (previous !== void 0 && previous >= address) throw new TypeError("Multisig proofs must be in ascending signer order");
    previous = address;
  }
  return import_buffer3.Buffer.concat([import_buffer3.Buffer.from([2, proof.proofs.length]), ...proof.proofs.map(encodeKeyProofV1)]);
}
function prepareNativeControlV2(header2, control) {
  return prepareNativeIntentV2(header2, encodeNativeKernelControlBodyV2({
    ...control,
    ...header2.preconditions === void 0 ? {} : { preconditions: header2.preconditions }
  }));
}
function nativeLegIdV3(requestId, ordinal) {
  if (!Number.isInteger(ordinal) || ordinal < 0 || ordinal > 255) throw new TypeError("Invalid leg ordinal");
  return sha256DomainV1("G6/leg/v3\0", import_buffer3.Buffer.concat([
    fixedHexV1(requestId, 32, "requestId"),
    import_buffer3.Buffer.from([ordinal])
  ])).toString("hex");
}
function inspectNativeIntentV2(canonicalIntent, maximumFrameBytes) {
  return inspectNativeIntentBytesV2(boundedHex(canonicalIntent, maximumFrameBytes));
}
function inspectSignedNativeIntentV2(canonicalFrame, maximumFrameBytes, domain) {
  const frame = boundedHex(canonicalFrame, maximumFrameBytes);
  const signed = new ExactNativeReaderV3(exactFramePayloadV3(frame, "NUP7", NATIVE_INTENT_SCHEMA_V2, MAX_NATIVE_INTENT_BYTES_V2));
  const intent = signed.lengthPrefixed(MAX_NATIVE_INTENT_BYTES_V2);
  const inspected = inspectNativeIntentBytesV2(intent);
  const proofs = [];
  const kind = signed.u8();
  const count2 = kind === 1 ? 1 : kind === 2 ? signed.u8() : -1;
  if (count2 < 1 || count2 > MAX_MULTISIG_MEMBERS_V1) throw new TypeError("Invalid Native proof");
  for (let i = 0; i < count2; i += 1) {
    const { proof: proof2, next } = decodeKeyProofV1(signed.bytes, signed.offset);
    signed.offset = next;
    proofs.push(proof2);
  }
  signed.finish();
  const proof = kind === 1 ? Object.freeze({ kind: "key", proof: proofs[0] }) : Object.freeze({ kind: "multisig", proofs: Object.freeze(proofs) });
  if (domain !== void 0) {
    if (fixedHexV1(domain.chainDomain, 32, "chainDomain").toString("hex") !== inspected.chainDomain) {
      throw new TypeError("The request is for another chain");
    }
    encodeNativeProofV1(proof, actionDigestV1(domain, { ...inspected, payload: intent }), inspected.account, inspected.signer);
  }
  return Object.freeze({ ...inspected, canonicalFrame: frame.toString("hex"), proof });
}
function boundedHex(value, maximumBytes2) {
  if (!Number.isSafeInteger(maximumBytes2) || maximumBytes2 <= 0 || typeof value !== "string" || value.length === 0 || value.length / 2 > maximumBytes2 || !/^(?:[0-9a-f]{2})+$/.test(value)) {
    throw new TypeError("Expected bounded lowercase hex without prefix");
  }
  return import_buffer3.Buffer.from(value, "hex");
}
function inspectNativeIntentBytesV2(intent) {
  const request = new ExactNativeReaderV3(exactFramePayloadV3(intent, "NUI6", NATIVE_INTENT_SCHEMA_V2, MAX_NATIVE_INTENT_BYTES_V2));
  const chainDomain = request.take(32);
  const account = request.account();
  const signer = request.address();
  const nonce = request.u64();
  if (chainDomain.every((byte) => byte === 0) || /^0x0{40}$/.test(signer)) throw new TypeError("Invalid Native request identity");
  const bodyTag = request.u8();
  let body;
  let gas;
  let module, action;
  if (bodyTag === 3 || bodyTag === 4) {
    const execution2 = decodeNativeExecutionKindV1(request.u8());
    let payment;
    if (bodyTag === 4) {
      const domain = request.u8();
      if (domain !== 1 && domain !== 2) throw new TypeError("Invalid module payment domain");
      payment = Object.freeze({
        domain: domain === 1 ? "spot" : "perp",
        asset: request.take(32).toString("hex"),
        recipient: request.account(),
        maximumAmount: request.u128()
      });
      encodeModulePaymentV1(payment);
    }
    gas = readIntentPreconditionsV2(request);
    if (gas !== void 0) throw new TypeError("Application requests do not accept Native gas");
    const batch = new ExactNativeReaderV3(exactFramePayloadV3(
      request.lengthPrefixed(MAX_NATIVE_INTENT_BYTES_V2),
      "MCB1",
      2,
      MAX_NATIVE_MODULE_BATCH_PAYLOAD_BYTES_V2
    ));
    const moduleId = batch.u16();
    const moduleVersion = batch.u16();
    if (payment !== void 0 && (payment.domain === "spot" ? moduleId !== 3 : moduleId !== 200)) {
      throw new TypeError("Module payment must use its own funds domain");
    }
    const legCount = batch.u8();
    if (moduleId === 0 || moduleVersion === 0 || legCount === 0 || legCount > 32) {
      throw new TypeError("Invalid Native module batch identity");
    }
    validateNativeExecutionCountV1(execution2, legCount);
    const legs2 = [];
    for (let ordinal = 0; ordinal < legCount; ordinal += 1) {
      const commandClass2 = batch.u8();
      if (commandClass2 < 1 || commandClass2 > 3) throw new TypeError("Invalid Native module command class");
      const leg = batch.lengthPrefixed(65620);
      exactFramePayloadV3(leg, "ACV1", 1, 65600);
      legs2.push(Object.freeze({ classCode: commandClass2, canonicalAction: leg.toString("hex") }));
    }
    batch.finish();
    body = Object.freeze({
      kind: "module",
      ...payment === void 0 ? {} : { payment },
      execution: execution2,
      moduleId,
      moduleVersion,
      legCount,
      legs: Object.freeze(legs2)
    });
    [module, action] = [moduleId, 0];
  } else if (bodyTag === 2) {
    const ownerDomain = request.u16();
    const controlKind = request.u8();
    if (nativeControlOwnerDomainV2(controlKind) !== ownerDomain) throw new TypeError("Native control owner mismatch");
    const controlVersion = request.u16();
    const expectedRevision = readOptionalU64V2(request);
    if (expectedRevision !== void 0 !== nativeControlRevisionedV2(controlKind)) {
      throw new TypeError("Native control revision mismatch");
    }
    gas = readIntentPreconditionsV2(request);
    const payload2 = request.lengthPrefixed(controlPayloadLimit(controlKind, controlVersion), 0);
    body = Object.freeze({
      kind: "kernel-control",
      ownerDomain,
      controlKind,
      controlVersion,
      ...expectedRevision === void 0 ? {} : { expectedRevision },
      payload: payload2.toString("hex")
    });
    [module, action] = [0, controlKind];
  } else {
    throw new TypeError("Unknown Native request body");
  }
  request.finish();
  return Object.freeze({
    canonicalIntent: intent.toString("hex"),
    requestId: sha256DomainV1("G6/request/v3\0", intent).toString("hex"),
    chainDomain: chainDomain.toString("hex"),
    account,
    signer,
    nonce,
    module,
    action,
    ...gas === void 0 ? {} : { gas },
    body
  });
}
function readOptionalU64V2(reader3) {
  const tag = reader3.u8();
  if (tag === 0) return void 0;
  if (tag === 1) return reader3.u64();
  throw new TypeError("Invalid Native optional uint64");
}
function readIntentPreconditionsV2(reader3) {
  const flags = reader3.u8();
  if ((flags & ~3) !== 0) throw new TypeError("Invalid Native precondition flags");
  if ((flags & 1) !== 0) reader3.take(32);
  const notBefore = readOptionalU64V2(reader3);
  const last = readOptionalU64V2(reader3);
  if (notBefore !== void 0 && last !== void 0 && notBefore > last) {
    throw new TypeError("Invalid Native precondition window");
  }
  if ((flags & 2) !== 0) {
    const gas = Object.freeze({ policyRevision: reader3.u64(), maximumUnits: reader3.u64() });
    encodeNativeGasBudgetV1(gas);
    return gas;
  }
  return void 0;
}
function exactFramePayloadV3(frame, tag, schema, maximumPayloadBytes) {
  if (frame.length < 20 || !frame.subarray(0, 8).equals(FRAME_V2_FORMAT) || frame[8] !== FRAME_V2_ENVELOPE_SCHEMA || frame[9] !== FRAME_V2_FLAGS || frame.subarray(10, 14).toString("ascii") !== tag || frame.readUInt16BE(14) !== schema || frame.readUInt32BE(16) !== frame.length - 20 || frame.length - 20 > maximumPayloadBytes) {
    throw new TypeError(`Invalid ${tag} canonical frame`);
  }
  return frame.subarray(20);
}
var ExactNativeReaderV3 = class {
  bytes;
  offset = 0;
  constructor(bytes2) {
    this.bytes = bytes2;
  }
  take(length) {
    if (!Number.isSafeInteger(length) || length < 0 || this.offset + length > this.bytes.length) {
      throw new TypeError("Native product request is truncated");
    }
    const value = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }
  u8() {
    return this.take(1)[0];
  }
  u16() {
    return this.take(2).readUInt16BE();
  }
  u32() {
    return this.take(4).readUInt32BE();
  }
  u64() {
    return this.take(8).readBigUInt64BE();
  }
  /** An account: a nonzero address. */
  account() {
    const address = this.address();
    if (/^0x0{40}$/.test(address)) throw new TypeError("Zero account");
    return address;
  }
  address() {
    return addressFromBytes(this.take(20));
  }
  /** A key behind its scheme byte, as long as its scheme makes it. */
  schemeKey() {
    const byte = this.bytes[this.offset];
    const entry = Object.entries(KEY_SCHEMES_V1).find(([, scheme]) => scheme.byte === byte);
    if (!entry) throw new TypeError("Unknown key scheme");
    this.offset += 1;
    return { scheme: entry[0], key: this.take(entry[1].publicKeyBytes).toString("hex") };
  }
  u128() {
    const bytes2 = this.take(16);
    let value = 0n;
    for (const byte of bytes2) value = value << 8n | BigInt(byte);
    return value;
  }
  uleb(width) {
    let value = 0n;
    for (let shift = 0; shift < width; shift += 7) {
      const byte = this.u8();
      value |= BigInt(byte & 127) << BigInt(shift);
      if (byte < 128) {
        if (value >= 1n << BigInt(width) || shift > 0 && byte === 0) throw new TypeError("Noncanonical Spot integer");
        return value;
      }
    }
    throw new TypeError("Spot integer overflow");
  }
  lengthPrefixed(maximumBytes2, minimumBytes = 1) {
    const length = this.u32();
    if (length < minimumBytes || length > maximumBytes2) {
      throw new TypeError("Native product request length is out of bounds");
    }
    return this.take(length);
  }
  finish() {
    if (this.offset !== this.bytes.length) {
      throw new TypeError("Native product request contains trailing bytes");
    }
  }
};
function optionalU64BigEndianV1(value) {
  return value === void 0 ? import_buffer3.Buffer.from([0]) : import_buffer3.Buffer.concat([import_buffer3.Buffer.from([1]), unsignedBigEndianV1(value, 8)]);
}

// node_modules/@noble/post-quantum/utils.js
/*! noble-post-quantum - MIT License (c) 2024 Paul Miller (paulmillr.com) */
var abytesDoc = abytes;
var randomBytes3 = randomBytes;
function aarray2(item, title, inner = () => {
}) {
  if (!Array.isArray(item))
    throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
  for (let i = 0; i < item.length; i++)
    inner(item[i], `${title}[${i}]`);
  return item;
}
function aobject3(value, title = "object") {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
  return value;
}
function equalBytes(a, b) {
  a = abytes(a);
  b = abytes(b);
  if (a.length !== b.length)
    return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++)
    diff |= a[i] ^ b[i];
  return diff === 0;
}
function validateOpts(opts) {
  if (isBytes(opts))
    throw new TypeError('"opts" expected object, got Uint8Array');
  aobject3(opts, "opts");
  const proto = Object.getPrototypeOf(opts);
  if (proto !== null && proto !== Object.prototype)
    throw new TypeError('"opts" expected a plain object');
}
var VER_OPT_KEYS = /* @__PURE__ */ Object.freeze([
  "context"
]);
var SIG_OPT_KEYS = /* @__PURE__ */ Object.freeze([
  "context",
  "extraEntropy"
]);
function checkOptKeys(opts, allowed) {
  validateOpts(opts);
  const normalized = Object.assign(/* @__PURE__ */ Object.create(null), opts);
  for (const [k, v] of Object.entries(normalized)) {
    if (v === void 0)
      continue;
    if (!allowed.includes(k))
      throw new TypeError('unexpected option "' + String(k) + '"; expected one of: ' + allowed.join(", "));
  }
  return Object.freeze(normalized);
}
function validateVerOpts(opts, allowed = VER_OPT_KEYS) {
  const normalized = checkOptKeys(opts, allowed);
  if (normalized.context !== void 0)
    abytes(normalized.context, void 0, "opts.context");
  return normalized;
}
function validateSigOpts2(opts, allowed = SIG_OPT_KEYS) {
  const normalized = checkOptKeys(opts, allowed);
  if (normalized.context !== void 0)
    abytes(normalized.context, void 0, "opts.context");
  if (normalized.extraEntropy !== false && normalized.extraEntropy !== void 0)
    abytes(normalized.extraEntropy, void 0, "opts.extraEntropy");
  return normalized;
}
function splitCoder(label, ...lengths) {
  const getLength = (c) => typeof c === "number" ? c : c.bytesLen;
  const bytesLen = lengths.reduce((sum, a) => sum + getLength(a), 0);
  return {
    bytesLen,
    encode: (bufs) => {
      const res = new Uint8Array(bytesLen);
      for (let i = 0, pos = 0; i < lengths.length; i++) {
        const c = lengths[i];
        const l = getLength(c);
        const b = typeof c === "number" ? bufs[i] : c.encode(bufs[i]);
        abytes(b, l, label);
        res.set(b, pos);
        if (typeof c !== "number")
          b.fill(0);
        pos += l;
      }
      return res;
    },
    decode: (buf) => {
      abytes(buf, bytesLen, label);
      const res = [];
      for (const c of lengths) {
        const l = getLength(c);
        const b = buf.subarray(0, l);
        res.push(typeof c === "number" ? b : c.decode(b));
        buf = buf.subarray(l);
      }
      return res;
    }
  };
}
function vecCoder(c, vecLen) {
  const coder = c;
  const bytesLen = vecLen * coder.bytesLen;
  return {
    bytesLen,
    encode: (u3) => {
      const uArr = aarray2(u3, "u");
      if (uArr.length !== vecLen)
        throw new RangeError(`vecCoder.encode: wrong length=${uArr.length}. Expected: ${vecLen}`);
      const res = new Uint8Array(bytesLen);
      for (let i = 0, pos = 0; i < uArr.length; i++) {
        const b = coder.encode(uArr[i]);
        res.set(b, pos);
        b.fill(0);
        pos += b.length;
      }
      return res;
    },
    decode: (a) => {
      abytes(a, bytesLen);
      const r = [];
      for (let i = 0; i < a.length; i += coder.bytesLen)
        r.push(coder.decode(a.subarray(i, i + coder.bytesLen)));
      return r;
    }
  };
}
function cleanBytes(...list) {
  for (const t of list) {
    if (Array.isArray(t))
      for (const b of t)
        b.fill(0);
    else
      t.fill(0);
  }
}
function getMask(bits) {
  anumber(bits, "bits");
  if (bits > 32)
    throw new RangeError('"bits" expected <= 32, got ' + bits);
  return bits === 32 ? 4294967295 : ~(-1 << bits) >>> 0;
}
var EMPTY = /* @__PURE__ */ Uint8Array.of();
function getMessage(msg, ctx = EMPTY) {
  abytes(msg, void 0, "msg");
  abytes(ctx, void 0, "ctx");
  if (ctx.length > 255)
    throw new RangeError("context should be 255 bytes or less");
  return concatBytes(new Uint8Array([0, ctx.length]), ctx, msg);
}
var oidNistP = /* @__PURE__ */ Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2]);
var XOF_OID_OUTPUT_LEN = /* @__PURE__ */ (() => ({
  "060960864801650304020b": 32,
  // id-shake128, SHAKE128(M, 256)
  "060960864801650304020c": 64
  // id-shake256, SHAKE256(M, 512)
}))();
function checkHash(hash, requiredStrength = 0) {
  if (typeof hash !== "function" || typeof hash.create !== "function")
    throw new TypeError('"hash" expected hash function, got type=' + typeof hash);
  ahash(hash);
  anumber(requiredStrength, "requiredStrength");
  const oid = hash.oid;
  abytes(oid, void 0, "hash.oid");
  if (!equalBytes(oid.subarray(0, 10), oidNistP))
    throw new Error('"hash.oid" is invalid: expected NIST hash');
  const xofLen = XOF_OID_OUTPUT_LEN[bytesToHex(oid)];
  if (xofLen !== void 0 && hash.outputLen !== xofLen) {
    throw new Error("Pre-hash XOF output length must be " + xofLen + " bytes for this OID, got: " + hash.outputLen);
  }
  const collisionResistance = hash.outputLen * 8 / 2;
  if (requiredStrength > collisionResistance) {
    throw new Error("Pre-hash security strength too low: " + collisionResistance + ", required: " + requiredStrength);
  }
}
function getMessagePrehash(hash, msg, ctx = EMPTY) {
  checkHash(hash);
  abytes(msg, void 0, "msg");
  abytes(ctx, void 0, "ctx");
  if (ctx.length > 255)
    throw new RangeError("context should be 255 bytes or less");
  const hashed = hash(msg);
  return concatBytes(new Uint8Array([1, ctx.length]), ctx, hash.oid, hashed);
}

// node_modules/@noble/post-quantum/_crystals.js
/*! noble-post-quantum - MIT License (c) 2024 Paul Miller (paulmillr.com) */
var genCrystals = (opts) => {
  const { newPoly: newPoly2, N: N2, Q: Q2, F: F2, ROOT_OF_UNITY: ROOT_OF_UNITY2, brvBits, isKyber } = opts;
  const mod2 = (a, modulo = Q2) => {
    const result = a % modulo | 0;
    return (result >= 0 ? result | 0 : modulo + result | 0) | 0;
  };
  const smod = (a, modulo = Q2) => {
    const r = mod2(a, modulo) | 0;
    return (r > modulo >> 1 ? r - modulo | 0 : r) | 0;
  };
  function getZettas() {
    const out = newPoly2(N2);
    for (let i = 0; i < N2; i++) {
      const b = reverseBits(i, brvBits);
      const p = BigInt(ROOT_OF_UNITY2) ** BigInt(b) % BigInt(Q2);
      out[i] = Number(p) | 0;
    }
    return out;
  }
  const nttZetas = getZettas();
  const inv = (_a) => {
    throw new Error("not implemented");
  };
  const field = isKyber ? {
    add: (a, b) => {
      const r = a + b | 0;
      return r >= Q2 ? r - Q2 | 0 : r;
    },
    sub: (a, b) => {
      const r = a - b | 0;
      return r < 0 ? r + Q2 | 0 : r;
    },
    mul: (a, b) => mod2((a | 0) * (b | 0)) | 0,
    inv
  } : {
    add: (a, b) => mod2((a | 0) + (b | 0)) | 0,
    sub: (a, b) => mod2((a | 0) - (b | 0)) | 0,
    mul: (a, b) => mod2((a | 0) * (b | 0)) | 0,
    inv
  };
  const nttOpts = {
    N: N2,
    roots: nttZetas,
    invertButterflies: true,
    skipStages: isKyber ? 1 : 0,
    brp: false
  };
  const dif = FFTCore(field, { dit: false, ...nttOpts });
  const dit = FFTCore(field, { dit: true, ...nttOpts });
  const NTT = {
    encode: (r) => {
      return dif(r);
    },
    decode: (r) => {
      dit(r);
      for (let i = 0; i < r.length; i++)
        r[i] = mod2(F2 * r[i]);
      return r;
    }
  };
  const bitsCoder = (d, c) => {
    for (let i = 0, bufLen = 0; i < N2; i++) {
      bufLen += d;
      if (bufLen > 32)
        getMask(bufLen);
      bufLen %= 8;
    }
    const mask = getMask(d);
    const bytesLen = d * (N2 / 8);
    return {
      bytesLen,
      encode: (poly_) => {
        const poly = poly_;
        const r = new Uint8Array(bytesLen);
        for (let i = 0, buf = 0, bufLen = 0, pos = 0; i < poly.length; i++) {
          buf |= (c.encode(poly[i]) & mask) << bufLen;
          bufLen += d;
          for (; bufLen >= 8; bufLen -= 8, buf >>= 8)
            r[pos++] = buf & 255;
        }
        return r;
      },
      decode: (bytes2) => {
        const r = newPoly2(N2);
        for (let i = 0, buf = 0, bufLen = 0, pos = 0; i < bytes2.length; i++) {
          buf |= bytes2[i] << bufLen;
          bufLen += 8;
          for (; bufLen >= d; bufLen -= d, buf >>= d)
            r[pos++] = c.decode(buf & mask);
        }
        return r;
      }
    };
  };
  return {
    mod: mod2,
    smod,
    nttZetas,
    NTT: {
      encode: (r) => NTT.encode(r),
      decode: (r) => NTT.decode(r)
    },
    bitsCoder
  };
};
var createXofShake = (shake) => (seed, blockLen) => {
  if (!blockLen)
    blockLen = shake.blockLen;
  const _seed = new Uint8Array(seed.length + 2);
  _seed.set(seed);
  const seedLen = seed.length;
  const buf = new Uint8Array(blockLen);
  let h = shake.create({});
  let calls = 0;
  let xofs = 0;
  return {
    stats: () => ({ calls, xofs }),
    get: (x, y) => {
      _seed[seedLen + 0] = x;
      _seed[seedLen + 1] = y;
      h.destroy();
      h = shake.create({}).update(_seed);
      calls++;
      return () => {
        xofs++;
        return h.xofInto(buf);
      };
    },
    clean: () => {
      h.destroy();
      cleanBytes(buf, _seed);
    }
  };
};
var XOF128 = /* @__PURE__ */ createXofShake(shake128);
var XOF256 = /* @__PURE__ */ createXofShake(shake256);

// node_modules/@noble/post-quantum/ml-dsa.js
/*! noble-post-quantum - MIT License (c) 2024 Paul Miller (paulmillr.com) */
var INTERNAL_SIG_OPT_KEYS = /* @__PURE__ */ Object.freeze([
  "extraEntropy",
  "externalMu"
]);
var INTERNAL_VER_OPT_KEYS = /* @__PURE__ */ Object.freeze(["externalMu"]);
function validateInternalOpts(opts, allowed) {
  const normalized = checkOptKeys(opts, allowed);
  if (normalized.externalMu !== void 0)
    abool2(normalized.externalMu, "opts.externalMu");
  return normalized;
}
var N = 256;
var Q = 8380417;
var ROOT_OF_UNITY = 1753;
var F = 8347681;
var D = 13;
var GAMMA2_1 = Math.floor((Q - 1) / 88) | 0;
var GAMMA2_2 = Math.floor((Q - 1) / 32) | 0;
var PARAMS = /* @__PURE__ */ (() => Object.freeze({
  2: Object.freeze({
    K: 4,
    L: 4,
    D,
    GAMMA1: 2 ** 17,
    GAMMA2: GAMMA2_1,
    TAU: 39,
    ETA: 2,
    OMEGA: 80
  }),
  3: Object.freeze({
    K: 6,
    L: 5,
    D,
    GAMMA1: 2 ** 19,
    GAMMA2: GAMMA2_2,
    TAU: 49,
    ETA: 4,
    OMEGA: 55
  }),
  5: Object.freeze({
    K: 8,
    L: 7,
    D,
    GAMMA1: 2 ** 19,
    GAMMA2: GAMMA2_2,
    TAU: 60,
    ETA: 2,
    OMEGA: 75
  })
}))();
var newPoly = (n) => new Int32Array(n);
var crystals = /* @__PURE__ */ genCrystals({
  N,
  Q,
  F,
  ROOT_OF_UNITY,
  newPoly,
  isKyber: false,
  brvBits: 8
});
var id = (n) => n;
var polyCoder = (d, compress = id, verify = id) => crystals.bitsCoder(d, {
  encode: (i) => compress(verify(i)),
  decode: (i) => verify(compress(i))
});
var polyAdd = (a_, b_) => {
  const a = a_;
  const b = b_;
  for (let i = 0; i < a.length; i++)
    a[i] = crystals.mod(a[i] + b[i]);
  return a;
};
var polySub = (a_, b_) => {
  const a = a_;
  const b = b_;
  for (let i = 0; i < a.length; i++)
    a[i] = crystals.mod(a[i] - b[i]);
  return a;
};
var polyShiftl = (p_) => {
  const p = p_;
  for (let i = 0; i < N; i++)
    p[i] <<= D;
  return p;
};
var polyChknorm = (p_, B2) => {
  const p = p_;
  for (let i = 0; i < N; i++)
    if (Math.abs(crystals.smod(p[i])) >= B2)
      return true;
  return false;
};
var MultiplyNTTs = (a_, b_) => {
  const a = a_;
  const b = b_;
  const c = newPoly(N);
  for (let i = 0; i < a.length; i++)
    c[i] = crystals.mod(a[i] * b[i]);
  return c;
};
function RejNTTPoly(xof_) {
  const xof = xof_;
  const r = newPoly(N);
  for (let j = 0; j < N; ) {
    const b = xof();
    if (b.length % 3)
      throw new Error("RejNTTPoly: unaligned block");
    for (let i = 0; j < N && i <= b.length - 3; i += 3) {
      const t = (b[i + 0] | b[i + 1] << 8 | b[i + 2] << 16) & 8388607;
      if (t < Q)
        r[j++] = t;
    }
  }
  return r;
}
function getDilithium(opts_) {
  const opts = opts_;
  const { K, L, GAMMA1, GAMMA2, TAU, ETA, OMEGA } = opts;
  const { CRH_BYTES, TR_BYTES, C_TILDE_BYTES, XOF128: XOF1282, XOF256: XOF2562, securityLevel } = opts;
  if (![2, 4].includes(ETA))
    throw new Error("Wrong ETA");
  if (![1 << 17, 1 << 19].includes(GAMMA1))
    throw new Error("Wrong GAMMA1");
  if (![GAMMA2_1, GAMMA2_2].includes(GAMMA2))
    throw new Error("Wrong GAMMA2");
  const BETA = TAU * ETA;
  const decompose = (r) => {
    const rPlus = crystals.mod(r);
    const r0 = crystals.smod(rPlus, 2 * GAMMA2) | 0;
    if (rPlus - r0 === Q - 1)
      return { r1: 0 | 0, r0: r0 - 1 | 0 };
    const r1 = Math.floor((rPlus - r0) / (2 * GAMMA2)) | 0;
    return { r1, r0 };
  };
  const HighBits = (r) => decompose(r).r1;
  const LowBits = (r) => decompose(r).r0;
  const MakeHint = (z, r) => {
    const res0 = z <= GAMMA2 || z > Q - GAMMA2 || z === Q - GAMMA2 && r === 0 ? 0 : 1;
    return res0;
  };
  const HINT_M = Math.floor((Q - 1) / (2 * GAMMA2));
  const UseHint = (h, r) => {
    const { r1, r0 } = decompose(r);
    if (h === 1)
      return r0 > 0 ? crystals.mod(r1 + 1, HINT_M) | 0 : crystals.mod(r1 - 1, HINT_M) | 0;
    return r1 | 0;
  };
  const Power2Round = (r) => {
    const rPlus = crystals.mod(r);
    const r0 = crystals.smod(rPlus, 2 ** D) | 0;
    return { r1: Math.floor((rPlus - r0) / 2 ** D) | 0, r0 };
  };
  const hintCoder = {
    bytesLen: OMEGA + K,
    encode: (h_) => {
      const h = h_;
      if (h === false)
        throw new Error("hint.encode: hint is false");
      const res = new Uint8Array(OMEGA + K);
      for (let i = 0, k = 0; i < K; i++) {
        for (let j = 0; j < N; j++)
          if (h[i][j] !== 0)
            res[k++] = j;
        res[OMEGA + i] = k;
      }
      return res;
    },
    decode: (buf) => {
      const h = [];
      let k = 0;
      for (let i = 0; i < K; i++) {
        const hi = newPoly(N);
        if (buf[OMEGA + i] < k || buf[OMEGA + i] > OMEGA)
          return false;
        for (let j = k; j < buf[OMEGA + i]; j++) {
          if (j > k && buf[j] <= buf[j - 1])
            return false;
          hi[buf[j]] = 1;
        }
        k = buf[OMEGA + i];
        h.push(hi);
      }
      for (let j = k; j < OMEGA; j++)
        if (buf[j] !== 0)
          return false;
      return h;
    }
  };
  const ETACoder = polyCoder(ETA === 2 ? 3 : 4, (i) => ETA - i, (i) => {
    if (!(-ETA <= i && i <= ETA))
      throw new Error(`malformed key s1/s3 ${i} outside of ETA range [${-ETA}, ${ETA}]`);
    return i;
  });
  const T0Coder = polyCoder(13, (i) => (1 << D - 1) - i);
  const T1Coder = polyCoder(10);
  const ZCoder = polyCoder(GAMMA1 === 1 << 17 ? 18 : 20, (i) => crystals.smod(GAMMA1 - i));
  const W1Coder = polyCoder(GAMMA2 === GAMMA2_1 ? 6 : 4);
  const W1Vec = vecCoder(W1Coder, K);
  const publicCoder = splitCoder("publicKey", 32, vecCoder(T1Coder, K));
  const secretCoder = splitCoder("secretKey", 32, 32, TR_BYTES, vecCoder(ETACoder, L), vecCoder(ETACoder, K), vecCoder(T0Coder, K));
  const sigCoder = splitCoder("signature", C_TILDE_BYTES, vecCoder(ZCoder, L), hintCoder);
  const CoefFromHalfByte = ETA === 2 ? (n) => n < 15 ? 2 - n % 5 : false : (n) => n < 9 ? 4 - n : false;
  function RejBoundedPoly(xof_) {
    const xof = xof_;
    const r = newPoly(N);
    for (let j = 0; j < N; ) {
      const b = xof();
      for (let i = 0; j < N && i < b.length; i += 1) {
        const d1 = CoefFromHalfByte(b[i] & 15);
        const d2 = CoefFromHalfByte(b[i] >> 4 & 15);
        if (d1 !== false)
          r[j++] = d1;
        if (j < N && d2 !== false)
          r[j++] = d2;
      }
    }
    return r;
  }
  const SampleInBall = (seed) => {
    const pre = newPoly(N);
    const s = shake256.create({}).update(seed);
    const buf = new Uint8Array(shake256.blockLen);
    s.xofInto(buf);
    const masks = buf.slice(0, 8);
    for (let i = N - TAU, pos = 8, maskPos = 0, maskBit = 0; i < N; i++) {
      let b = i + 1;
      for (; b > i; ) {
        b = buf[pos++];
        if (pos < shake256.blockLen)
          continue;
        s.xofInto(buf);
        pos = 0;
      }
      pre[i] = pre[b];
      pre[b] = 1 - ((masks[maskPos] >> maskBit++ & 1) << 1);
      if (maskBit >= 8) {
        maskPos++;
        maskBit = 0;
      }
    }
    return pre;
  };
  const polyPowerRound = (p_) => {
    const p = p_;
    const res0 = newPoly(N);
    const res1 = newPoly(N);
    for (let i = 0; i < p.length; i++) {
      const { r0, r1 } = Power2Round(p[i]);
      res0[i] = r0;
      res1[i] = r1;
    }
    return { r0: res0, r1: res1 };
  };
  const polyUseHint = (u_, h_) => {
    const u3 = u_;
    const h = h_;
    for (let i = 0; i < N; i++)
      u3[i] = UseHint(h[i], u3[i]);
    return u3;
  };
  const polyMakeHint = (a_, b_) => {
    const a = a_;
    const b = b_;
    const v = newPoly(N);
    let cnt = 0;
    for (let i = 0; i < N; i++) {
      const h = MakeHint(a[i], b[i]);
      v[i] = h;
      cnt += h;
    }
    return { v, cnt };
  };
  const signRandBytes = 32;
  const seedCoder = splitCoder("seed", 32, 64, 32);
  const internal = Object.freeze({
    info: Object.freeze({ type: "internal-ml-dsa" }),
    lengths: Object.freeze({
      secretKey: secretCoder.bytesLen,
      publicKey: publicCoder.bytesLen,
      seed: 32,
      signature: sigCoder.bytesLen,
      signRand: signRandBytes
    }),
    keygen: (seed) => {
      const seedDst = new Uint8Array(32 + 2);
      const randSeed = seed === void 0;
      if (randSeed)
        seed = randomBytes3(32);
      abytesDoc(seed, 32, "seed");
      seedDst.set(seed);
      if (randSeed)
        cleanBytes(seed);
      seedDst[32] = K;
      seedDst[33] = L;
      const [rho, rhoPrime, K_] = seedCoder.decode(shake256(seedDst, { dkLen: seedCoder.bytesLen }));
      const xofPrime = XOF2562(rhoPrime);
      const s1 = [];
      for (let i = 0; i < L; i++)
        s1.push(RejBoundedPoly(xofPrime.get(i & 255, i >> 8 & 255)));
      const s2 = [];
      for (let i = L; i < L + K; i++)
        s2.push(RejBoundedPoly(xofPrime.get(i & 255, i >> 8 & 255)));
      const s1Hat = s1.map((i) => crystals.NTT.encode(i.slice()));
      const t0 = [];
      const t1 = [];
      const xof = XOF1282(rho);
      const t = newPoly(N);
      for (let i = 0; i < K; i++) {
        cleanBytes(t);
        for (let j = 0; j < L; j++) {
          const aij = RejNTTPoly(xof.get(j, i));
          polyAdd(t, MultiplyNTTs(aij, s1Hat[j]));
        }
        crystals.NTT.decode(t);
        const { r0, r1 } = polyPowerRound(polyAdd(t, s2[i]));
        t0.push(r0);
        t1.push(r1);
      }
      const publicKey = publicCoder.encode([rho, t1]);
      const tr = shake256(publicKey, { dkLen: TR_BYTES });
      const secretKey = secretCoder.encode([rho, K_, tr, s1, s2, t0]);
      xof.clean();
      xofPrime.clean();
      cleanBytes(rho, rhoPrime, K_, s1, s2, s1Hat, t, t0, t1, tr, seedDst);
      return {
        publicKey,
        secretKey
      };
    },
    getPublicKey: (secretKey) => {
      const [rho, _K, _tr, s1, s2, _t0] = secretCoder.decode(secretKey);
      const xof = XOF1282(rho);
      const s1Hat = s1.map((p) => crystals.NTT.encode(p.slice()));
      const t1 = [];
      const tmp = newPoly(N);
      for (let i = 0; i < K; i++) {
        tmp.fill(0);
        for (let j = 0; j < L; j++) {
          const aij = RejNTTPoly(xof.get(j, i));
          polyAdd(tmp, MultiplyNTTs(aij, s1Hat[j]));
        }
        crystals.NTT.decode(tmp);
        polyAdd(tmp, s2[i]);
        const { r1 } = polyPowerRound(tmp);
        t1.push(r1);
      }
      xof.clean();
      cleanBytes(tmp, s1Hat, _t0, s1, s2);
      return publicCoder.encode([rho, t1]);
    },
    // NOTE: random is optional.
    sign: (msg, secretKey, opts2 = {}) => {
      opts2 = validateSigOpts2(opts2, INTERNAL_SIG_OPT_KEYS);
      opts2 = validateInternalOpts(opts2, INTERNAL_SIG_OPT_KEYS);
      const { extraEntropy: random, externalMu = false } = opts2;
      if (externalMu)
        abytesDoc(msg, CRH_BYTES, "mu");
      const ownRnd = random === false || random === void 0;
      const rnd = random === false ? new Uint8Array(32) : random === void 0 ? randomBytes3(signRandBytes) : random;
      abytesDoc(rnd, 32, "extraEntropy");
      const decoded = (() => {
        try {
          return secretCoder.decode(secretKey);
        } catch (error) {
          if (ownRnd)
            cleanBytes(rnd);
          throw error;
        }
      })();
      const [rho, _K, tr, s1, s2, t0] = decoded;
      const A = [];
      const xof = XOF1282(rho);
      for (let i = 0; i < K; i++) {
        const pv = [];
        for (let j = 0; j < L; j++)
          pv.push(RejNTTPoly(xof.get(j, i)));
        A.push(pv);
      }
      xof.clean();
      for (let i = 0; i < L; i++)
        crystals.NTT.encode(s1[i]);
      for (let i = 0; i < K; i++) {
        crystals.NTT.encode(s2[i]);
        crystals.NTT.encode(t0[i]);
      }
      const mu = externalMu ? msg : (
        // 6: µ ← H(tr||M, 512)
        //    ▷ Compute message representative µ
        shake256.create({ dkLen: CRH_BYTES }).update(tr).update(msg).digest()
      );
      const rhoprime = shake256.create({ dkLen: CRH_BYTES }).update(_K).update(rnd).update(mu).digest();
      if (ownRnd)
        cleanBytes(rnd);
      abytesDoc(rhoprime, CRH_BYTES);
      const x256 = XOF2562(rhoprime, ZCoder.bytesLen);
      main_loop: for (let kappa = 0; ; ) {
        const y = [];
        for (let i = 0; i < L; i++, kappa++)
          y.push(ZCoder.decode(x256.get(kappa & 255, kappa >> 8)()));
        const z = y.map((i) => crystals.NTT.encode(i.slice()));
        const w = [];
        for (let i = 0; i < K; i++) {
          const wi = newPoly(N);
          for (let j = 0; j < L; j++)
            polyAdd(wi, MultiplyNTTs(A[i][j], z[j]));
          crystals.NTT.decode(wi);
          w.push(wi);
        }
        const w1 = w.map((j) => j.map(HighBits));
        const cTilde = shake256.create({ dkLen: C_TILDE_BYTES }).update(mu).update(W1Vec.encode(w1)).digest();
        const cHat = crystals.NTT.encode(SampleInBall(cTilde));
        const cs1 = s1.map((i) => MultiplyNTTs(i, cHat));
        for (let i = 0; i < L; i++) {
          polyAdd(crystals.NTT.decode(cs1[i]), y[i]);
          if (polyChknorm(cs1[i], GAMMA1 - BETA)) {
            cleanBytes(cTilde, cs1, cHat, w1, w, z, y);
            continue main_loop;
          }
        }
        let cnt = 0;
        const h = [];
        for (let i = 0; i < K; i++) {
          const cs2 = crystals.NTT.decode(MultiplyNTTs(s2[i], cHat));
          const r0 = polySub(w[i], cs2).map(LowBits);
          if (polyChknorm(r0, GAMMA2 - BETA)) {
            cleanBytes(cTilde, cs1, cHat, w1, w, z, y, h, cs2, r0);
            continue main_loop;
          }
          const ct0 = crystals.NTT.decode(MultiplyNTTs(t0[i], cHat));
          if (polyChknorm(ct0, GAMMA2)) {
            cleanBytes(cTilde, cs1, cHat, w1, w, z, y, h, cs2, r0, ct0);
            continue main_loop;
          }
          polyAdd(r0, ct0);
          const hint = polyMakeHint(r0, w1[i]);
          h.push(hint.v);
          cnt += hint.cnt;
        }
        if (cnt > OMEGA) {
          cleanBytes(cTilde, cs1, cHat, w1, w, z, y, h);
          continue;
        }
        x256.clean();
        const res = sigCoder.encode([cTilde, cs1, h]);
        cleanBytes(cTilde, cs1, h, cHat, w1, w, z, y, rhoprime, s1, s2, t0, ...A);
        if (!externalMu)
          cleanBytes(mu);
        return res;
      }
      throw new Error("Unreachable code path reached, report this error");
    },
    verify: (sig, msg, publicKey, opts2 = {}) => {
      opts2 = validateInternalOpts(opts2, INTERNAL_VER_OPT_KEYS);
      const { externalMu = false } = opts2;
      if (externalMu)
        abytesDoc(msg, CRH_BYTES, "mu");
      const [rho, t1] = publicCoder.decode(publicKey);
      const tr = shake256(publicKey, { dkLen: TR_BYTES });
      if (sig.length !== sigCoder.bytesLen)
        return false;
      const [cTilde, z, h] = sigCoder.decode(sig);
      if (h === false)
        return false;
      for (let i = 0; i < L; i++)
        if (polyChknorm(z[i], GAMMA1 - BETA))
          return false;
      const mu = externalMu ? msg : (
        // 7: µ ← H(tr||M, 512)
        shake256.create({ dkLen: CRH_BYTES }).update(tr).update(msg).digest()
      );
      const c = crystals.NTT.encode(SampleInBall(cTilde));
      const zNtt = z.map((i) => i.slice());
      for (let i = 0; i < L; i++)
        crystals.NTT.encode(zNtt[i]);
      const wTick1 = [];
      const xof = XOF1282(rho);
      for (let i = 0; i < K; i++) {
        const ct12d = MultiplyNTTs(crystals.NTT.encode(polyShiftl(t1[i])), c);
        const Az = newPoly(N);
        for (let j = 0; j < L; j++) {
          const aij = RejNTTPoly(xof.get(j, i));
          polyAdd(Az, MultiplyNTTs(aij, zNtt[j]));
        }
        const wApprox = crystals.NTT.decode(polySub(Az, ct12d));
        wTick1.push(polyUseHint(wApprox, h[i]));
      }
      xof.clean();
      const c2 = shake256.create({ dkLen: C_TILDE_BYTES }).update(mu).update(W1Vec.encode(wTick1)).digest();
      for (const t of h) {
        const sum = t.reduce((acc, i) => acc + i, 0);
        if (!(sum <= OMEGA))
          return false;
      }
      for (const t of z)
        if (polyChknorm(t, GAMMA1 - BETA))
          return false;
      return equalBytes(cTilde, c2);
    }
  });
  return Object.freeze({
    info: Object.freeze({ type: "ml-dsa" }),
    internal,
    securityLevel,
    keygen: internal.keygen,
    lengths: internal.lengths,
    getPublicKey: internal.getPublicKey,
    sign: (msg, secretKey, opts2 = {}) => {
      opts2 = validateSigOpts2(opts2);
      const M = getMessage(msg, opts2.context);
      const res = internal.sign(M, secretKey, {
        extraEntropy: opts2.extraEntropy,
        externalMu: false
      });
      cleanBytes(M);
      return res;
    },
    verify: (sig, msg, publicKey, opts2 = {}) => {
      opts2 = validateVerOpts(opts2);
      abytesDoc(sig, void 0, "signature");
      return internal.verify(sig, getMessage(msg, opts2.context), publicKey, { externalMu: false });
    },
    prehash: (hash) => {
      checkHash(hash, securityLevel);
      const rawHash = hash;
      return Object.freeze({
        info: Object.freeze({ type: "hashml-dsa" }),
        securityLevel,
        lengths: internal.lengths,
        keygen: internal.keygen,
        getPublicKey: internal.getPublicKey,
        sign: (msg, secretKey, opts2 = {}) => {
          opts2 = validateSigOpts2(opts2);
          const M = getMessagePrehash(rawHash, msg, opts2.context);
          const res = internal.sign(M, secretKey, {
            extraEntropy: opts2.extraEntropy,
            externalMu: false
          });
          cleanBytes(M);
          return res;
        },
        verify: (sig, msg, publicKey, opts2 = {}) => {
          opts2 = validateVerOpts(opts2);
          abytesDoc(sig, void 0, "signature");
          return internal.verify(sig, getMessagePrehash(rawHash, msg, opts2.context), publicKey, {
            externalMu: false
          });
        }
      });
    }
  });
}
var ml_dsa65 = /* @__PURE__ */ (() => getDilithium({
  ...PARAMS[3],
  CRH_BYTES: 64,
  TR_BYTES: 64,
  C_TILDE_BYTES: 48,
  XOF128,
  XOF256,
  securityLevel: 192
}))();

// src/keys.ts
var import_buffer5 = __toESM(require_buffer(), 1);

// src/fndsa.ts
var import_buffer4 = __toESM(require_buffer(), 1);

// src/fndsa-wasm.ts
var FNDSA_WASM_BASE64 = "AGFzbQEAAAAB4AEcYAN/f38Bf2ACf38Bf2ACf38AYAV/f39/fwBgBH9/f38AYAN/f38AYA5/f39/f39/f39/f39/fwBgAn9+AGABfgF/YAF+AX5gA39+fgF/YAd/f39/f39/AGABfwF/YAABf2AAAGABfwBgAn5+AX5gBn9/f39/fwF/YAR/f39/AX9gBn9/f39/fwBgBX9/f39/AX9gBH9/f34AYAh/f39/f39/fwBgCH9/f39+fn5+AGAIf39/f39/f38Bf2AJf39/f39/f39/AGAKf39/f39/f39/fwBgB39/f39/f38BfwN4dwMEBQYHCAkKBQsEBQsLAwMMDAUNDgUPAgMFAgUQDw8CBREBBRISDw8FDBMFFAMFFA8DBQUFBAUDFQUMBQICDgIBDxIBFA4CDw8TBAUWDBcYGQsLCxMaEwIBDxsFBA4MAgICDw8PAQICBQQPAgABAAICAQICAgICBAUBcAESEgUDAQARBgkBfwFBgIDAAAsHKAUGbWVtb3J5AgACaW8AEwZrZXlnZW4AFARzaWduACkGdmVyaWZ5ADoJFwEAQQELEUNAamxtbnFyc3RkZWZnX2BrCoHVBXeEAQEBfyOAgICAAEEQayIFJICAgIAAIAVBCGogASACQYDIABCBgICAAAJAIANBgMgAIAUoAgwgBSgCCCIBayICa0sNAAJAIAJBA3QiAkUNACAAIANBA3RqIAAgAUEDdGogAvwKAAALIAVBEGokgICAgAAPC0HMv8CAAEErIAQQgoCAgAAAC0sAAkACQCACIANLDQAgASACSw0BIAAgAjYCBCAAIAE2AgAPC0EAIAIgA0GAn8KAABCKgICAAAALIAEgAiADQZCfwoAAEIqAgIAAAAtHAQF/I4CAgIAAQSBrIgMkgICAgAAgAyABNgIQIAMgADYCDCADQQE7ARwgAyACNgIYIAMgA0EMajYCFCADQRRqEMGAgIAAAAu3TA0Bfwt+AX8BfgR/An4CfwF+AX8FfgR/An4IfyOAgICAAEEQayIOJICAgIAAAkACQAJAAkACQAJAAkACQAJAAkACQAJAAkACQAJAAkACQAJAAkACQAJAAkACQAJAAkAgAUEBRw0AIAdFDQEgCUUNAiAJQQFGDQMgC0UNBCAGKQMAIQ8gCCkDACEQIAopAwAhESAIKQMIIRIgDkKAgICAgICA+D83AwggDkEIaiAPEISAgIAAQsgBIA4pAwgiE0IZiEL///8/g0KAgIDAAIQiFCAQQhmIQv///z+DQoCAgMAAhCIVfiAUIBBC////D4MiFn4iF0IZiKcgE0L///8PgyIYIBV+IhlCGYinaiAZp0H///8PcSAYIBZ+IhlCGYinaiAXp0H///8PcWoiGkEZdmqtfCIXIBogGadyQf///w9xQf///w9qQRl2rYQiGSAXQjeIIhuIIBlCAYOEIBNCNIinQf8PcSIcQX9qIh0gEEI0iKdB/w9xIhpBf2oiHnJBEHUiH0F/c6yDIhdCB4OIQgGDIBdCAoggEyAQhUKAgICAgICAgIB/g4R8IiBCGYhC////P4NCgICAwACEIhcgFX4gFyAWfiIhQhmIpyAgQv///w+DIhkgFX4iFUIZiKdqIBWnQf///w9xIBkgFn4iFUIZiKdqICGnQf///w9xaiIiQRl2aq18IhYgIiAVp3JB////D3FB////D2pBGXathCIVIBZCN4giFoggFUIBg4QgICAcQcxvaiIcIBpqIBunaiIiQcwXcyAfcSAic0G0CGqtQjSGfCIbQjSIp0H/D3EiIkF/aiIfIB5yQRB1IiNBf3OsgyIVQgKIIBsgEIVCgICAgICAgICAf4OEQsgBIBVCB4OIQgGDfCAiQcxvaiIeIBpqIBanaiIaQcwXcyAjcSAac0G0CGqtQjSGfCIVQv///////////wCDQsgBIBQgEkIZiEL///8/g0KAgIDAAIQiFn4gFCASQv///w+DIiB+IhBCGYinIBggFn4iFEIZiKdqIBSnQf///w9xIBggIH4iFEIZiKdqIBCnQf///w9xaiIaQRl2aq18IhAgGiAUp3JB////D3FB////D2pBGXathCIUIBBCN4giGIggFEIBg4QgHSASQjSIp0H/D3EiGkF/aiIjckEQdSIdQX9zrIMiEEIHg4hCAYMgEEICiCATIBKFQoCAgICAgICAgH+DhHwiFEIZiEL///8/g0KAgIDAAIQiECAWfiAQICB+IiFCGYinIBRC////D4MiEyAWfiIWQhmIp2ogFqdB////D3EgEyAgfiIWQhmIp2ogIadB////D3FqIiJBGXZqrXwiICAiIBanckH///8PcUH///8PakEZdq2EIhYgIEI3iCIgiCAWQgGDhCAUIBwgGmogGKdqIhxBzBdzIB1xIBxzQbQIaq1CNIZ8IiRCNIinQf8PcSIdQX9qIiIgI3JBEHUiHEF/c6yDIhRCAoggJCAShUKAgICAgICAgIB/g4RCyAEgFEIHg4hCAYN8IBogHWogIKdqQcxvaiIaQcwXcyAccSAac0G0CGqtQjSGfCISQv///////////wCDfSIUQn98IBWDIBSEQj+HIBUgEoWDIhYgFYUiFEI0iCIVp0H/D3EhGiARIBEgEUL///////////8AgyAaIBpB/w9qQQt2rUI3hiAUQgOGQvj///////8/g4RCACAaIBYgEoUiEkI0iCIWp0H/D3EiI2siHEEFdkEBca19IhhCgYCAgBCDQgGFIBxBH3GtIiCGQn98IiEgI0H/D2pBC3atQjeGIBJCA4ZC+P///////z+DhCAcQURqQRB1rIMiEoMgIXwgEoQiEkIgiCAShSAYgyAShSAgiCISfCASQgGGQgAgFSAWhUILiH2DfSISQgGEEIWAgIAAIhxrQYcgaiASQiCGIBKFQgAgHEEFdq19gyAShSAcQR9xrYYiEkI/h6dxrUI0hiASQguIfELIASASQv8Dg0L/A3wgEoRCCYhCB4OIQgGDfCISQv///////////wCDfSIVQn98gyAVhEI/hyARIBIgFEKAgICAgICAgIB/g3xCgICAgICAgICAf4UiEoWDIhWFIhRCNIgiEadB/w9xIhxB/w9qQQt2rUI3hiAUQgOGQvj///////8/g4RCACAcIBUgEoUiEkI0iCIVp0H/D3EiI2siGkEFdkEBca19IhZCgYCAgBCDQgGFIBpBH3GtIhiGQn98IiAgI0H/D2pBC3atQjeGIBJCA4ZC+P///////z+DhCAaQURqQRB1rIMiEoMgIHwgEoQiEkIgiCAShSAWgyAShSAYiCISfCASQgGGQgAgESAVhUILiH2DfSIRQgGEEIWAgIAAIRogBUUNBSAFQQFGDQYgBCkDACESIBwgGmtBhyBqIBFCIIYgEYVCACAaQQV2rX2DIBGFIBpBH3GthiIRQj+Hp3GtQjSGIBFCC4h8QsgBIBFC/wODQv8DfCARhEIJiEIHg4hCAYN8IBRCgICAgICAgICAf4N8EIaAgIAAIRQgACgC4AIiGkELTw0HIAQpAwghESAAIBIgGkEDdCkD2JHAgAAiFUIZiEL///8/g0KAgIDAAIQiFiAUQhmIQv///z+DQoCAgMAAhCIYfiAWIBRC////D4MiIH4iFkIZiKcgFUL///8PgyIhIBh+IhhCGYinaiAYp0H///8PcSAhICB+IhhCGYinaiAWp0H///8PcWoiGkEZdmqtfCIWIBogGKdyQf///w9xQf///w9qQRl2rYQiGCAWQjeIIhaIIBhCAYOEIBVCNIinQf8PcSIaQX9qIBRCNIinQf8PcSIcQX9qckEQdSIjQX9zrIMiGEICiCAVIBSFQoCAgICAgICAgH+DhELIASAYQgeDiEIBg3wgHCAaaiAWp2pBzG9qIhpBzBdzICNxIBpzQbQIaq1CNIZ8IhQQh4CAgACsIhggGEI/hyIVhSAVfSIVQgGEEIWAgIAAIRogACARIBQQh4CAgACsIiAgIEI/hyIUhSAUfSIWQgGEEIWAgIAAIRwgA0UNCCADQQFGDQkgAikDACEUIAQgFkIghiAWhEIAIBxBBXatfYMgFoUgHEEfca2GIhZCC4ggIEKAgICAgICAgIB/g4RBvQggHGsgFkI/h6dxrUI0hnxCyAEgFkL/A4NC/wN8IBaEQgmIQgeDiEIBg3wiIDcDCCAEIBVCIIYgFYRCACAaQQV2rX2DIBWFIBpBH3GthiIVQguIIBhCgICAgICAgICAf4OEQb0IIBprIBVCP4enca1CNIZ8QsgBIBVC/wODQv8DfCAVhEIJiEIHg4hCAYN8Ihg3AwAgAikDCCEVIA8QhoCAgAAhFiAAKALgAiIlQQtPDQogEkL///////////8AgyAYQv///////////wCDfSIPQn98IBKDIA+EQj+HIBhCgICAgICAgICAf4UiDyAShYMiJiAShSIYQjSIIienQf8PcSEaIBFC////////////AIMgIEL///////////8Ag30iEkJ/fCARgyAShEI/hyAgQoCAgICAgICAgH+FIiggEYWDIikgEYUiIUI0iCIqp0H/D3EhHCAaIBpB/w9qQQt2rUI3hiAYQgOGQvj///////8/g4RCACAaICYgD4UiEkI0iCIRp0H/D3EiK2siI0EFdkEBca19IiBCgYCAgBCDQgGFICNBH3GtIg+GQn98IiYgK0H/D2pBC3atQjeGIBJCA4ZC+P///////z+DhCAjQURqQRB1rIMiEoMgJnwgEoQiEkIgiCAShSAggyAShSAPiCISfCASQgGGQgAgJyARhUILiH2DfSISQgGEEIWAgIAAIiNrQYcgaiASQiCGIBKFQgAgI0EFdq19gyAShSAjQR9xrYYiEkI/h6dxrUI0hiASQguIfCAYQoCAgICAgICAgH+DfELIASASQv8Dg0L/A3wgEoRCCYhCB4OIQgGDfCISQhmIQv///z+DQoCAgMAAhCIYIBd+IBggGX4iEUIZiKcgEkL///8PgyIgIBd+Ig9CGYinaiAPp0H///8PcSAgIBl+Ig9CGYinaiARp0H///8PcWoiGkEZdmqtfCIRIBogD6dyQf///w9xQf///w9qQRl2rYQiDyARQjeIIhGIIA9CAYOEIBJCNIinQf8PcSIjQX9qIisgH3JBEHUiGkF/c6yDIg9CAoggEiAbhUKAgICAgICAgIB/g4RCyAEgD0IHg4hCAYN8ICMgHmogEadqIixBzBdzIBpxICxzQbQIaq1CNIZ8Ig9C////////////AIMgHCAcQf8PakELdq1CN4YgIUIDhkL4////////P4OEQgAgHCApICiFIhFCNIgiJqdB/w9xIixrIhpBBXZBAXGtfSInQoGAgIAQg0IBhSAaQR9xrSIohkJ/fCIpICxB/w9qQQt2rUI3hiARQgOGQvj///////8/g4QgGkFEakEQdayDIhGDICl8IBGEIhFCIIggEYUgJ4MgEYUgKIgiEXwgEUIBhkIAICogJoVCC4h9g30iEUIBhBCFgICAACIaa0GHIGogEUIghiARhUIAIBpBBXatfYMgEYUgGkEfca2GIhFCP4enca1CNIYgEUILiHwgIUKAgICAgICAgIB/g3xCyAEgEUL/A4NC/wN8IBGEQgmIQgeDiEIBg3wiEUIZiEL///8/g0KAgIDAAIQiISAQfiAhIBN+IidCGYinIBFC////D4MiJiAQfiIoQhmIp2ogKKdB////D3EgJiATfiIoQhmIp2ogJ6dB////D3FqIhpBGXZqrXwiJyAaICinckH///8PcUH///8PakEZdq2EIiggJ0I3iCIniCAoQgGDhCARQjSIp0H/D3EiHEF/aiIsICJyQRB1IhpBf3OsgyIoQgKIIBEgJEKAgICAgICAgIB/hSIphUKAgICAgICAgIB/g4RCyAEgKEIHg4hCAYN8IBwgHUHMb2oiLWogJ6dqIh1BzBdzIBpxIB1zQbQIaq1CNIZ8IiRC////////////AIN9IidCf3wgD4MgJ4RCP4cgJEKAgICAgICAgIB/hSInIA+FgyIoIA+FIiRCNIgiKqdB/w9xIRogFEL///////////8AgyAaIBpB/w9qQQt2rUI3hiAkQgOGQvj///////8/g4RCACAaICggJ4UiD0I0iCInp0H/D3EiLmsiHUEFdkEBca19IihCgYCAgBCDQgGFIB1BH3GtIi+GQn98IjAgLkH/D2pBC3atQjeGIA9CA4ZC+P///////z+DhCAdQURqQRB1rIMiD4MgMHwgD4QiD0IgiCAPhSAogyAPhSAviCIPfCAPQgGGQgAgKiAnhUILiH2DfSIPQgGEEIWAgIAAIh1rQYcgaiAPQiCGIA+FQgAgHUEFdq19gyAPhSAdQR9xrYYiD0I/h6dxrUI0hiAPQguIfELIASAPQv8Dg0L/A3wgD4RCCYhCB4OIQgGDfCIPQv///////////wCDfSInQn98IBSDICeEQj+HIBQgDyAkQoCAgICAgICAgH+DfCIkhYMiJyAUhSIPQjSIIiinQf8PcSIdQf8PakELdq1CN4YgD0IDhkL4////////P4OEQgAgHSAnICSFIhRCNIgiJKdB/w9xIi5rIhpBBXZBAXGtfSInQoGAgIAQg0IBhSAaQR9xrSIqhkJ/fCIvIC5B/w9qQQt2rUI3hiAUQgOGQvj///////8/g4QgGkFEakEQdayDIhSDIC98IBSEIhRCIIggFIUgJ4MgFIUgKogiFHwgFEIBhkIAICggJIVCC4h9g30iFEIBhBCFgICAACEaIBggEH4gGCATfiIYQhmIpyAgIBB+IhBCGYinaiAQp0H///8PcSAgIBN+IhBCGYinaiAYp0H///8PcWoiLkEZdmqtfCITIC4gEKdyQf///w9xQf///w9qQRl2rYQiECATQjeIIhOIIBBCAYOEICsgInJBEHUiIkF/c6yDIhBCAoggEiAphUKAgICAgICAgIB/g4RCyAEgEEIHg4hCAYN8ICMgLWogE6dqIiNBzBdzICJxICNzQbQIaq1CNIZ8IhBC////////////AIMgISAXfiAhIBl+IhJCGYinICYgF34iF0IZiKdqIBenQf///w9xICYgGX4iF0IZiKdqIBKnQf///w9xaiIiQRl2aq18IhIgIiAXp3JB////D3FB////D2pBGXathCIXIBJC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IiUgEEI0iKdB/w9xIh1Bf2oiK3JBEHUiLEF/c6yDIhhCB4OIQgGDIBhCAoggGSAQhUKAgICAgICAgIB/g4R8IiAgI0HMb2oiIyAdaiAWp2oiLUHMF3MgLHEgLXNBtAhqrUI0hnwiGzcDACAiQsgBIBMgEkIZiEL///8/g0KAgIDAAIQiFn4gEyASQv///w+DIhh+IhNCGYinIBUgFn4iD0IZiKdqIA+nQf///w9xIBUgGH4iFUIZiKdqIBOnQf///w9xaiIfQRl2aq18IhMgHyAVp3JB////D3FB////D2pBGXathCIVIBNCN4giE4ggFUIBg4QgJSASQjSIp0H/D3EiH0F/aiIsckEQdSIlQX9zrIMiFUIHg4hCAYMgFUICiCAZIBKFQoCAgICAgICAgH+DhHwiGSAjIB9qIBOnaiIjQcwXcyAlcSAjc0G0CGqtQjSGfCITQoCAgICAgICAgH+FNwMAIB4gFyAXIBdC////////////AIMgIEIZiEL///8/g0KAgIDAAIQiFSARfiAVIBR+IhVCGYinICBC////D4MiICARfiIRQhmIp2ogEadB////D3EgICAUfiIRQhmIp2ogFadB////D3FqIiJBGXZqrXwiFCAiIBGnckH///8PcUH///8PakEZdq2EIhEgFEI3iCIUiCARQgGDhCAbQjSIp0H/D3EiIkF/aiArckEQdSIjQX9zrIMiEUICiCAbIBCFQoCAgICAgICAgH+DhELIASARQgeDiEIBg3wgHSAiaiAUp2pBzG9qIh1BzBdzICNxIB1zQbQIaq1CNIZ8IhBC////////////AIMgGUIZiEL///8/g0KAgIDAAIQiESAWfiARIBh+IhFCGYinIBlC////D4MiGSAWfiIUQhmIp2ogFKdB////D3EgGSAYfiIZQhmIp2ogEadB////D3FqIh1BGXZqrXwiESAdIBmnckH///8PcUH///8PakEZdq2EIhkgEUI3iCIRiCAZQgGDhCATQjSIp0H/D3EiHUF/aiAsckEQdSIiQX9zrIMiGUICiCATIBKFQoCAgICAgICAgH+DhELIASAZQgeDiEIBg3wgHyAdaiARp2pBzG9qIh1BzBdzICJxIB1zQbQIaq1CNIZ8IhJC////////////AIN9IhlCf3wgEIMgGYRCP4cgECAShYMiEyAQhSIZQjSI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fYMgAYUgC0Efca2GIgFCP4enca1CNIYgAUILiHxCyAEgAUL/A4NC/wN8IAGEQgmIQgeDiEIBg3wiAUL///////////8AgyEOIAEgBEKAgICAgICAgIB/g3xCgICAgICAgICAf4UhDCADQQN0KQOAlcCAACIHQhmIQv///z+DQoCAgMAAhCIIIAJCGYhC////P4NCgICAwACEIgF+IAggAkL///8PgyIEfiIIQhmIpyAHQv///w+DIgkgAX4iDUIZiKdqIA2nQf///w9xIAkgBH4iCUIZiKdqIAinQf///w9xaiIFQRl2aq18IgggBSAJp3JB////D3FB////D2pBGXathCIJIAhCN4giCIggCUIBg4QgB0I0iKdB/w9xIgtBf2ogAkI0iKdB/w9xIgVBf2oiA3JBEHUiCkF/c6yDIglCAoggByAChUKAgICAgICAgIB/g4RCyAEgCUIHg4hCAYN8IgdCCoZCgPj///////8/g0KAgICAgICAgMAAhCICQiCIIAKFQgAgByAFIAtqIAinakHMb2oiC0HMF3MgCnEgC3NBtAhqrUI0hnwiB0KAgICAgICA+P8Ag0KAgICAgICA+P8AfEILh0KAgICAgICA+AODIAd8IgdCNIinIgtB/g9xQYL4/wFqQRB2QT0gC2tyIgtBBXZBAXGtfYMgAoUgC0Efca2IIAdCP4ciAoUgAn1CAYYiAkL+////D4MhDSACQiCIIQ9CyAEgASABfiABIAR+IgGnQQF0Qf7//x9xIAQgBH4iAkIZiKdqIgtBGXYgAUIYiKdB/v///wFxaq18IgEgCyACp3JB////D3FB////D2pBGXathCICIAFCN4giBIggAkIBg4QgA0EQdSILQX9zrIMiAUIHg4hCAYMgAUICiHwiAUL///8PgyEQIAFCGYhC////P4NCgICAwACEIREgASAFQQF0IASnakHMb2oiBUHMF3MgC3EgBXNBtAhqrUI0hnwiAUKAgICAgICAeHwiAiABhUILiEKAgICAgICACIMgAnwiEkI0iKdB/w9xIgVBf2ohEyAFQcxvaiEUA0ACQAJAIAAoAtgCIgVBgQFJDQBCACECQgAhAQNAIAAQkICAgACtQv8BgyABhiAChCECIAFCCHwiAULAAFINAAwCCwsgACAFaikAACECIAAgBUEIajYC2AILIAAQkYCAgABB//8DcUEPdCACQjGIp3IhAyACQhmIp0H///8HcSEKIAKnIhVBAXZB////B3EhFkEAIQtBqH4hBQNAIAMgBUHAl8CAAGooAgBrIAogBUHEl8CAAGooAgBrIBYgBUHIl8CAAGooAgBrQR91akEfdWpBH3YgC2ohCyAFQQxqIgUNAAsgCyAVQQFxIgVBAXRBf2psIAVqIhasIgIgAkI/hyIBhSABfSIBQiCGIAGEQgAgAUIBhBCFgICAACIFQQV2rX2DIAGFIAVBH3GthiIBQguIIAJCgICAgICAgICAf4OEQb0IIAVrIAFCP4enca1CNIZ8QsgBIAFC/wODQv8DfCABhEIJiEIHg4hCAYN8IgFC////////////AIMgDn0iAkJ/fCABgyAChEI/hyABIAyFgyICIAGFIgFCNIgiBKdB/w9xIQVCyAEgBSAFQf8PakELdq1CN4YgAUIDhkL4////////P4OEQgAgBSACIAyFIgFCNIgiAqdB/w9xIgprIgNBBXZBAXGtfSIHQoGAgIAQg0IBhSADQR9xrSIIhkJ/fCIJIApB/w9qQQt2rUI3hiABQgOGQvj///////8/g4QgA0FEakEQdayDIgGDIAl8IAGEIgFCIIggAYUgB4MgAYUgCIgiAXwgAUIBhkIAIAQgAoVCC4h9g30iAUIBhBCFgICAACIDa0GHIGogAUIghiABhUIAIANBBXatfYMgAYUgA0Efca2GIgFCP4enca1CNIYgAUILiHxCyAEgAUL/A4NC/wN8IAGEQgmIQgeDiEIBg3wiAUIZiEL///8/g0KAgIDAAIQiAiACfiACIAFC////D4MiBH4iAqdBAXRB/v//H3EgBCAEfiIEQhmIp2oiBUEZdiACQhiIp0H+////AXFqrXwiAiAFIASnckH///8PcUH///8PakEZdq2EIgQgAkI3iCICiCAEQgGDhCABQjSIp0H/D3EiBUF/akEQdSIDQX9zrIMiAUIHg4hCAYMgAUICiHwiAUIZiEL///8/g0KAgIDAAIQiBCARfiAEIBB+IgRCGYinIAFC////D4MiByARfiIIQhmIp2ogCKdB////D3EgByAQfiIHQhmIp2ogBKdB////D3FqIgpBGXZqrXwiBCAKIAenckH///8PcUH///8PakEZdq2EIgcgBEI3iCIEiCAHQgGDhCABIAVBAXQgAqdqQcxvaiIFQcwXcyADcSAFc0G0CGqtQjSGfCIBQjSIp0H/D3EiBUF/aiATckEQdSIDQX9zrIMiAkICiCABIBKFQoCAgICAgICAgH+DhELIASACQgeDiEIBg3wgFCAFaiAEp2oiBUHMF3MgA3EgBXNBtAhqrUI0hnwiAUL///////////8AgyALIAtsrCIEIARCP4ciAoUgAn0iAkIghiAChEIAIAJCAYQQhYCAgAAiBUEFdq19gyAChSAFQR9xrYYiAkILiCAEQoCAgICAgICAgH+DhEG9CCAFayACQj+Hp3GtQjSGfELIASACQv8Dg0L/A3wgAoRCCYhCB4OIQgGDfCICQhmIQv///z+DQoCAgMAAhCIEQuCLn80AfiAEQsL3jgx+IgRCGYinIAJC////D4MiB0Lgi5/NAH4iCEIZiKdqIAinQeD//w9xIAdCwveODH4iB0IZiKdqIASnQf7//w9xaiIFQRl2aq18IgQgBSAHp3JB////D3FB////D2pBGXathCIHIARCN4giBIggB0IBg4QgAkI0iKdB/w9xIgVBf2pBEHUiC0F/c6yDIgdCAoggAkKAgICAgICAgIB/g4RCyAEgB0IHg4hCAYN8IAUgBKdqQch3aiIFQcwXcyALcSAFc0G0CGqtQjSGfCICQv///////////wCDfSIEQn98IAGDIASEQj+HIAEgAkKAgICAgICAgIB/hSIEhYMiByABhSICQjSIIginQf8PcSEFIAUgBUH/D2pBC3atQjeGIAJCA4ZC+P///////z+DhEIAIAUgByAEhSIBQjSIIgSnQf8PcSIDayILQQV2QQFxrX0iB0KBgICAEINCAYUgC0Efca0iCYZCf3wiFyADQf8PakELdq1CN4YgAUIDhkL4////////P4OEIAtBRGpBEHWsgyIBgyAXfCABhCIBQiCIIAGFIAeDIAGFIAmIIgF8IAFCAYZCACAIIASFQguIfYN9IgFCAYQQhYCAgAAiC2tBhyBqIAFCIIYgAYVCACALQQV2rX2DIAGFIAtBH3GthiIBQj+Hp3GtQjSGIAFCC4h8QsgBIAFC/wODQv8DfCABhEIJiEIHg4hCAYN8IgFC////////////AINBvQhCyAEgAUIZiEL///8/g0KAgIDAAIQiBEKyx6rcAH4gBEL+ha4JfiIEQhmIpyABQv///w+DIgdCsseq3AB+IghCGYinaiAIp0H+//8PcSAHQv6Frgl+IgdCGYinaiAEp0H+//8PcWoiBUEZdmqtfCIEIAUgB6dyQf///w9xQf///w9qQRl2rYQiByAEQjeIIgSIIAdCAYOEIAFCNIinQf8PcSIFQX9qQRB1IgtBf3OsgyIHQgeDiEIBgyAHQgKIIAEgAkKAgICAgICAgIB/g3wiAUKAgICAgICAgIB/g4R8IgdCCoZCgPj///////8/g0KAgICAgICAgMAAhCICQiCIIAKFQgAgByAFIASnakHLd2oiBUHMF3MgC3EgBXNBtAhqrUI0hnwiBEI0iKciBUH+D3FBgvj/AWpBEHZBPSAFa3IiBUEFdkEBca19gyAChSAFQR9xrYggBEI/hyIChSACfSIJIAlCP4ciAoUgAn0iAkIBhBCFgICAACIFayACQiCGIAKFQgAgBUEFdq19gyAChSAFQR9xrYYiAkI/h6dxrUI0hiACQguIfELIASACQv8Dg0L/A3wgAoRCCYhCB4OIQgGDfCICQhmIQv///z+DQoCAgMAAhCIEQv/C3NgAfiAEQu/z6Ad+IgRCGYinIAJC////D4MiB0L/wtzYAH4iCEIZiKdqIAinQf///w9xIAdC7/PoB34iB0IZiKdqIASnQf///w9xaiIFQRl2aq18IgQgBSAHp3JB////D3FB////D2pBGXathCIHIARCN4giBIggB0IBg4QgAkI0iKdB/w9xIgVBf2pBEHUiC0F/c6yDIgdCAoggAiAJQoCAgICAgICAgH+DfEKAgICAgICAgIB/g4RCyAEgB0IHg4hCAYN8IAUgBKdqQcp3aiIFQcwXcyALcSAFc0G0CGqtQjSGfCICQv///////////wCDfSIEQn98IAGDIASEQj+HIAJCgICAgICAgICAf4UiBCABhYMiByABhSICQjSIIginQf8PcSEFIAUgBUH/D2pBC3atQjeGIAJCA4ZC+P///////z+DhEIAIAUgByAEhSIBQjSIIgSnQf8PcSIDayILQQV2QQFxrX0iB0KBgICAEINCAYUgC0Efca0iF4ZCf3wiGCADQf8PakELdq1CN4YgAUIDhkL4////////P4OEIAtBRGpBEHWsgyIBgyAYfCABhCIBQiCIIAGFIAeDIAGFIBeIIgF8IAFCAYZCACAIIASFQguIfYN9IgFCAYQQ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g3wgHyAVQcxvaiIpaiAZp2oiFUHMF3MgIHEgFXNBtAhqrUI0hnwiGUL///////////8AgyAlIBdCgICAgICAgICAf4UiIiAWhYMiIyAWhSIXQjSIIhunQf8PcSIVQf8PakELdq1CN4YgF0IDhkL4////////P4OEQgAgFSAjICKFIhZCNIgiIqdB/w9xIiprIiBBBXZBAXGtfSIjQoGAgIAQg0IBhSAgQR9xrSIlhkJ/fCIrICpB/w9qQQt2rUI3hiAWQgOGQvj///////8/g4QgIEFEakEQdayDIhaDICt8IBaEIhZCIIggFoUgI4MgFoUgJYgiFiAWQgGGQgAgGyAihUILiH2DfXwiFkIghiAWhUIAIBZCAYQQhYCAgAAiIEEFdq19gyAWhSAgQR9xrYYiFkILiCAXQoCAgICAgICAgH+DhCAVICBrQQdqIBZCP4enca1CNIZ8QsgBIBZC/wODQv8DfCAWhEIJiEIHg4hCAYN8IhZCGYhC////P4NCgICAwACEIiIgJkEIaikDACIXQhmIQv///z+DQoCAgMAAhCIjfiAiIBdC////D4MiG34iK0IZiKcgFkL///8PgyIlICN+IixCGYinaiAsp0H///8PcSAlIBt+IixCGYinaiArp0H///8PcWoiFUEZdmqtfCIrIBUgLKdyQf///w9xQf///w9qQRl2rYQiLCArQjeIIiuIICxCAYOEIBZCNIinQf8PcSImQX9qIi0gF0I0iKdB/w9xIhVBf2oiLnJBEHUiIEF/c6yDIixCAoggFiAXQoCAgICAgICAgH+FIi+FQoCAgICAgICAgH+DhELIASAsQgeDiEIBg3wgJiAVQcxvaiIwaiArp2oiFUHMF3MgIHEgFXNBtAhqrUI0hnwiF0L///////////8Ag30iK0J/fCAZgyArhEI/hyAXQoCAgICAgICAgH+FIhcgGYWDIisgGYUiGUI0iCIsp0H/D3EiFUH/D2pBC3atQjeGIBlCA4ZC+P///////z+DhEIAIBUgKyAXhSIXQjSIIiunQf8PcSIqayIgQQV2QQFxrX0iMUKBgICAEINCAYUgIEEfca0iMoZCf3wiMyAqQf8PakELdq1CN4YgF0IDhkL4////////P4OEICBBRGpBEHWsgyIXgyAzfCAXhCIXQiCIIBeFIDGDIBeFIDKIIhcgF0IBhkIAICwgK4VCC4h9g318IhdCIIYgF4VCACAXQgGEEIWAgIAAIiBBBXatfYMgF4UgIEEfca2GIhdCC4ggGUKAgICAgICAgIB/g4QgFSAga0EHaiAXQj+Hp3GtQjSGfELIASAXQv8Dg0L/A3wgF4RCCYhCB4OIQgGDfCIXQoCAgICAgIB4fCIZIBeFQguIQoCAgICAgIAIgyAZfDcDACAKIAlGDQIgAyANaiAcICN+IBwgG34iF0IZiKcgISAjfiIZQhmIp2ogGadB////D3EgISAbfiIZQhmIp2ogF6dB////D3FqIhVBGXZqrXwiFyAVIBmnckH///8PcUH///8PakEZdq2EIhkgF0I3iCIXiCAZQgGDhCAnIC5yQRB1IhVBf3OsgyIZQgKIIBggL4VCgICAgICAgICAf4OEQsgBIBlCB4OIQgGDfCAfIDBqIBenaiIgQcwXcyAVcSAgc0G0CGqtQjSGfCIYQv///////////wCDICIgHX4gIiAefiIXQhmIpyAlIB1+IhlCGYinaiAZp0H///8PcSAlIB5+IhlCGYinaiAXp0H///8PcWoiFUEZdmqtfCIXIBUgGadyQf///w9xQf///w9qQRl2rYQiGSAXQjeIIheIIBlCAYOEIC0gKHJBEHUiFUF/c6yDIhlCAoggFiAahUKAgICAgICAgIB/g4RCyAEgGUIHg4hCAYN8ICYgKWogF6dqIiBBzBdzIBVxICBzQbQIaq1CNIZ8IhZC////////////AIN9IhdCf3wgGIMgF4RCP4cgFiAYhYMiFyAYhSIYQjSIIhqnQf8PcSIVQf8PakELdq1CN4YgGEIDhkL4////////P4OEQgAgFSAXIBaFIhZCNIgiF6dB/w9xIh9rIiBBBXZBAXGtfSIZQoGAgIAQg0IBhSAgQR9xrSIchkJ/fCIdIB9B/w9qQQt2rUI3hiAWQgOGQvj///////8/g4QgIEFEakEQdayDIhaDIB18IBaEIhZCIIggFoUgGYMgFoUgHIgiFiAWQgGGQgAgGiAXhUILiH2DfXwiFkIghiAWhUIAIBZCAYQQhYCAgAAiIEEFdq19gyAWhSAgQR9xrYYiFkILiCAYQoCAgICAgICAgH+DhCAVICBrQQdqIBZCP4enca1CNIZ8QsgBIBZC/wODQv8DfCAWhEIJiEIHg4hCAYN8IhZCgICAgICAgHh8IhggFoVCC4hCgICAgICAgAiDIBh8NwMAIAFBCGohASAAQRBqIQAgFEECaiEUIANBCGohAyAIIAlBAWoiCUcNAAsLDwsgJCAEQZilw4AAEIiAgIAAAAsgFCAGQZikw4AAEIiAgIAAAAsgFSAGQaikw4AAEIiAgIAAAAsgFEEBaiAGQbikw4AAEIiAgIAAAAsgFSAGQcikw4AAEIiAgIAAAAsgAiACQdikw4AAEIiAgIAAAAsgJCACQeikw4AAEIiAgIAAAAsgFUGAEEH4pMOAABCIgICAAAALIAQgBEGIpcOAABCIgICAAAAL0xsID38KfgZ/B34DfwJ+AX8CfgJAAkACQAJAAkACQAJAAkACQAJAQQEgAEF/anQiB0EBdiIIRQ0AQQAhCUEAIAYgCGsiACAAIAZLGyEKQQAgBCAIayIAIAAgBEsbIQsgBEEEdCEMIAhBA3QhDSAGQQR0IQ4gB0EBdCEPIAEgB0EDdGohECAHQQR0QaijwoAAaiERIAJBA3QiAEFwcSESIABBCGpBcHEhE0EAIQBBACEUA0AgDCAARg0DIAggFGohFSALIBRGDQQgDiAARg0FIAogFEYNBiAPIAlqIhVBgBBPDQcgAykDACEWIAMgDWopAwAhFyARIABqIhUpAwAiGEIZiEL///8/g0KAgIDAAIQiGSAFKQMAIhpCGYhC////P4NCgICAwACEIht+IBkgGkL///8PgyIcfiIdQhmIpyAYQv///w+DIh4gG34iH0IZiKdqIB+nQf///w9xIB4gHH4iH0IZiKdqIB2nQf///w9xaiIgQRl2aq18Ih0gICAfp3JB////D3FB////D2pBGXathCIfIB1CN4giHYggH0IBg4QgGEI0iKdB/w9xIiFBf2oiIiAaQjSIp0H/D3EiIEF/aiIjckEQdSIkQX9zrIMiH0ICiCAYIBqFQoCAgICAgICAgH+DhELIASAfQgeDiEIBg3wgIUHMb2oiJSAgaiAdp2oiIUHMF3MgJHEgIXNBtAhqrUI0hnwiJkL///////////8AgyAVQQhqKQMAIh1CGYhC////P4NCgICAwACEIicgBSANaikDACIfQhmIQv///z+DQoCAgMAAhCIofiAnIB9C////D4MiKX4iKkIZiKcgKCAdQv///w+DIit+IixCGYinaiAsp0H///8PcSArICl+IixCGYinaiAqp0H///8PcWoiFUEZdmqtfCIqIBUgLKdyQf///w9xQf///w9qQRl2rYQiLCAqQjeIIiqIICxCAYOEIB1CNIinQf8PcSIVQX9qIi0gH0I0iKdB/w9xIiFBf2oiLnJBEHUiJEF/c6yDIixCAoggHSAfhUKAgICAgICAgIB/g4RCyAEgLEIHg4hCAYN8IBVBzG9qIi8gIWogKqdqIhVBzBdzICRxIBVzQbQIaq1CNIZ8IipC////////////AIN9IixCf3wgJoMgLIRCP4cgKkKAgICAgICAgIB/hSIsICaFgyIwICaFIipCNIgiMadB/w9xIiRB/w9qQQt2rUI3hiAqQgOGQvj///////8/g4RCACAkIDAgLIUiJkI0iCIsp0H/D3EiMmsiFUEFdkEBca19IjBCgYCAgBCDQgGFIBVBH3GtIjOGQn98IjQgMkH/D2pBC3atQjeGICZCA4ZC+P///////z+DhCAVQURqQRB1rIMiJoMgNHwgJoQiJkIgiCAmhSAwgyAmhSAziCImICZCAYZCACAxICyFQguIfYN9fCImQgGEEIWAgIAAIRUgJyAbfiAnIBx+IidCGYinICsgG34iG0IZiKdqIBunQf///w9xICsgHH4iG0IZiKdqICenQf///w9xaiIyQRl2aq18IhwgMiAbp3JB////D3FB////D2pBGXathCIbIBxCN4giHIggG0IBg4QgLSAjckEQdSIjQX9zrIMiG0ICiCAdIBqFQoCAgICAgICAgH+DhELIASAbQgeDiEIBg3wgLyAgaiAcp2oiIEHMF3MgI3EgIHNBtAhqrUI0hnwiGkL///////////8AgyAZICh+IBkgKX4iHUIZiKcgKCAefiIZQhmIp2ogGadB////D3EgHiApfiIZQhmIp2ogHadB////D3FqIiBBGXZqrXwiHSAgIBmnckH///8PcUH///8PakEZdq2EIhkgHUI3iCIdiCAZQgGDhCAiIC5yQRB1IiBBf3OsgyIZQgKIIBggH4VCgICAgICAgICAf4OEQsgBIBlCB4OIQgGDfCAlICFqIB2naiIhQcwXcyAgcSAhc0G0CGqtQjSGfCIYQv///////////wCDfSIdQn98IBqDIB2EQj+HIBogGIWDIh0gGoUiH0I0iCIap0H/D3EiIUH/D2pBC3atQjeGIB9CA4ZC+P///////z+DhEIAICEgHSAYhSIYQjSIIh2nQf8PcSIiayIgQQV2QQFxrX0iGUKBgICAEINCAYUgIEEfca0iG4ZCf3wiHCAiQf8PakELdq1CN4YgGEIDhkL4////////P4OEICBBRGpBEHWsgyIYgyAcfCAYhCIYQiCIIBiFIBmDIBiFIBuIIhggGEIBhkIAIBogHYVCC4h9g318IhpCAYQQhYCAgAAhICATIABGDQggASAAaiIjIBZC////////////AIMgJkIghiAmhUIAIBVBBXatfYMgJoUgFUEfca2GIhhCC4ggKkKAgICAgICAgIB/g4QgJCAVa0EHaiAYQj+Hp3GtQjSGfELIASAYQv8Dg0L/A3wgGIRCCYhCB4OIQgGDfCIdQv///////////wCDfSIYQn98IBaDIBiEQj+HIiggHSAWhYMiGCAWhSIZQjSIIhunQf8PcSIVQf8PakELdq1CN4YgGUIDhkL4////////P4OEQgAgFSAYIB2FIhhCNIgiHKdB/w9xIiJrIiRBBXZBAXGtfSIeQoGAgIAQg0IBhSAkQR9xrSImhkJ/fCInICJB/w9qQQt2rUI3hiAYQgOGQvj///////8/g4QgJEFEakEQdayDIhiDICd8IBiEIhhCIIggGIUgHoMgGIUgJogiGCAYQgGGQgAgGyAchUILiH2DfXwiGEIghiAYhUIAIBhCAYQQhYCAgAAiJEEFdq19gyAYhSAkQR9xrYYiGEILiCAZQoCAgICAgICAgH+DhCAVICRrQQdqIBhCP4enca1CNIZ8QsgBIBhC/wODQv8DfCAYhEIJiEIHg4hCAYN8NwMAIAcgCWoiJCACTw0JIBAgAGoiIiAXQv///////////wCDIBpCIIYgGoVCACAgQQV2rX2DIBqFICBBH3GthiIYQguIIB9CgICAgICAgICAf4OEICEgIGtBB2ogGEI/h6dxrUI0hnxCyAEgGEL/A4NC/wN8IBiEQgmIQgeDiEIBg3wiGkL///////////8Ag30iGEJ/fCAXgyAYhEI/hyInIBogF4WDIhggF4UiH0I0iCIZp0H/D3EiFUH/D2pBC3atQjeGIB9CA4ZC+P///////z+DhEIAIBUgGCAahSIYQjSIIhunQf8PcSIhayIgQQV2QQFxrX0iHEKBgICAEINCAYUgIEEfca0iHoZCf3wiJiAhQf8PakELdq1CN4YgGEIDhkL4////////P4OEICBBRGpBEHWsgyIYgyAmfCAYhCIYQiCIIBiFIByDIBiFIB6IIhggGEIBhkIAIBkgG4VCC4h9g318IhhCIIYgGIVCACAYQgGEEIWAgIAAIiBBBXatfYMgGIUgIEEfca2GIhhCC4ggH0KAgICAgICAgIB/g4QgFSAga0EHaiAYQj+Hp3GtQjSGfELIASAYQv8Dg0L/A3wgGIRCCYhCB4OIQgGDfDcDACASIABGDQogI0EIaiAoIB1CgICAgICAgICAf4UiHSAWhYMiHyAWhSIYQjSIIhmnQf8PcSIVQf8PakELdq1CN4YgGEIDhkL4////////P4OEQgAgFSAfIB2FIhZCNIgiHadB/w9xIiFrIiBBBXZBAXGtfSIfQoGAgIAQg0IBhSAgQR9xrSIbhkJ/fCIcICFB/w9qQQt2rUI3hiAWQgOGQvj///////8/g4QgIEFEakEQdayDIhaDIBx8IBaEIhZCIIggFoUgH4MgFoUgG4giFiAWQgGGQgAgGSAdhUILiH2DfXwiFkIghiAWhUIAIBZCAYQQhYCAgAAiIEEFdq19gyAWhSAgQR9xrYYiFkILiCAYQoCAgICAgICAgH+DhCAVICBrQQdqIBZCP4enca1CNIZ8QsgBIBZC/wODQv8DfCAWhEIJiEIHg4hCAYN8NwMAICRBAWoiFSACTw0CICJBCGogJyAaQoCAgICAgICAgH+FIhYgF4WDIhggF4UiF0I0iCIap0H/D3EiFUH/D2pBC3atQjeGIBdCA4ZC+P///////z+DhEIAIBUgGCAWhSIWQjSIIhinQf8PcSIhayIgQQV2QQFxrX0iHUKBgICAEINCAYUgIEEfca0iH4ZCf3wiGSAhQf8PakELdq1CN4YgFkIDhkL4////////P4OEICBBRGpBEHWsgyIWgyAZfCAWhCIWQiCIIBaFIB2DIBaFIB+IIhYgFkIBhkIAIBogGIVCC4h9g318IhZCIIYgFoVCACAWQgGEEIWAgIAAIiBBBXatfYMgFoUgIEEfca2GIhZCC4ggF0KAgICAgICAgIB/g4QgFSAga0EHaiAWQj+Hp3GtQjSGfELIASAWQv8Dg0L/A3wgFoRCCYhCB4OIQgGDfDcDACADQQhqIQMgBUEIaiEFIAlBAmohCSAAQRBqIQAgCCAUQQFqIhRHDQALCw8LIBUgAkHoo8OAABCIgICAAAALIAQgBEHoosKAABCIgICAAAALIBUgBEH4osKAABCIgICAAAALIAYgBkGIo8KAABCIgICAAAALIBUgBkGYo8KAABCIgICAAAALIBVBgBBBqKPDgAAQiICAgAAACyAJIAJBuKPDgAAQiICAgAAACyAkIAJByKPDgAAQiICAgAAACyAJQQFqIAJB2KPDgAAQiICAgAAAC4kPCgl/CH4FfwJ+AX8FfgR/An4BfwJ+QQAhBUEAIARBASAAQX9qdCIGayIAIAAgBEsbIQdBACACIAZrIgAgACACSxshCCACQQN0IQkgBEEDdCEKIAEgBkEDdCIAaiELIAMgAGohDEEAIQACQAJAAkACQANAIAkgBUYNAiAGIABqIQ0gCCAARg0DIAogBUYNBCAHIABGDQEgASAFaiINIAMgBWopAwAiDkIZiEL///8/g0KAgIDAAIQiDyANKQMAIhBCGYhC////P4NCgICAwACEIhF+IA8gEEL///8PgyISfiITQhmIpyAOQv///w+DIhQgEX4iFUIZiKdqIBWnQf///w9xIBQgEn4iFUIZiKdqIBOnQf///w9xaiINQRl2aq18IhMgDSAVp3JB////D3FB////D2pBGXathCIVIBNCN4giE4ggFUIBg4QgDkI0iKdB/w9xIhZBf2oiFyAQQjSIp0H/D3EiDUF/aiIYckEQdSIZQX9zrIMiFUICiCAOIBCFQoCAgICAgICAgH+DhELIASAVQgeDiEIBg3wgFkHMb2oiGiANaiATp2oiFkHMF3MgGXEgFnNBtAhqrUI0hnwiG0L///////////8AgyAMIAVqKQMAIhNCGYhC////P4NCgICAwACEIhwgCyAFaiIdKQMAIhVCGYhC////P4NCgICAwACEIh5+IBwgFUL///8PgyIffiIgQhmIpyATQv///w+DIiEgHn4iIkIZiKdqICKnQf///w9xICEgH34iIkIZiKdqICCnQf///w9xaiIWQRl2aq18IiAgFiAip3JB////D3FB////D2pBGXathCIiICBCN4giIIggIkIBg4QgE0I0iKdB/w9xIhlBf2oiIyAVQjSIp0H/D3EiFkF/aiIkckEQdSIlQX9zrIMiIkICiCATIBWFQoCAgICAgICAgH+DhELIASAiQgeDiEIBg3wgGUHMb2oiJiAWaiAgp2oiGUHMF3MgJXEgGXNBtAhqrUI0hnwiIEL///////////8Ag30iIkJ/fCAbgyAihEI/hyAgQoCAgICAgICAgH+FIiIgG4WDIicgG4UiIEI0iCIop0H/D3EiGUH/D2pBC3atQjeGICBCA4ZC+P///////z+DhEIAIBkgJyAihSIbQjSIIiKnQf8PcSIpayIlQQV2QQFxrX0iJ0KBgICAEINCAYUgJUEfca0iKoZCf3wiKyApQf8PakELdq1CN4YgG0IDhkL4////////P4OEICVBRGpBEHWsgyIbgyArfCAbhCIbQiCIIBuFICeDIBuFICqIIhsgG0IBhkIAICggIoVCC4h9g318IhtCIIYgG4VCACAbQgGEEIWAgIAAIiVBBXatfYMgG4UgJUEfca2GIhtCC4ggIEKAgICAgICAgIB/g4QgGSAla0EHaiAbQj+Hp3GtQjSGfELIASAbQv8Dg0L/A3wgG4RCCYhCB4OIQgGDfDcDACAdIBwgEX4gHCASfiIbQhmIpyAhIBF+IhFCGYinaiARp0H///8PcSAhIBJ+IhFCGYinaiAbp0H///8PcWoiGUEZdmqtfCISIBkgEadyQf///w9xQf///w9qQRl2rYQiESASQjeIIhKIIBFCAYOEICMgGHJBEHUiGUF/c6yDIhFCAoggEyAQhUKAgICAgICAgIB/g4RCyAEgEUIHg4hCAYN8ICYgDWogEqdqIg1BzBdzIBlxIA1zQbQIaq1CNIZ8IhBC////////////AIMgDyAefiAPIB9+IhNCGYinIBQgHn4iD0IZiKdqIA+nQf///w9xIBQgH34iD0IZiKdqIBOnQf///w9xaiINQRl2aq18IhMgDSAPp3JB////D3FB////D2pBGXathCIPIBNCN4giE4ggD0IBg4QgFyAkckEQdSINQX9zrIMiD0ICiCAOIBWFQoCAgICAgICAgH+DhELIASAPQgeDiEIBg3wgGiAWaiATp2oiFkHMF3MgDXEgFnNBtAhqrUI0hnwiDkL///////////8Ag30iE0J/fCAQgyAThEI/hyAQIA6FgyITIBCFIhBCNIgiFadB/w9xIg1B/w9qQQt2rUI3hiAQQgOGQvj///////8/g4RCACANIBMgDoUiDkI0iCITp0H/D3EiGWsiFkEFdkEBca19Ig9CgYCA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ChCPgICAACAJIB0gChC5gICAACAJIB4gChC5gICAAEEAIQIgCiEIIBAhBSAdIQRBACEAA0AgBS8BACAEKQMAIgxCP4ciDSANQsgBIAxCCoZCgPj///////8/g0KAgICAgICAgMAAhEH9ByAMQjSIpyIDQf8PcWtBDnWsgyIMQiCGIAyFQgBBPSADayIDQT9xIgdBP3MiBkEFdq19gyAMhSAGQR9xrYYiDkL//////////z+DQv//////////P3xCPoggDkI9iISIQgGDIAxCIIggDIVCACAHQQV2rX2DIAyFIANBH3GtiHyFfadqwSIDQcgGaiACckHIBiADa3IgAyADbCAAaiIAciECIAVBAmohBSAEQQhqIQQgCEF/aiIIDQALIAohBCAeIQMgESEFIDUNFwNAIAUgAykDACIMQj+HIg0gDULIASAMQgqGQoD4////////P4NCgICAgICAgIDAAIRB/QcgDEI0iKciCEH/D3FrQQ51rIMiDEIghiAMhUIAQT0gCGsiCEE/cSIHQT9zIgZBBXatfYMgDIUgBkEfca2GIg5C//////////8/g0L//////////z98Qj6IIA5CPYiEiEIBgyAMQiCIIAyFQgAgB0EFdq19gyAMhSAIQR9xrYh8hX2nIgg7AQAgCMEiCCAIbCAAaiIAIAJyIQIgA0EIaiEDIAVBAmohBSAEQX9qIgQNAAsgNg0VAkACQCACQR91IAByICYoAgBLDQBBACEFQQAhAkEAIQNBACEIA0AgESAIQQF0ai4BACIEQRB1IgAgBHMgAGsiBEHIBksNASAIQQFqIQhBASAEQQd2IANqIgdBCGp0IAJyIARBAXRB/gFxIABrIAN0ciECIAVB8QQgBUHxBEsbIQQgB0EJaiEDA0AgBCAFIgBGDQIgAEHrvsOAAGogAjoAACACQQh2IQIgAEEBaiEFIANBeGoiA0EHSw0ACyAIIApHDQALAkAgA0UNACAFQfEETw0BIAUgAjoA677DgAAgAEECaiEFCwJAIAVB8ARLDQBB8QQgBWsiAkUNACAFQeu+w4AAakEAIAL8CwALQQAgCUEwcjoAwr7DgABBw77DgAAgAUGgww5qQSj8CgAADAELIDhB/wFxQRpJDQELC0EAQgA3AtzFw4AAQQBCADcC5MXDgABBAEIANwLsxcOAAEEAQgA3AvTFw4AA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LadB////D3FqIh9BGXZqrXwiLSAfIC+nckH///8PcUH///8PakEZdq2EIi8gLUI3iCItiCAvQgGDhCAlQjSIp0H/D3EiKkF/aiIwIBpyQRB1Ih9Bf3OsgyIvQgKIICUgFIVCgICAgICAgICAf4OEQsgBIC9CB4OIQgGDfCAqIBtqIC2naiIxQcwXcyAfcSAxc0G0CGqtQjSGfCItQv///////////wCDfSIvQn98ICeDIC+EQj+HIC1CgICAgICAgICAf4UiLyAnhYMiMiAnhSItQjSIIjOnQf8PcSIxQf8PakELdq1CN4YgLUIDhkL4////////P4OEQgAgMSAyIC+FIidCNIgiL6dB/w9xIjRrIh9BBXZBAXGtfSIyQoGAgIAQg0IBhSAfQR9xrSI1hkJ/fCI2IDRB/w9qQQt2rUI3hiAnQgOGQvj///////8/g4QgH0FEakEQdayDIieDIDZ8ICeEIidCIIggJ4UgMoMgJ4UgNYgiJyAnQgGGQgAgMyAvhUILiH2DfXwiJ0IBhBCFgICAACEfICQgGH4gJCAVfiIkQhmIpyAmIBh+Ii9CGYinaiAvp0H///8PcSAmIBV+IiZCGYinaiAkp0H///8PcWoiNEEZdmqtfCIkIDQgJqdyQf///w9xQf///w9qQRl2rYQiJiAkQjeIIiSIICZCAYOEICkgGnJBEHUiKUF/c6yDIiZCAoggIyAUhUKAgICAgICAgIB/g4RCyAEgJkIHg4hCAYN8ICggG2ogJKdqIihBzBdzIClxIChzQbQIaq1CNIZ8IiNC////////////AIMgLCAZfiAsIBd+IiRCGYinIC4gGX4iJkIZiKdqICanQf///w9xIC4gF34iJkIZiKdqICSnQf///w9xaiIoQRl2aq18IiQgKCAmp3JB////D3FB////D2pBGXathCImICRCN4giJIggJkIBg4QgMCAcckEQdSIoQX9zrIMiJkICiCAlIBaFQoCAgICAgICAgH+DhELIASAmQgeDiEIBg3wgKiAdaiAkp2oiKkHMF3MgKHEgKnNBtAhqrUI0hnwiJUL///////////8Ag30iJEJ/fCAjgyAkhEI/hyAlICOFgyIkICOFIixCNIgiJqdB/w9xIipB/w9qQQt2rUI3hiAsQgOGQvj///////8/g4RCACAqICQgJYUiI0I0iCIlp0H/D3EiKWsiKEEFdkEBca19IiRCgYCAgBCDQgGFIChBH3GtIi6GQn98Ii8gKUH/D2pBC3atQjeGICNCA4ZC+P///////z+DhCAoQURqQRB1rIMiI4MgL3wgI4QiI0IgiCAjhSAkgyAjhSAuiCIjICNCAYZCACAmICWFQguIfYN9fCIlQgGEEIWAgIAAISggEyATKQMAIiNC////////////AIMgJ0IghiAnhUIAIB9BBXatfYMgJ4UgH0Efca2GIiRCC4ggLUKAgICAgICAgIB/g4QgMSAfa0EHaiAkQj+Hp3GtQjSGfELIASAkQv8Dg0L/A3wgJIRCCYhCB4OIQgGDfCIkQv///////////wCDfSImQn98ICODICaEQj+HIi4gJCAjhYMiJiAjhSInQjSIIi2nQf8PcSIfQf8PakELdq1CN4YgJ0IDhkL4////////P4OEQgAgHyAmICSFIiZCNIgiL6dB/w9xIilrIjFBBXZBAXGtfSIyQoGAgIAQg0IBhSAxQR9xrSIzhkJ/fCI1IClB/w9qQQt2rUI3hiAmQgOGQvj///////8/g4QgMUFEakEQdayDIiaDIDV8ICaEIiZCIIggJoUgMoMgJoUgM4giJiAmQgGGQgAgLSAvhUILiH2DfXwiJkIghiAmhUIAICZCAYQQhYCAgAAiMUEFdq19gyAmhSAxQR9xrYYiJkILiCAnQoCAgICAgICAgH+DhCAfIDFrQQdqICZCP4enca1CNIZ8QsgBICZC/wODQv8DfCAmhEIJiEIHg4hCAYN8NwMAICAgISAhICFC////////////AIMgJUIghiAlhUIAIChBBXatfYMgJYUgKEEfca2GIiVCC4ggLEKAgICAgICAgIB/g4QgKiAoa0EHaiAlQj+Hp3GtQjSGfELIASAlQv8Dg0L/A3wgJYRCCYhCB4OIQgGDfCIlQv///////////wCDfSImQn98gyAmhEI/hyIsICUgIYWDIiaFIidCNIgiLadB/w9xIh9B/w9qQQt2rUI3hiAnQgOGQvj///////8/g4RCACAfICYgJYUiJkI0iCIvp0H/D3EiKmsiKEEFdkEBca19IjJCgYCAgBCDQgGFIChBH3GtIjOGQn98IjUgKkH/D2pBC3atQjeGICZCA4ZC+P///////z+DhCAoQURqQRB1rIMiJoMgNXwgJoQiJkIgiCAmhSAygyAmhSAziCImICZCAYZCACAtIC+FQguIfYN9fCImQiCGICaFQgAgJkIBhBCFgICAACIoQQV2rX2DICaFIChBH3GthiImQguIICdCgICAgICAgICAf4OEIB8gKGtBB2ogJkI/h6dxrUI0hnxCyAEgJkL/A4NC/wN8ICaEQgmIQgeDiEIBg3w3AwAgIiAjIC4gIyAkQoCAgICAgICAgH+FIiaFgyInhSIkQjSIIi6nQf8PcSIfQf8PakELdq1CN4YgJEIDhkL4////////P4OEQgAgHyAnICaFIiNCNIgiJqdB/w9xIiprIihBBXZBAXGtfSInQoGAgIAQg0IBhSAoQR9xrSIthkJ/fCIvICpB/w9qQQt2rUI3hiAjQgOGQvj///////8/g4QgKEFEakEQdayDIiODIC98ICOEIiNCIIggI4UgJ4MgI4UgLYgiIyAjQgGGQgAgLiAmhUILiH2DfXwiI0IghiAjhUIAICNCAYQQhYCAgAAiKEEFdq19gyAjhSAoQR9xrYYiI0ILiCAkQoCAgICAgICAgH+DhCAfIChrQQdqICNCP4enca1CNIZ8QsgBICNC/wODQv8DfCAjhEIJiEIHg4hCAYN8NwMAICsgISAsICEgJUKAgICAgICAgIB/hSIlhYMiJIUiI0I0iCImp0H/D3EiH0H/D2pBC3atQjeGICNCA4ZC+P///////z+DhEIAIB8gJCAlhSIhQjSIIiWnQf8PcSIqayIoQQV2QQFxrX0iJEKBgICAEINCAYUgKEEfca0iJ4ZCf3wiLCAqQf8PakELdq1CN4YgIUIDhkL4////////P4OEIChBRGpBEHWsgyIhgyAsfCAhhCIhQiCIICGFICSDICGFICeIIiEgIUIBhkIAICYgJYVCC4h9g318IiFCIIYgIYVCACAhQgGEEIWAgIAAIihBBXatfYMgIYUgKEEfca2GIiFCC4ggI0KAgICAgICAgIB/g4QgHyAoa0EHaiAhQj+Hp3GtQjSGfELIASAhQv8Dg0L/A3wgIYRCCYhCB4OIQgGDfDcDACATQQhqIRMgBSAeQQFqIh5HDQALCyAMIAdqIQwgDyAHaiEPIBAgB2ohECARIAtqIREgDiAHaiEOIBJBAWoiEiAJRg0GDAELCyAfIAJB5KfDgAAQiICAgAAACyATQYAQQaSnw4AAEIiAgIAAAAsgHyACQbSnw4AAEIiAgIAAAAsgHyACQcSnw4AAEIiAgIAAAAsgHyACQdSnw4AAEIiAgIAAAAsgBkEBaiIGIABHDQALCw8LQfimw4AAQRtBlKfDgAAQqICAgAAAC1gBAX8gAEEfcSEDQQAhAAJAA0AgAiAARg0BIAEgASkDAEKAgICAgICAgIB/hTcDACABQQhqIQEgAEEBaiIAIAN2RQ0ACw8LIAIgAkGEqcOAABCIgICAAAAL0gEBAX8jgICAgABBkAJrIgMkgICAgAAgA0EAQc0B/AsAIAMgAUHAABCVgICAACADQQA6ANABIAMgA0HQAWpBARCVgICAACADQQA6ANABIAMgA0HQAWpBARCVgICAAAJAIAMtAMwBQQFHDQBBgJvAgABBH0HQm8CAABCogICAAAALIANB3MPDgAAgAhCVgICAACADEJaAgIAAIANB0AFqQQBBwAD8CwAgAyADQdABakHAABCrgICAACAAIANB0AFqQcAA/AoAACADQZACaiSAgICAAAvmAQEEfyOAgICAAEHgAWsiBCSAgICAACAEQQhqQQBBzQH8CwAgBEEIaiAAQSgQlYCAgAAgBEEIaiABQcAAEJWAgIAAIARBCGoQloCAgABBACEAA0AgBEEAOwHeASAEQQhqIARB3gFqQQIQq4CAgAACQCAELQDfAUEIdCIFIAQtAN4BIgZyIgdB//8DcSIBQYTgA0sNACACIABBAXRqIAUgBmogAUGA4AAgAUGA4ABJG2tBgOAAaiIBQf//A3FBgeAAcCABayAHajsBACAAQQFqIQALIAAgA0kNAAsgBEHgAWokgICAgAALhgcGBH8DfgJ/An4BfwJ+QQAhA0EAIAJBASAAQX9qdCIEayIAIAAgAksbIQUgBEEDdCEGAkACQANAIAIgA0YNAiAFIANGDQEgAULIASABKQMAIgdCGYhC////P4NCgICAwACEIgggCH4gCCAHQv///w+DIgl+IginQQF0Qf7//x9xIAkgCX4iCUIZiKdqIgBBGXYgCEIYiKdB/v///wFxaq18IgggACAJp3JB////D3FB////D2pBGXathCIJIAhCN4giCIggCUIBg4QgB0I0iKdB/w9xIgBBf2pBEHUiCkF/c6yDIgdCB4OIQgGDIAdCAoh8IABBAXQgCKdqQcxvaiIAQcwXcyAKcSAAc0G0CGqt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IhFCGYinaiAVp0H///8PcWoiGUEZdmqtfCISIBkgEadyQf///w9xQf///w9qQRl2rYQiESASQjeIIhKIIBFCAYOEICMgGHJBEHUiGUF/c6yDIhFCAoggJiAQhUKAgICAgICAgIB/g4RCyAEgEUIHg4hCAYN8ICcgDWogEqdqIg1BzBdzIBlxIA1zQbQIaq1CNIZ8IhBC////////////AIMgDyAefiAPIB9+Ig9CGYinIBQgHn4iEUIZiKdqIBGnQf///w9xIBQgH34iEUIZiKdqIA+nQf///w9xaiINQRl2aq18Ig8gDSARp3JB////D3FB////D2pBGXathCIRIA9CN4giD4ggEUIBg4QgFyAkckEQdSINQX9zrIMiEUICiCAOIBOFQoCAgICAgICAgH+DhELIASARQgeDiEIBg3wgGiAWaiAPp2oiFkHMF3MgDXEgFnNBtAhqrUI0hnwiDkL///////////8Ag30iE0J/fCAQgyAThEI/hyAQIA6FgyITIBCFIhBCNIgiD6dB/w9xIg1B/w9qQQt2rUI3hiAQQgOGQvj///////8/g4RCACANIBMgDoUiDkI0iCITp0H/D3EiGWsiFkEFdkEBca19IhFCgYCAgBCDQgGFIBZBH3GtIhKGQn98IhQgGUH/D2pBC3atQjeGIA5CA4ZC+P///////z+DhCAWQURqQRB1rIMiDoMgFHwgDoQiDkIgiCAOhSARgyAOhSASiCIOIA5CAYZCACAPIBOFQguIfYN9fCIOQiCGIA6FQgAgDkIBhBCFgICAACIWQQV2rX2DIA6FIBZBH3GthiIOQguIIBBCgICAgICAgICAf4OEIA0gFmtBB2ogDkI/h6dxrUI0hnxCyAEgDkL/A4NC/wN8IA6EQgmIQgeDiEIBg3w3AwAgBUEIaiEFIAYgAEEBaiIARw0ACw8LIA0gBEHYpcOAABCIgICAAAALIAIgAkGopcOAABCIgICAAAALIA0gAkG4pcOAABCIgICAAAALIAQgBEHIpcOAABCIgICAAAAL8QIGAX4BfwF+An8EfgJ/IANC////D4MhBCAAQR9xIQUgA0IZiEL///8/g0KAgIDAAIQhBiADQjSIp0H/D3EiAEF/aiEHIABBzG9qIQhBACEAAkADQCACIABGDQEgASABKQMAIglCGYhC////P4NCgICAwACEIgogBn4gCiAEfiIKQhmIpyAJQv///w+DIgsgBn4iDEIZiKdqIAynQf///w9xIAsgBH4iC0IZiKdqIAqnQf///w9xaiINQRl2aq18IgogDSALp3JB////D3FB////D2pBGXathCILIApCN4giCoggC0IBg4QgCUI0iKdB/w9xIg1Bf2ogB3JBEHUiDkF/c6yDIgtCAoggCSADhUKAgICAgICAgIB/g4RCyAEgC0IHg4hCAYN8IAggDWogCqdqIg1BzBdzIA5xIA1zQbQIaq1CNIZ8NwMAIAFBCGohASAAQQFqIgAgBXZFDQALDwsgAiACQdiiwoAAEIiAgIAAAAudHAkSfwd+CH8CfgF/Bn4CfwR+A38CQCAARQ0AQQEgAHQhAwJAIABBAUYNACADQQF2IgRBA3QhBUEBIQZBASEHA0AgBiIIQQF0IQYCQEEBIAAgB2t0IglBAXYiCkUNACAIQQN0IQsgCEEEdCEMIAQgCGoiDUEDdCEOQQAhDyAIIRAgBCERIAEhEkEAIRMCQAJAAkACQANAIBMgCWpBAXQiFEH/D0sNAQJAAkAgCEUNACAUQQN0IhQpA7CjwoAAIhVCgICAgICAgICAf4UhFiAVQv///w+DIRcgFCkDqKPCgAAiGEL///8PgyEZIBVCGYhC////P4NCgICAwACEIRogGEIZiEL///8/g0KAgIDAAIQhGyAVQjSIp0H/D3EiFEF/aiEcIBRBzG9qIR0gGEI0iKdB/w9xIhRBf2ohHiAUQcxvaiEfQQAhICASIRQDQCAPICBqIiEgAk8NBSARICBqIiEgAk8NBiAQICBqIiEgAk8NByANICBqIiEgAk8NAiAUIAVqIiIpAwAhFSAUIA5qIiMpAwAhJCAUIBQpAwAiJUL///////////8AgyAUIAtqIiYpAwAiJ0L///////////8Ag30iKEJ/fCAlgyAohEI/hyIpICcgJYWDIiggJYUiKkI0iCIrp0H/D3EiIUH/D2pBC3atQjeGICpCA4ZC+P///////z+DhEIAICEgKCAnhSIoQjSIIiynQf8PcSItayIuQQV2QQFxrX0iL0KBgICAEINCAYUgLkEfca0iMIZCf3wiMSAtQf8PakELdq1CN4YgKEIDhkL4////////P4OEIC5BRGpBEHWsgyIogyAxfCAohCIoQiCIICiFIC+DICiFIDCIIiggKEIBhkIAICsgLIVCC4h9g318IihCIIYgKIVCACAoQgGEEIWAgIAAIi5BBXatfYMgKIUgLkEfca2GIihCC4ggKkKAgICAgICAgIB/g4QgISAua0EHaiAoQj+Hp3GtQjSGfELIASAoQv8Dg0L/A3wgKIRCCYhCB4OIQgGDfDcDACAiIBUgFSAVQv///////////wCDICRC////////////AIN9IihCf3yDICiEQj+HIisgJCAVhYMiKIUiKkI0iCIsp0H/D3EiIUH/D2pBC3atQjeGICpCA4ZC+P///////z+DhEIAICEgKCAkhSIoQjSIIi+nQf8PcSItayIuQQV2QQFxrX0iMEKBgICAEINCAYUgLkEfca0iMYZCf3wiMiAtQf8PakELdq1CN4YgKEIDhkL4////////P4OEIC5BRGpBEHWsgyIogyAyfCAohCIoQiCIICiFIDCDICiFIDGIIiggKEIBhkIAICwgL4VCC4h9g318IihCIIYgKIVCACAoQgGEEIWAgIAAIi5BBXatfYMgKIUgLkEfca2GIihCC4ggKkKAgICAgICAgIB/g4QgISAua0EHaiAoQj+Hp3GtQjSGfELIASAoQv8Dg0L/A3wgKIRCCYhCB4OIQgGDfDcDACAmICUgKSAlICdCgICAgICAgICAf4UiKIWDIiqFIidCNIgiKadB/w9xIiFB/w9qQQt2rUI3hiAnQgOGQvj///////8/g4RCACAhICogKIUiJUI0iCIop0H/D3EiImsiLkEFdkEBca19IipCgYCAgBCDQgGFIC5BH3GtIiyGQn98Ii8gIkH/D2pBC3atQjeGICVCA4ZC+P///////z+DhCAuQURqQRB1rIMiJYMgL3wgJYQiJUIgiCAlhSAqgyAlhSAsiCIlICVCAYZCACApICiFQguIfYN9fCIlQiCGICWFQgAgJUIBhBCFgICAACIuQQV2rX2DICWFIC5BH3GthiIlQguIICdCgICAgICAgICAf4OEICEgLmtBB2ogJUI/h6dxrUI0hnxCyAEgJUL/A4NC/wN8ICWEQgmIQgeDiEIBg3wiJUIZiEL///8/g0KAgIDAAIQiJyAbfiAnIBl+IipCGYinICVC////D4MiKCAbfiIpQhmIp2ogKadB////D3EgKCAZfiIpQhmIp2ogKqdB////D3FqIiFBGXZqrXwiKiAhICmnckH///8PcUH///8PakEZdq2EIikgKkI3iCIqiCApQgGDhCAlQjSIp0H/D3EiIUF/aiIzIB5yQRB1Ii5Bf3OsgyIpQgKIICUgGIVCgICAgICAgICAf4OEQsgBIClCB4OIQgGDfCAhIB9qICqnaiIiQcwXcyAucSAic0G0CGqtQjSGfCIqQv///////////wCDIBUgKyAVICRCgICAgICAgICAf4UiKYWDIiuFIiRCNIgiLKdB/w9xIi5B/w9qQQt2rUI3hiAkQgOGQvj///////8/g4RCACAuICsgKYUiFUI0iCIpp0H/D3EiLWsiIkEFdkEBca19IitCgYCAgBCDQgGFICJBH3GtIi+GQn98IjAgLUH/D2pBC3atQjeGIBVCA4ZC+P///////z+DhCAiQURqQRB1rIMiFYMgMHwgFYQiFUIgiCAVhSArgyAVhSAviCIVIBVCAYZCACAsICmFQguIfYN9fCIVQiCGIBWFQgAgFUIBhBCFgICAACIiQQV2rX2DIBWFICJBH3GthiIVQguIICRCgICAgICAgICAf4OEIC4gImtBB2ogFUI/h6dxrUI0hnxCyAEgFUL/A4NC/wN8IBWEQgmIQgeDiEIBg3wiFUIZiEL///8/g0KAgIDAAIQiJCAafiAkIBd+IitCGYinIBVC////D4MiKSAafiIsQhmIp2ogLKdB////D3EgKSAXfiIsQhmIp2ogK6dB////D3FqIi5BGXZqrXwiKyAuICynckH///8PcUH///8PakEZdq2EIiwgK0I3iCIriCAsQgGDhCAVQjSIp0H/D3EiLkF/aiI0IBxyQRB1IiJBf3OsgyIsQgKIIBUgFoVCgICAgICAgICAf4OEQsgBICxCB4OIQgGDfCAuIB1qICunaiItQcwXcyAicSAtc0G0CGqtQjSGfCIrQv///////////wCDfSIsQn98ICqDICyEQj+HICtCgICAgICAgICAf4UiLCAqhYMiLyAqhSIrQjSIIjCnQf8PcSIiQf8PakELdq1CN4YgK0IDhkL4////////P4OEQgAgIiAvICyFIipCNIgiLKdB/w9xIjVrIi1BBXZBAXGtfSIvQoGAgIAQg0IBhSAtQR9xrSIxhkJ/fCIyIDVB/w9qQQt2rUI3hiAqQgOGQvj///////8/g4QgLUFEakEQdayDIiqDIDJ8ICqEIipCIIggKoUgL4MgKoUgMYgiKiAqQgGGQgAgMCAshUILiH2DfXwiKkIghiAqhUIAICpCAYQQhYCAgAAiLUEFdq19gyAqhSAtQR9xrYYiKkILiCArQoCAgICAgICAgH+DhCAiIC1rQQdqICpCP4enca1CNIZ8QsgBICpC/wODQv8DfCAqhEIJiEIHg4hCAYN8NwMAICMgJyAafiAnIBd+IidCGYinICggGn4iKkIZiKdqICqnQf///w9xICggF34iKEIZiKdqICenQf///w9xaiIiQRl2aq18IicgIiAop3JB////D3FB////D2pBGXathCIoICdCN4giJ4ggKEIBg4QgMyAcckEQdSIiQX9zrIMiKEICiCAlIBaFQoCAgICAgICAgH+DhELIASAoQgeDiEIBg3wgISAdaiAnp2oiIUHMF3MgInEgIXNBtAhqrUI0hnwiJUL///////////8AgyAkIBt+ICQgGX4iJEIZiKcgKSAbfiInQhmIp2ogJ6dB////D3EgKSAZfiInQhmIp2ogJKdB////D3FqIiFBGXZqrXwiJCAhICenckH///8PcUH///8PakEZdq2EIicgJEI3iCIkiCAnQgGDhCA0IB5yQRB1IiFBf3OsgyInQgKIIBUgGIVCgICAgICAgICAf4OEQsgBICdCB4OIQgGDfCAuIB9qICSnaiIuQcwXcyAhcSAuc0G0CGqtQjSGfCIVQv///////////wCDfSIkQn98ICWDICSEQj+HIBUgJYWDIiQgJYUiJUI0iCInp0H/D3EiIUH/D2pBC3atQjeGICVCA4ZC+P///////z+DhEIAICEgJCAVhSIVQjSIIiSnQf8PcSIiayIuQQV2QQFxrX0iKEKBgICAEINCAYUgLkEfca0iKoZCf3wiKSAiQf8PakELdq1CN4YgFUIDhkL4////////P4OEIC5BRGpBEHWsgyIVgyApfCAVhCIVQiCIIBWFICiDIBWFICqIIhUgFUIBhkIAICcgJIVCC4h9g318IhVCIIYgFYVCACAVQgGEEIWAgIAAIi5BBXatfYMgFYUgLkEfca2GIhVCC4ggJUKAgICAgICAgIB/g4QgISAua0EHaiAVQj+Hp3GtQjSGfELIASAVQv8Dg0L/A3wgFYRCCYhCB4OIQgGDfDcDACAUQQhqIRQgCCAgQQFqIiBHDQALCyAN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IARB////AHEhCiABKAIEIQkgASgCACEIAkACQANAIABB//8DcSAGQf//A3FPDQFBASEFIABBAWohACAIIAogCSgCEBGBgICAAICAgIAARQ0ADAILC0EBIQUgCCADIAIgCSgCDBGAgICAAICAgIAADQAgByAGa0H//wNxIQZBACEAA0ACQCAAQf//A3EgBkkNAEEADwtBASEFIABBAWohACAIIAogCSgCEBGBgICAAICAgIAARQ0ACwsgBQs4AgF/AX4jgICAgABBEGsiASSAgICAACAAKQIAIQIgASAANgIMIAEgAjcCBCABQQRqEOKAgIAAAAv0BAEIfyOAgICAAEEQayIEJICAgIAAAkACQAJAIANBAXENACACLQAAIgUNAUEAIQUMAgsgACACIANBAXYgASgCDBGAgICAAICAgIAAIQUMAQsgASgCDCEGQQAhBwNAIAJBAWohCAJAAkACQAJAAkAgBcBBf0oNACAFQf8BcSIJQYABRg0BIAlBwAFHDQMgBCABNgIEIAQgADYCACAEQqCAgIAGNwIIIAMgB0EDdGoiBSgCACAEIAUoAgQRgYCAgACAgICAAEUNAkEBIQUMBgsCQCAAIAggBUH/AXEiBSAGEYCAgIAAgICAgAANACAIIAVqIQIMBAtBASEFDAULAkAgACACQQNqIgUgAi8AASICIAYRgICAgACAgICAAA0AIAUgAmohAgwDC0EBIQUMBAsgB0EBaiEHIAghAgwBC0GggICABiEKAkAgBUEBcUUNACACQQVqIQggAigAASEKC0EAIQkCQAJAIAVBAnENAEEAIQsgCCECDAELIAhBAmohAiAILwAAIQsLAkACQCAFQQRxDQAgAiEIDAELIAJBAmohCCACLwAAIQkLAkACQCAFQQhxDQAgCCECDAELIAhBAmohAiAILwAAIQcLAkAgBUEQcUUNACADIAtB//8DcUEDdGovAQQhCwsCQCAFQSBxRQ0AIAMgCUH//wNxQQN0ai8BBCEJCyAEIAk7AQ4gBCALOwEMIAQgCjYCCCAEIAE2AgQgBCAANgIAAkAgAyAHQQN0aiIFKAIAIAQgBSgCBBGBgICAAICAgIAARQ0AQQEhBQwDCyAHQQFqIQcLIAItAAAiBQ0AC0EAIQULIARBEGokgICAgAAgBQvlBgILfwF+I4CAgIAAQRBrIgIkgICAgABBCiEDIAAoAgAiBCEFAkAgBEHoB0kNAEEKIQMgBCEFA0AgAkEGaiADaiIGQXxqIAUiACAAQZDOAG4iBUGQzgBsayIHQf//A3FB5ABuIghBAXQvAOSXwIAAOwAAIAZBfmogByAIQeQAbGtB//8DcUEBdC8A5JfAgAA7AAAgA0F8aiEDIABB/6ziBEsNAAsLAkACQCAFQQlLDQAgBSEADAELIAJBBmogA0F+aiIDaiAFIAVB//8DcUHkAG4iAEHkAGxrQf//A3FBAXQvAOSXwIAAOwAACwJAAkAgBEUNACAARQ0BCyACQQZqIANBf2oiA2ogAEEBdC0A5ZfAgAA6AAALQStBfyABKAIIIgBBgICAAXEiBRshBCAAQYCAgARxQRd2IQkgAkEGaiADaiEKAkACQCAFQRV2QQogA2siC2oiByABLwEMIghPDQACQAJAAkAgAEGAgIAIcQ0AIAggB2shDEEAIQNBACEIAkACQAJAIABBHXZBA3EOBAIAAQACCyAMIQgMAQsgDEH+/wNxQQF2IQgLIABB////AHEhByABKAIEIQYgASgCACEFA0AgA0H//wNxIAhB//8DcU8NAkEBIQAgA0EBaiEDIAUgByAGKAIQEYGAgIAAgICAgABFDQAMBQsLIAEgASkCCCINp0GAgID/eXFBsICAgAJyNgIIQQEhAEEAIQMgASgCACIFIAEoAgQiBiAEIAlBABDEgICAAA0DIAggB2tB//8DcSEHA0AgA0H//wNxIAdPDQJBASEAIANBAWohAyAFQTAgBigCEBGBgICAAICAgIAARQ0ADAQLC0EBIQAgBSAGIAQgCUEAEMSAgIAADQIgBSAKIAsgBigCDBGAgICAAICAgIAADQIgDCAIa0H//wNxIQhBACEDA0ACQCADQf//A3EgCEkNAEEAIQAMBAtBASEAIANBAWohAyAFIAcgBigCEBGBgICAAICAgIAARQ0ADAMLC0EBIQAgBSAKIAsgBigCDBGAgICAAICAgIAADQEgASANNwIIQQAhAAwBC0EBIQAgASgCACIDIAEoAgQiBSAEIAlBABDEgICAAA0AIAMgCiALIAUoAgwRgICAgACAgICAACEACyACQRBqJICAgIAAIAALRgACQCACQX9GDQAgACACIAEoAhARgYCAgACAgICAAEUNAEEBDwsCQCADDQBBAA8LIAAgAyAEIAEoAgwRgICAgACAgICAAAtSAQF/I4CAgIAAQRBrIgAkgICAgAAgAEEcNgIEIABB/KvDgAA2AgAgAEGCgICAAK1CIIYgAK2ENwMIQdGEwIAAIABBCGpBmKzDgAAQgoCAgAAAC3ABAn8CQAJAIABBfGooAgAiAkF4cSIDQQRBCCACQQNxIgIbIAFqSQ0AAkAgAkUNACADIAFBJ2pLDQILIAAQx4CAgAAPC0H8qsOAAEEuQayrw4AAEKiAgIAAAAtBvKvDgABBLkHsq8OAABCogICAAAAL5gYBBH8gAEF4aiIBIABBfGooAgAiAkF4cSIAaiEDAkACQCACQQFxDQAgAkECcUUNASABKAIAIgIgAGohAAJAIAEgAmsiAUEAKAK4ycOAAEcNACADKAIEQQNxQQNHDQFBACAANgKwycOAACADIAMoAgRBfnE2AgQgASAAQQFyNgIEIAMgADYCAA8LIAEgAhDvgICAAAsCQAJAAkACQAJAAkACQAJAIAMoAgQiAkECcQ0AIANBACgCvMnDgABGDQIgA0EAKAK4ycOAAEYNAyADIAJBeHEiAhDvgICAACABIAIgAGoiAEEBcjYCBCABIABqIAA2AgAgAUEAKAK4ycOAAEcNAUEAIAA2ArDJw4AADwsgAyACQX5xNgIEIAEgAEEBcjYCBCABIABqIAA2AgALIABBgAJJDQQgASAAEPWAgIAAQQBBACgC0MnDgABBf2oiATYC0MnDgAAgAQ0GQQAoApjHw4AAIgANAkH/HyEBDAMLQQAgATYCvMnDgABBAEEAKAK0ycOAACAAaiIANgK0ycOAACABIABBAXI2AgQCQCABQQAoArjJw4AARw0AQQBBADYCsMnDgABBAEEANgK4ycOAAAsgAEEAKALIycOAACICTQ0FQQAoArzJw4AAIgBFDQVBACgCtMnDgAAiBEEpSQ0EQZDHw4AAIQEDQAJAIAEoAgAiAyAASw0AIAAgAyABKAIEakkNBgsgASgCCCEBDAALC0EAIAE2ArjJw4AAQQBBACgCsMnDgAAgAGoiADYCsMnDgAAgASAAQQFyNgIEIAEgAGogADYCAA8LQQAhAQNAIAFBAWohASAAKAIIIgANAAsgAUH/HyABQf8fSxshAQtBACABNgLQycOAAA8LAkACQEEAKAKoycOAACIDQQEgAEEDdnQiAnENAEEAIAMgAnI2AqjJw4AAIABB+AFxQaDHw4AAaiIAIQMMAQsgAEH4AXEiAEGgx8OAAGohAyAAQajHw4AAaigCACEACyADIAE2AgggACABNgIMIAEgAzYCDCABIAA2AggPCwJAAkBBACgCmMfDgAAiAA0AQf8fIQEMAQtBACEBA0AgAUEBaiEBIAAoAggiAA0ACyABQf8fIAFB/x9LGyEBC0EAIAE2AtDJw4AAIAQgAk0NAEEAQX82AsjJw4AACwvhDAMZfgF/GH4gACkDoAFCf4UhASAAKQOIAUJ/hSECIAApA2BCf4UhAyAAKQNAQn+FIQQgACkDEEJ/hSEFIAApAwhCf4UhBiAAKQPAASEHIAApA7gBIQggACkDsAEhCSAAKQOoASEKIAApA5gBIQsgACkDkAEhDCAAKQOAASENIAApA3ghDiAAKQNwIQ8gACkDaCEQIAApA1ghESAAKQNQIRIgACkDSCETIAApAzghFCAAKQMwIRUgACkDKCEWIAApAyAhFyAAKQMYIRggACkDACEZQcB+IRoDQCAHIBEgDYUiGyAKhSAGIBWFIhyFQgGJhSAPIAuFIh2FIBcgE4UiHoUiHyAOhUIpiSIgIAEgAyAChSIhIAmFIAUgFIUiIoVCAYmFIBIgDoUiDoUgGSAWhSIjhSIkIAqFQgKJIiUgCiAQIAyFIiYgCIUgGCAEhSInhUIBiYUgG4UgHIUiCiAFhUI+iSIbhIUiHCAIIA4gAYUgI4VCAYmFICaFICeFIgUgD4VCJ4kiDyAJIB0gB4UgHoVCAYmFICGFICKFIg4gBIVCN4kiHkJ/hSIhgyAbhSIdIAUgF4VCG4kiBCAfIBaFQiSJIhYgJCARhUIKiSIRg4UiIyAkIAaFQgGJIgYgCiAUhUIGiSIUIA4gEIVCGYkiEISFIiaFIiKFICQgFYVCLIkiFSAKIAOFQiuJIgOEIBpB8JrAgABqKQMAhSAfIBmFIheFIicgBSAThUIUiSITIB8gEoVCA4kiEoQgDiAYhUIciSIYhSIohSIphUIBiYUgBCAOIAiFQjiJIgiDIAogAoVCD4kiGUJ/hSIqhSIrIB8gAYVCEokiASAGhCAFIAuFQgiJIixCf4UiLYUiLoUiL4UgBSAHhUIOiSIFIBeEIA4gDIVCFYkiDoUiDCAkIA2FQi2JIgcgCiAJhUI9iSIkIBiEhSIwhSIKhSIfICUgGyAeg4UiCYVCDokiCyAPICAgJYOFIgIgBCAWhCAIhSIEIAEgBiAUg4UiBoUiMSAJhSATIBiDICSFIg0gBSAXIBWDhSIXhSIYhUIBiYUgASAtgyAQhSIBIBEgCCAqhIUiHoUiKoUgBSAOgyADhSItIBIgByAkQn+FhIUiJYUiMoUiJCArhUIViSIIgyATIBIgB4OFIgcgFSAOIANCf4WEhSIShSAPICCEICGFIhWFICwgEIMgFIUiECAWIBEgGYSFIhSFhSIWIC8gHIUgCoVCAYmFIgogAYVCK4kiGYUhBSAfIA2FQhSJIg4gJCAMhUIciSIDgyAKIAKFQj2JIg2FIRMgHyAEhUIIiSIrICQgLoVCGYkiD4MgCiAlhUIGiSIghSERIB8gF4VCG4kiJSAkIByFQjiJIhuDIAogHoVCD4kiLEJ/hSIXhSEMIB8gBoVCJ4kiHCAkIDCFQjeJIi5Cf4UiL4MgCiAthUI+iSIehSEBICIgKiAChSAyhUIBiYUgHYUgKYUiHyAHhUIsiSIhIAggGUJ/hYSFIQYgCyAnIAkgFkIBiYUgMYUgGIUiJIUiIoQgCIUhGCAfIBSFQi2JIgogDSADhIUhBCAfIBKFQgGJIgggICAPhIUhEiAfIBCFQgqJIgkgGyAXhIUhAiAfIBWFQgKJIh8gHiAug4UhByALICEgIoOFIRcgDiAkICaFQgOJIguEIAOFIRYgDiAKIAuDhSEVIAogDUJ/hYQgC4UhFCAkIB2FQhKJIgogK0J/hSIOgyAPhSEDIAggCoQgDoUhECAIICCDIAqFIQ8gJSAJICQgKIVCJIkiCoOFIQ4gCSAshCAKhSENICUgCoQgG4UhCyAcICQgI4VCKYkiJIQgL4UhCiAcIB8gJIOFIQkgHyAehCAkhSEIIBpB+JrAgABqKQMAICEgGYSFICKFIRkgGkEQaiIaDQALIAAgBzcDwAEgACAINwO4ASAAIAk3A7ABIAAgCjcDqAEgACALNwOYASAAIAw3A5ABIAAgDTcDgAEgACAONwN4IAAgDzcDcCAAIBA3A2ggACARNwNYIAAgEjcDUCAAIBM3A0ggACAUNwM4IAAgFTcDMCAAIBY3AyggACAXNwMgIAAgGDcDGCAAIBk3AwAgACABQn+FNwOgASAAIAJCf4U3A4gBIAAgA0J/hTcDYCAAIARCf4U3A0AgACAFQn+FNwMQIAAgBkJ/hTcDCAuAAQEBfyOAgICAAEEQayIGJICAgIAAIAZBCGogAiADIAEQgYCAgAACQCAEIAEgBigCDCAGKAIIIgJrIgNrSw0AAkAgA0ECdCIBRQ0AIAAgBEECdGogACACQQJ0aiAB/AoAAAsgBkEQaiSAgICAAA8LQcy/wIAAQSsgBRCCgICAAAAL3gEAAkACQAJAIANB/wNNDQAgA0H/B00NASADQf8LTQ0CIAAgAhDXgICAACABIAJBgBBqIgAQ14CAgABBCUGx3svVBkGBsP//B0H/r//NByACQYAgaiIDQYAEENSAgIAAQQkgAkGABCADQYAEQYGw//8HQf+v/80HENKAgIAAQQkgAEGABCADQYAEQYGw//8HQf+v/80HENKAgIAADwtB4KnDgABBE0Gw/cCAABCCgICAAAALQeCpw4AAQRNBwP3AgAAQgoCAgAAAC0HgqcOAAEETQdD9wIAAEIKAgIAAAAvoEQQbfwJ+Bn8BfgJAAkACQAJAAkACQAJAAkACQAJAAkAgAEEKSw0AIABBCkYNCSABIAJBACAAQQJ0IgMoAoTAwIAAIgRBAkEJIABrIgVBH3EiBnRsIgcgA0GEwMCAAGooAgQiCEEBIAV0IglBfnFsQdDAwIAAEMmAgIAAIAIgCCAJQQF2IgpsIgtJDQEgAiALayIAIAtJDQIgACALayIAIAdJDQMgByAEIAZ0IgxJDQQgACAHayINIAlJDQogASALQQJ0IgBqIABqIg4gB0ECdGohDyAHIAxrIRAgDiAMQQJ0aiERIAtBA3QiEiAMQQJ0aiETIARBASAEQQFLGyEUIApBAnQhFSALQQJ0IRZBACEXQQAhGEEAIRkCQAJAAkADQCAZQbQCRg0LIBkgBnQhGiAZQRhsIgBBwMHAgABqIRsgACgCxMHAgAAhAyAAKALAwcCAACECAkACQCAKRQ0AIBIgGkECdCIAaiEcIBMgAGohHSAbNQIIIR4gAq0hHyAKISAgGiEAIBYhISAXISIgGCEjA0AgACAMTw0CIABBAWoiJCAMTw0EICMgC08NBSABICJqIAMgAyABIBxqIiVBBGo1AgAgJTUCAH4iJqdsrSAffiAmfEIgiKciJSAlIAJrIiUgJUEASButIB5+IianbK0gH34gJnxCIIinIiUgJSACayIlICVBAEgbNgIAIAAgEE8NBgJAICQgEEkNACAkIBBBoP3AgAAQiICAgAAACyABICFqIAMgAyABIB1qIiRBBGo1AgAgJDUCAH4iJqdsrSAffiAmfEIgiKciJCAkIAJrIiQgJEEASButIB5+IianbK0gH34gJnxCIIinIiQgJCACayIkICRBAEgbNgIAIBxBCGohHCAdQQhqIR0gAEECaiEAICFBBGohISAiQQRqISIgI0EBaiEjICBBf2oiIA0ACwsgBSAbKAIQIAIgAyAPIAkQ1oCAgAAgDCAaSQ0KIAUgDiAaQQJ0IgBqIAwgGmsgDyAJIAIgAxDRgICAACAQIBpJDQsgBSARIABqIBAgGmsgDyAJIAIgAxDRgICAACAWIBVqIRYgFyAVaiEXIBggCmohGCAZQQFqIhkgFEYNDQwBCwsgACAMQeD8wIAAEIiAgIAAAAsgJCAMQfD8wIAAEIiAgIAAAAsgIyALQYD9wIAAEIiAgIAAAAsgACAQQZD9wIAAEIiAgIAAAAsgAEELQbDAwIAAEIiAgIAAAAtB4KnDgABBE0HgwMCAABCCgICAAAALQeCpw4AAQRNB8MDAgAAQgoCAgAAAC0HgqcOAAEETQYDBwIAAEIKAgIAAAAtB4KnDgABBE0GQwcCAABCCgICAAAALIBogDCAMQcD8wIAAEIqAgIAAAAsgGiAQIBBB0PzAgAAQioCAgAAAC0G0AkG0AkGw/MCAABCIgICAAAALAkAgCCAETQ0AIA4gByAEIAlBAkEBIA8gDRDMgICAAAJAAkAgCSANIAlrSw0AIA8gCUECdCIAaiEaIAdBAnQgAGohJCABIAogBEECdCAIQQJ0amxqIRcgCkECdCEYIAEgBCAKbCIlQQJ0aiEWIAQhGQwBC0HgqcOAAEETQbDBwIAAEIKAgIAAAAsDQAJAAkAgGSIAQbQCRg0AIABBAWohGUEBISNBACAAQRhsIgIoAsjBwIAAIh1BAXFrIAIoAsDBwIAAIgBxIB1qQQF2IQEgAkHAwcCAAGohHCACKALEwcCAACECIACtIR8gBCEDA0ACQCADQQFxRQ0AIAIgI60gAa1+Ih6nbK0gH34gHnxCIIinIiMgIyAAayIjICNBAEgbISMLIANBAXYiA0UNAiACIAGtIh4gHn4iHqdsrSAffiAefEIgiKciASABIABrIgEgAUEASBshAQwACwtBtAJBtAJBoPvAgAAQiICAgAAACyAFIBwoAgwgACACIA8gCRDUgICAAEEAIQEgDiEDIAwhHAJAAkADQCABIAxLDQEgAyAkaiADIBwgBCAJIAAgAiAdICMQz4CAgAA2AgAgA0EEaiEDIBxBf2ohHCAJIAFBAWoiAUcNAAsgBSAaIAkgDyAJIAAgAhDSgICAACAKRQ0BIB2tISZBACEDIAohISAaIQEgFiEiICUhHAJAAkACQANAIAMgCU8NASADQQFqIiAgCU8NAiAcIAtPDQMgIiACIAIgAUEEajUCACABNQIAfiIep2ytIB9+IB58QiCIpyIgICAgAGsiICAgQQBIG60gJn4iHqdsrSAffiAefEIgiKciICAgIABrIiAgIEEASBs2AgAgAUEIaiEBIANBAmohAyAiQQRqISIgHEEBaiEcICFBf2oiIUUNBQwACwsgAyAJQfD7wIAAEIiAgIAAAAsgICAJQYD8wIAAEIiAgIAAAAsgHCALQZD8wIAAEIiAgIAAAAsgASAMIAxBoPzAgAAQioCAgAAAC0EAIQMgGiEBIBEhHCAQISICQAJAA0AgAyAQSw0BIAEgHCAiIAQgCSAAIAIgHSAjEM+AgIAANgIAIAFBBGohASAcQQRqIRwgIkF/aiEiIAkgA0EBaiIDRg0CDAALCyADIBAgEEHg+8CAABCKgICAAAALIAUgGiAJIA8gCSAAIAIQ0oCAgAACQCAKRQ0AIB2tISZBACEDIBohASAXIRxBACEjAkACQANAIAMgCU8NASADQQFqIiIgCU8NAgJAICUgI2oiIiALTw0AIBwgAiACIAFBBGo1AgAgATUCAH4iHqdsrSAffiAefEIgiKciIiAiIABrIiIgIkEASButICZ+Ih6nbK0gH34gHnxCIIinIiIgIiAAayIiICJBAEgbNgIAIAFBCGohASADQQJqIQMgHEEEaiEcIAogI0EBaiIjRg0EDAELCyAiIAtB0PvAgAAQiICAgAAACyADIAlBsPvAgAAQiICAgAAACyAiIAlBwPvAgAAQiICAgAAACyAXIBhqIRcgFiAYaiEWICUgCmohJSAZIAhHDQALCw8LQQtBC0HAwMCAABCIgICAAAALQeCpw4AAQRNBoMHAgAAQgoCAgAAAC7wJBwh/AX4DfwF+CH8CfgJ/AkACQCAHRQ0AIAZBgbD//wc2AgAgAkECSQ0BIANBAnQhCCADIAJsIglBAnQhCkEEIQtBASEMA0ACQAJAIAxBtAJGDQAgDEEBaiENIAwgA2whDiAMQRhsIg81AtTBwIAAIRAgDygCyMHAgAAhESAPKALEwcCAACESIA8oAsDBwIAAIhOtIRRBACEVIAAhFgwBC0G0AkG0AkHQncKAABCIgICAAAALA0AgCSAVbCEXIBVBAWohFSAWIRhBACEZAkACQAJAAkADQCABIBkgF2oiD0kNAiAOIAEgD2siGk8NASAZQQFqIRlBACEbIBIgACAPQQJ0aiIcIA5BAnRqKAIAIBwgGiAMIAMgEyASIBEQ2oCAgABrIg9BH3UgE3EgD2qtIBB+Ih2nbK0gFH4gHXxCIIinIg8gDyATayIPIA9BAEgbrSEeQgAhHSAMIR8gBiEgIBghDwNAIBsgGk8NBCAPIB1C/////w+DIA81AgB8ICA1AgAgHn58Ih2nQf////8HcTYCACAdQh+IIR0gIEEEaiEgIA8gCGohDyAbIANqIRsgH0F/aiIfDQALAkAgGyAaTw0AIBwgG0ECdGogHT4CACAYQQRqIRggGSADRg0FDAELCyAbIBpBkJ7CgAAQiICAgAAACyAOIBpBgJ7CgAAQiICAgAAACyAPIAEgAUHwncKAABCKgICAAAALIBsgGkGgnsKAABCIgICAAAALIBYgCmohFiAVIARHDQALQgAhHSALIRsgBiEPA0AgDyAPNQIAIBR+IB1C/////w+DfCIdp0H/////B3E2AgAgHUIfiCEdIA9BBGohDyAbQXxqIhsNAAsCQCAMIAdGDQAgBiAMQQJ0aiAdPgIAIAtBBGohCyANIQwgDSACRw0BDAMLCyAHIAdB4J3CgAAQiICAgAAAC0EAQQBBoJ3CgAAQiICAgAAACwJAIAVFDQBBACADQQJ0IhxrIRMgAyACbCILQQJ0IQogAkECdCAGakF8aiERIAAgAyACQX9qbCIVQQJ0aiEJQQAhFgNAIAsgFmwhFyAWQQFqIRYgACESIAkhDkEAIQwCQAJAAkACQAJAA0AgASAMIBdqIg9JDQEgAiAHSw0CAkAgAkUNACABIA9rIRlBACEPIBEhICAOIR8gFSEbQQAhGiACIQgDQCAbIBlPDQZBAEEAICAoAgAiGEEBdiAaQR50ciAfKAIAayIaa0EfdiAaQR91ciAPQQFxGyAPciEPICBBfGohICAfIBNqIR8gGyADayEbIBhBAXEhGiAIQX9qIggNAAtBACEgIAIhGiAGIR8gEiEbQQAhCANAICAgGU8NBSAbIBsoAgAgCCAPQR91IB8oAgBxamsiCEH/////B3E2AgAgH0EEaiEfIBsgHGohGyAgIANqISAgCEEfdiEIIBpBf2oiGg0ACwsgEkEEaiESIA5BBGohDiAMQQFqIgwgA0YNBQwACwsgDyABIAFBsJ3CgAAQioCAgAAAC0EAIAIgB0HAncKAABCKgICAAAALICAgGUHQnMKAABCIgICAAAALIBsgGUHgnMKAABCIgICAAAALIAAgCmohACAJIApqIQkgFiAERw0ACwsLigEBA38gAEEQdiIBQX9qQR91IgIgASAAc3EgAXMiAUEIdiIAQX9qQR91IgNBCHEgAkEQcXIgAyAAIAFzcSAAcyIBQQR2IgBBf2pBH3UiAkEEcXIgAiAAIAFzcSAAcyIBQQJ2IgBBf2pBH3UiAkECcXIgAiAAIAFzcSAAcyIAQX1qQQJ2QQIgAGtxaguXAgICfwd+IAEoAgAiCCAHp2wgACgCACIJIAanbGogA2xB/////wdxrSEKIAggBadsIAkgBKdsaiADbEH/////B3GtIQtCACEMQXwhA0IAIQ0DQCAGIAAgA2oiCEEEajUCACIOfiANfCAHIAEgA2oiCUEEajUCACINfnwgAiADakEEajUCACIPIAp+fCEQIAQgDn4gDHwgBSANfnwgDyALfnwhDgJAIANBfEYNACAJIBCnQf////8HcTYCACAIIA6nQf////8HcTYCAAsgEEIfhyENIA5CH4chDCADQQRqIgNBnANHDQALIAEgDT4CnAMgACAMPgKcAyAAIAIgDkI/h6cQ24CAgAAgASACIBBCP4enENuAgIAAC2cAAkAgAg0AQQAPCyAAIAEgAiADIAQgBSAGENqAgIAAIQYCQCADIAJBf2psIgIgAUkNACACIAFBsJ7CgAAQiICAgAAACyAGIAdBACAAIAJBAnRqKAIAQR52a3FrIgJBH3UgBHEgAmoLlAMFAX4BfwF+A38CfiADrSEJAkAgAEEJSw0AIABBdmohCgNAIAQgAq0iCyALfiILp2ytIAl+IAt8QiCIpyICIAIgA2siAiACQQBIGyECIAQgAa0iCyALfiILp2ytIAl+IAt8QiCIpyIMIAwgA2siDCAMQQBIGyEBIApBAWoiCg0ACwsgAEEfcSENQYCAgIB4IANrIQxBCiAAa0EfcSEOQQAgA0EBdGshCiACrSEPIAGtIRBBACECAkACQAJAA0AgAiAOdCIBQYAITw0CIAYgAUEBdC8BwIPBgAAiAU0NAyAFIAFBAnQiAGogCjYCACAIIAFNDQEgByAAaiAMNgIAIAkgBCAMrSAPfiILp2ytfiALfEIgiKciDCAMIANrIgwgDEEASBshDCAJIAQgCq0gEH4iC6dsrX4gC3xCIIinIgogCiADayIKIApBAEgbIQogAkEBaiICIA12RQ0ACw8LIAEgCEHgk8GAABCIgICAAAALIAFBgAhBwJPBgAAQiICAgAAACyABIAZB0JPBgAAQiICAgAAAC6EDBQF+DH8BfgV/AX4CQCAARQ0AIAWtIQdBASEIQQAhCQNAQQAgBEEBIAAgCUF/c2p0IgprIgsgCyAESxshDCAIIg1BAnQhDiANQQN0IQ8gDUEBdCEIIAlBAWohCSABIRBBACERQQAhEgJAAkACQANAIBIgCmohCyASIAxGDQECQAJAIA1FDQAgDSARaiETIAMgC0ECdGo1AgAhFEEAIRUgECELA0AgESAVaiIWIAJPDQUgEyAVaiIWIAJPDQIgC0EAIAsgDmoiFigCACIXIAsoAgAiGGoiGSAZIAVrIhkgGUEASBsiGUEBcWsgBXEgGWpBAXY2AgAgFiAGIBggF2siF0EfdSAFcSAXaq0gFH4iGqdsrSAHfiAafEIgiKciFyAXIAVrIhcgF0EASBs2AgAgC0EEaiELIA0gFUEBaiIVRw0ACwsgECAPaiEQIBEgCGohESASQQFqIhIgCkYNBAwBCwsgFiACQZyawYAAEIiAgIAAAAsgCyAEQfyZwYAAEIiAgIAAAAsgFiACQYyawYAAEIiAgIAAAAsgCSAARw0ACwsLjgMHAX8Bfgt/AX4CfwF+A38CQCAARQ0AQQEgAHQhByAFrSEIQQAhCQNAQQAgBEEBIAl0IgprIgsgCyAESxshDCAHIg1BAnQhDiAJQQFqIQkgDUEBdiIHQQJ0IQ8gASEQQQAhEUEAIRICQAJAAkADQCASIApqIQsgEiAMRg0BAkACQCAHRQ0AIAcgEWohEyADIAtBAnRqNQIAIRRBACEVIBAhCwNAIBEgFWoiFiACTw0FIBMgFWoiFiACTw0CIAsgBiALIA9qIhY1AgAgFH4iF6dsrSAIfiAXfEIgiKciGCAYIAVrIhggGEEASBsiGCALKAIAIhlqIhogGiAFayIaIBpBAEgbNgIAIBYgGSAYayIYQR91IAVxIBhqNgIAIAtBBGohCyAHIBVBAWoiFUcNAAsLIBAgDmohECARIA1qIREgEkEBaiISIApGDQQMAQsLIBYgAkHsmcGAABCIgICAAAALIAsgBEHMmcGAABCIgICAAAALIBYgAkHcmcGAABCIgICAAAALIAkgAEcNAAsLC6sEARN/QQEgAHQhBwJAAkACQAJAAkAgAw0AQQAhAAJAA0AgBiAARg0BIAVCADcDACAFQQhqIQUgByAAQQFqIgBHDQAMAwsLIAYgBkHAlMGAABCIgICAAAALQQAgAiADQX9qIABBH3EiCHQiCWsiACAAIAJLGyEKQQAgBEHDkARsQRV2IgtBYWwgBGoiAEF/akEFdiIEIAByIgBrQR9xIQwgAEF/akEfcSENIABBH3EiDkEfcyEPIAsgBEEBcWsiAEEBaiEQIABB//8DcSERIABBf2pB//8DcSESIAMgAGsiE0F+akEfdSEUIBNBf2pBH3UhFUEAIRYDQCAWQQFqIRdBACELQQAhGEEAIRlBACEAA0AgACAIdCAWaiIEIAJPDQQgASAEQQJ0aigCACIEIAAgEHNBf2pBEHVxIAtyIQsgBCAAIBFzQX9qQRB1cSAYciEYIAQgACASc0F/akEQdXEgGXIhGSADIABBAWoiAEcNAAsgFiAJaiEAIBYgCkYNBCAWIAZGDQIgBSAWQQN0aiAUQQAgASAAQQJ0aigCAEEedmtBAXYiAHEgC3IiBEEBdEGAgICAeHEgBHIgD3QgFSAAcSAYciIEIA52cq1CIIYgE0EfdSAAcSAZciANdiAEIAx0cq2ENwMAIBchFiAXIAdHDQALCw8LIAYgBkHglMGAABCIgICAAAALIAQgAkHwlMGAABCIgICAAAALIAAgAkHQlMGAABCIgICAAAALiwIFAX4BfwF+An8BfiACrSEGAkAgAEEJSw0AIABBdmohBwNAIAMgAa0iCCAIfiIIp2ytIAZ+IAh8QiCIpyIBIAEgAmsiASABQQBIGyEBIAdBAWoiBw0ACwsgAEEfcSEJQQogAGtBH3EhCkEAIAJBAXRrIQcgAa0hC0EAIQECQAJAA0AgASAKdCIAQYAITw0CIAUgAEEBdC8BwIPBgAAiAE0NASAEIABBAnRqIAc2AgAgBiADIAetIAt+IginbK1+IAh8QiCIpyIHIAcgAmsiByAHQQBIGyEHIAFBAWoiASAJdkUNAAsPCyAAIAVBvJrBgAAQiICAgAAACyAAQYAIQayawYAAEIiAgIAAAAu8AgIIfwJ+AkACQAJAAkAgBUUNACAIIAJPDQAgBUF/aiAGbCIKIARPDQEgBkECdCELIAggBWohDCAJQR9xIg1BH3MhDiAAIAggBmwiD0ECdGohEEEAIQlBACADIApBAnRqKAIAQR52a0EBdiERIAesIRJCACETQQAhBUEAIQADQCARIQcCQCAIIAxPDQAgBSAETw0EIAMgCWooAgAhBwsgDyAFaiIKIAFPDQQgECAJaiIKIAcgDXRB/////wdxIAByrSASfiATxHwgCjUCAHwiE6dB/////wdxNgIAIBNCH4chEyAJIAtqIQkgBSAGaiEFIAcgDnYhACACIAhBAWoiCEcNAAsLDwsgCiAEQdCewoAAEIiAgIAAAAsgBSAEQeCewoAAEIiAgIAAAAsgCiABQfCewoAAEIiAgIAAAAuMAgUBfgF/AX4CfwF+IAKtIQYCQCAAQQlLDQAgAEF2aiEHA0AgAyABrSIIIAh+IginbK0gBn4gCHxCIIinIgEgASACayIBIAFBAEgbIQEgB0EBaiIHDQALCyAAQR9xIQlBgICAgHggAmshB0EKIABrQR9xIQogAa0hC0EAIQECQAJAA0AgASAKdCIAQYAITw0CIAUgAEEBdC8BwIPBgAAiAE0NASAEIABBAnRqIAc2AgAgBiADIAetIAt+IginbK1+IAh8QiCIpyIHIAcgAmsiByAHQQBIGyEHIAFBAWoiASAJdkUNAAsPCyAAIAVB3JrBgAAQiICAgAAACyAAQYAIQcyawYAAEIiAgIAAAAs7AQJ/QQAhAgNAIAEgACACaiwAACIDQR91QYGw//8HcSADajYCACABQQRqIQEgAkEBaiICQYAERw0ACwuZAQEGf0E8IQJBgbD//wchA0EAIQQDQEEAIAEgA2tBH3VBACABQQFxayIFcSIGIAAgBHNxIgcgAHMgByAEcyIEIAVxayIAQR91QYGw//8HcSAAaiIAQQFxa0GBsP//B3EgAGpBAXYhACAGIAEgA3NxIgYgAXMgBiADcyIDIAVxa0EBdiEBIAJBf2oiAg0ACyADQX5qQR91IARxCz8BAn9BACEBA0AgACABaiICQQBB/8+AgHggAigCACICQf+ngIB8akEASBsgAmo2AgAgAUEEaiIBQYAQRw0ACwvlAQIEfwN+AkACQCADIAJsIgcNAEEAIQYMAQtBACAHayEIQQAgA0ECdGshCSAAIAMgAkF/amwiCkECdGohAEEAIAZBAXFrIARxIAZqQQF2rSELIAStIQxBACECQQAhBgJAA0AgCiACaiIHIAFPDQEgACgCACIHIAcgBGsiByAHQQBIGyAFIAatIAt+Ig2nbK0gDH4gDXxCIIinIgYgBiAEayIGIAZBAEgbaiIGIAYgBGsiBiAGQQBIGyEGIAAgCWohACAIIAIgA2siAkYNAgwACwsgByABQcCewoAAEIiAgIAAAAsgBguSAQEEf0EAIQNBACEEA0AgACADaigCACAEIAEgA2ooAgBqa0EfdiEEIANBBGoiA0GgA0cNAAsgAkEBcSEFIAJBAXYhBiAEQX9qIAJyIQJBACEDA0AgACADaiIEIAQoAgAgBSABIANqKAIAIAZzIAJxamsiBEH/////B3E2AgAgBEEfdiEFIANBBGoiA0GgA0cNAAsL6gEBAn8jgICAgABBEGsiBCSAgICAAEEAQQAoAozGw4AAIgVBAWo2AozGw4AAAkACQAJAIAVBAEgNAAJAAkBBAC0AhMbDgAANAEEAQQE6AITGw4AAQQBBACgCgMbDgABBAWo2AoDGw4AAQQAoAojGw4AAIgVBf0wNAiAFQQFqIgEgBU4NARDFgICAAAALIARBCGogACABKAIYEYKAgIAAgICAgAAAC0EAIAFBf2o2AojGw4AAIAFBAEwNAUEAQQA6AITGw4AAIAINAgsAC0HIrMOAAEHNAEHwrMOAABCCgICAAAALEN2AgIAAAAsDAAAL9icCCH8BfgJAAkACQCAAQfQBSw0AAkACQAJAAkBBACgCqMnDgAAiAUEQIABBC2pB+ANxIABBC0kbIgJBA3YiA3YiAEEDcQ0AIAJBACgCsMnDgABNDQUgAA0BQQAoAqzJw4AAIgBFDQUgAGhBAnRBkMbDgABqKAIAIgQoAgRBeHEgAmshAyAEIQEDQAJAIAQoAhAiAA0AIAQoAhQiAA0AIAEoAhghBQJAAkACQCABKAIMIgAgAUcNACABQRRBECABKAIUIgAbaigCACIEDQFBACEADAILIAEoAggiBCAANgIMIAAgBDYCCAwBCyABQRRqIAFBEGogABshBgNAIAYhByAEIgBBFGogAEEQaiAAKAIUIgQbIQYgAEEUQRAgBBtqKAIAIgQNAAsgB0EANgIACyAFRQ0FAkACQCABIAEoAhxBAnRBkMbDgABqIgQoAgBGDQACQCAFKAIQIAFGDQAgBSAANgIUIAANAgwICyAFIAA2AhAgAA0BDAcLIAQgADYCACAARQ0FCyAAIAU2AhgCQCABKAIQIgRFDQAgACAENgIQIAQgADYCGAsgASgCFCIERQ0FIAAgBDYCFCAEIAA2AhgMBQsgACgCBEF4cSACayIEIAMgBCADSSIEGyEDIAAgASAEGyEBIAAhBAwACwsCQAJAIABBf3NBAXEgA2oiBkEDdCIAQaDHw4AAaiICIABBqMfDgABqKAIAIgMoAggiBEYNACAEIAI2AgwgAiAENgIIDAELQQAgAUF+IAZ3cTYCqMnDgAALIAMgAEEDcjYCBCADIABqIgAgACgCBEEBcjYCBCADQQhqDwsCQAJAIAAgA3RBAiADdCIAQQAgAGtycWgiB0EDdCIDQaDHw4AAaiIEIANBqMfDgABqKAIAIgAoAggiBkYNACAGIAQ2AgwgBCAGNgIIDAELQQAgAUF+IAd3cTYCqMnDgAALIAAgAkEDcjYCBCAAIAJqIgEgAyACayICQQFyNgIEIAAgA2ogAjYCAAJAQQAoArDJw4AAIgRFDQBBACgCuMnDgAAhAwJAAkBBACgCqMnDgAAiBkEBIARBA3Z0IgdxDQBBACAGIAdyNgKoycOAACAEQXhxQaDHw4AAaiIEIQYMAQsgBEF4cSIEQaDHw4AAaiEGIARBqMfDgABqKAIAIQQLIAYgAzYCCCAEIAM2AgwgAyAGNgIMIAMgBDYCCAtBACABNgK4ycOAAEEAIAI2ArDJw4AAIABBCGoPC0EAQQAoAqzJw4AAQX4gASgCHHdxNgKsycOAAAsCQAJAAkAgA0EQSQ0AIAEgAkEDcjYCBCABIAJqIgQgA0EBcjYCBCAEIANqIAM2AgBBACgCsMnDgAAiBkUNAUEAKAK4ycOAACEAAkACQEEAKAKoycOAACIHQQEgBkEDdnQiBXENAEEAIAcgBXI2AqjJw4AAIAZBeHFBoMfDgABqIgYhBwwBCyAGQXhxIgZBoMfDgABqIQcgBkGox8OAAGooAgAhBgsgByAANgIIIAYgADYCDCAAIAc2AgwgACAGNgIIDAELIAEgAyACaiIAQQNyNgIEIAEgAGoiACAAKAIEQQFyNgIEDAELQQAgBDYCuMnDgABBACADNgKwycOAAAsgAUEIaiIARQ0BDAILIABBC2oiA0F4cSECQQAoAqzJw4AAIghFDQBBHyEFAkAgAEH1//8HTw0AIAJBJiADQQh2ZyIAa3ZBAXEgAEEBdGtBPmohBQtBACACayEDAkACQAJAAkAgBUECdEGQxsOAAGooAgAiAQ0AQQAhBEEAIQAMAQtBACEEIAJBAEEZIAVBAXZrIAVBH0YbdCEGQQAhAANAAkAgASIBKAIEQXhxIgcgAkkNACAHIAJrIgcgA08NACABIQQgByEDIAcNAEEAIQMgASEAIAEhBAwDCyABKAIUIgcgACAHIAEgBkEddkEEcWooAhAiAUcbIAAgBxshACAGQQF0IQYgAQ0ACwsCQCAAIARyDQBBACEEQQIgBXQiAEEAIABrciAIcSIARQ0DIABoQQJ0QZDGw4AAaigCACEACyAARQ0BCwNAIAAoAgRBeHEiASACayIGIAMgBiADSSIHGyEFIAEgAkkhBiAAIAQgBxshBwJAIAAoAhAiAQ0AIAAoAhQhAQsgAyAFIAYbIQMgBCAHIAYbIQQgASEAIAENAAsLIARFDQACQEEAKAKwycOAACIAIAJJDQAgAyAAIAJrTw0BCyAEKAIYIQUCQAJAAkAgBCgCDCIAIARHDQAgBEEUQRAgBCgCFCIAG2ooAgAiAQ0BQQAhAAwCCyAEKAIIIgEgADYCDCAAIAE2AggMAQsgBEEUaiAEQRBqIAAbIQYDQCAGIQcgASIAQRRqIABBEGogACgCFCIBGyEGIABBFEEQIAEbaigCACIBDQALIAdBADYCAAsCQCAFRQ0AAkACQAJAIAQgBCgCHEECdEGQxsOAAGoiASgCAEYNAAJAIAUoAhAgBEYNACAFIAA2AhQgAA0CDAQLIAUgADYCECAADQEMAwsgASAANgIAIABFDQELIAAgBTYCGAJAIAQoAhAiAUUNACAAIAE2AhAgASAANgIYCyAEKAIUIgFFDQEgACABNgIUIAEgADYCGAwBC0EAQQAoAqzJw4AAQX4gBCgCHHdxNgKsycOAAAsCQAJAIANBEEkNACAEIAJBA3I2AgQgBCACaiIAIANBAXI2AgQgACADaiADNgIAAkAgA0GAAkkNACAAIAMQ9YCAgAAMAgsCQAJAQQAoAqjJw4AAIgFBASADQQN2dCIGcQ0AQQAgASAGcjYCqMnDgAAgA0H4AXFBoMfDgABqIgMhAQwBCyADQfgBcSIDQaDHw4AAaiEBIANBqMfDgABqKAIAIQMLIAEgADYCCCADIAA2AgwgACABNgIMIAAgAzYCCAwBCyAEIAMgAmoiAEEDcjYCBCAEIABqIgAgACgCBEEBcjYCBAsgBEEIaiIADQELAkACQAJAAkACQAJAQQAoArDJw4AAIgAgAk8NAAJAQQAoArTJw4AAIgAgAksNAEEAIQBBAC0A/MXDgAAhBEEAQQE6APzFw4AAQeDJw4AAIQEgAkGvgARqIgZBgIB8cSEDAkACQEGAgMSAAEHgycOAAE0NACADQYCAxIAAQeDJw4AAa0sNACAEQf8BcQ0AQYCAxIAAQeDJw4AAayEHDAELIAZBEHZAACIEQX9GDQhBACEAIARBEHQiAUUNCCADQXBqIAMgAUEAIANrRhshBwtBAEEAKALAycOAACAHaiIANgLAycOAAEEAIABBACgCxMnDgAAiAyAAIANLGzYCxMnDgAACQAJAAkBBACgCvMnDgAAiA0UNAEGQx8OAACEAA0AgASAAKAIAIgQgACgCBCIGakYNAiAAKAIIIgANAAwDCwsCQAJAQQAoAszJw4AAIgBFDQAgASAATw0BC0EAIAE2AszJw4AAC0EAQf8fNgLQycOAAEEAIAc2ApTHw4AAQQAgATYCkMfDgABBAEGgx8OAADYCrMfDgABBAEGox8OAADYCtMfDgABBAEGgx8OAADYCqMfDgABBAEGwx8OAADYCvMfDgABBAEGox8OAADYCsMfDgABBAEG4x8OAADYCxMfDgABBAEGwx8OAADYCuMfDgABBAEHAx8OAADYCzMfDgABBAEG4x8OAADYCwMfDgABBAEHIx8OAADYC1MfDgABBAEHAx8OAADYCyMfDgABBAEHQx8OAADYC3MfDgABBAEHIx8OAADYC0MfDgABBAEHYx8OAADYC5MfDgABBAEHQx8OAADYC2MfDgABBAEEANgKcx8OAAEEAQeDHw4AANgLsx8OAAEEAQdjHw4AANgLgx8OAAEEAQeDHw4AANgLox8OAAEEAQejHw4AANgL0x8OAAEEAQejHw4AANgLwx8OAAEEAQfDHw4AANgL8x8OAAEEAQfDHw4AANgL4x8OAAEEAQfjHw4AANgKEyMOAAEEAQfjHw4AANgKAyMOAAEEAQYDIw4AANgKMyMOAAEEAQYDIw4AANgKIyMOAAEEAQYjIw4AANgKUyMOAAEEAQYjIw4AANgKQyMOAAEEAQZDIw4AANgKcyMOAAEEAQZDIw4AANgKYyMOAAEEAQZjIw4AANgKkyMOAAEEAQZjIw4AANgKgyMOAAEEAQaDIw4AANgKsyMOAAEEAQajIw4AANgK0yMOAAEEAQaDIw4AANgKoyMOAAEEAQbDIw4AANgK8yMOAAEEAQajIw4AANgKwyMOAAEEAQbjIw4AANgLEyMOAAEEAQbDIw4AANgK4yMOAAEEAQcDIw4AANgLMyMOAAEEAQbjIw4AANgLAyMOAAEEAQcjIw4AANgLUyMOAAEEAQcDIw4AANgLIyMOAAEEAQdDIw4AANgLcyMOAAEEAQcjIw4AANgLQyMOAAEEAQdjIw4AANgLkyMOAAEEAQdDIw4AANgLYyMOAAEEAQeDIw4AANgLsyMOAAEEAQdjIw4AANgLgyMOAAEEAQejIw4AANgL0yMOAAEEAQeDIw4AANgLoyMOAAEEAQfDIw4AANgL8yMOAAEEAQejIw4AANgLwyMOAAEEAQfjIw4AANgKEycOAAEEAQfDIw4AANgL4yMOAAEEAQYDJw4AANgKMycOAAEEAQfjIw4AANgKAycOAAEEAQYjJw4AANgKUycOAAEEAQYDJw4AANgKIycOAAEEAQZDJw4AANgKcycOAAEEAQYjJw4AANgKQycOAAEEAQZjJw4AANgKkycOAAEEAQZDJw4AANgKYycOAAEEAIAFBD2pBeHEiAEF4aiIDNgK8ycOAAEEAQZjJw4AANgKgycOAAEEAIAEgAGsgB0FYaiIAakEIaiIENgK0ycOAACADIARBAXI2AgQgASAAakEoNgIEQQBBgICAATYCyMnDgAAMCAsgAyABTw0AIAQgA0sNACAAKAIMRQ0DC0EAQQAoAszJw4AAIgAgASAAIAFJGzYCzMnDgAAgASAHaiEEQZDHw4AAIQACQAJAAkADQCAAKAIAIgYgBEYNASAAKAIIIgANAAwCCwsgACgCDEUNAQtBkMfDgAAhAAJAA0ACQCAAKAIAIgQgA0sNACADIAQgACgCBGoiBEkNAgsgACgCCCEADAALC0EAIAFBD2pBeHEiAEF4aiIGNgK8ycOAAEEAIAEgAGsgB0FYaiIAakEIaiIFNgK0ycOAACAGIAVBAXI2AgQgASAAakEoNgIEQQBBgICAATYCyMnDgAAgAyAEQWBqQXhxQXhqIgAgACADQRBqSRsiBkEbNgIEQQApApDHw4AAIQkgBkEQakEAKQKYx8OAADcCACAGQQhqIgAgCTcCAEEAIAc2ApTHw4AAQQAgATYCkMfDgABBACAANgKYx8OAAEEAQQA2ApzHw4AAIAZBHGohAANAIABBBzYCACAAQQRqIgAgBEkNAAsgBiADRg0HIAYgBigCBEF+cTYCBCADIAYgA2siAEEBcjYCBCAGIAA2AgACQCAAQYACSQ0AIAMgABD1gICAAAwICwJAAkBBACgCqMnDgAAiBEEBIABBA3Z0IgFxDQBBACAEIAFyNgKoycOAACAAQfgBcUGgx8OAAGoiACEEDAELIABB+AFxIgBBoMfDgABqIQQgAEGox8OAAGooAgAhAAsgBCADNgIIIAAgAzYCDCADIAQ2AgwgAyAANgIIDAcLIAAgATYCACAAIAAoAgQgB2o2AgQgAUEPakF4cUF4aiIBIAJBA3I2AgQgBkEPakF4cUF4aiIEIAEgAmoiAGshAyAEQQAoArzJw4AARg0DIARBACgCuMnDgABGDQQCQCAEKAIEIgJBA3FBAUcNACAEIAJBeHEiAhDvgICAACACIANqIQMgBCACaiIEKAIEIQILIAQgAkF+cTYCBCAAIANBAXI2AgQgACADaiADNgIAAkAgA0GAAkkNACAAIAMQ9YCAgAAMBgsCQAJAQQAoAqjJw4AAIgJBASADQQN2dCIEcQ0AQQAgAiAEcjYCqMnDgAAgA0H4AXFBoMfDgABqIgMhAgwBCyADQfgBcSIDQaDHw4AAaiECIANBqMfDgABqKAIAIQMLIAIgADYCCCADIAA2AgwgACACNgIMIAAgAzYCCAwFC0EAIAAgAmsiAzYCtMnDgABBAEEAKAK8ycOAACIAIAJqIgQ2ArzJw4AAIAQgA0EBcjYCBCAAIAJBA3I2AgQgAEEIaiEADAYLQQAoArjJw4AAIQMCQAJAIAAgAmsiBEEPSw0AQQBBADYCuMnDgABBAEEANgKwycOAACADIABBA3I2AgQgAyAAaiIAIAAoAgRBAXI2AgQMAQtBACAENgKwycOAAEEAIAMgAmoiATYCuMnDgAAgASAEQQFyNgIEIAMgAGogBDYCACADIAJBA3I2AgQLIANBCGoPCyAAIAYgB2o2AgRBAEEAKAK8ycOAACIAQQ9qQXhxIgNBeGoiBDYCvMnDgABBACAAIANrQQAoArTJw4AAIAdqIgNqQQhqIgE2ArTJw4AAIAQgAUEBcjYCBCAAIANqQSg2AgRBAEGAgIABNgLIycOAAAwDC0EAIAA2ArzJw4AAQQBBACgCtMnDgAAgA2oiAzYCtMnDgAAgACADQQFyNgIEDAELQQAgADYCuMnDgABBAEEAKAKwycOAACADaiIDNgKwycOAACAAIANBAXI2AgQgACADaiADNgIACyABQQhqDwtBACEAQQAoArTJw4AAIgMgAk0NAEEAIAMgAmsiAzYCtMnDgABBAEEAKAK8ycOAACIAIAJqIgQ2ArzJw4AAIAQgA0EBcjYCBCAAIAJBA3I2AgQgAEEIag8LIAALCQAgAEEANgIACx4AIABBACkC5KrDgAA3AgggAEEAKQLcqsOAADcCAAsOAEEAQQE6ANTJw4AAAAsLACAAEOOAgIAAAAuMAQEDfyOAgICAAEEQayIBJICAgIAAAkAgACgCACICKAIEIgNBAXFFDQAgAigCACECIAEgA0EBdjYCBCABIAI2AgAgAUGkqsOAACAAKAIIIgAtAAggAC0ACRDcgICAAAALIAFBfzYCACABIAA2AgwgAUHAqsOAACAAKAIIIgAtAAggAC0ACRDcgICAAAALIAEBfwJAIAAoAgAiAUEBSA0AIAAoAgQgARDGgICAAAsLVAACQCAAKAIAQX9GDQAgASgCACAAKAIEIAAoAgggASgCBCgCDBGAgICAAICAgIAADwsgASgCACABKAIEIAAoAgwoAgAiACgCACAAKAIEEMKAgIAAC/0BAgJ/AX4jgICAgABBIGsiAiSAgICAAAJAIAEoAgBBf0cNACABKAIMIQMgAkEANgIYIAJCgICAgBA3AhAgAkEQakGMqsOAACADKAIAIgMoAgAgAygCBBDCgICAABogAiACKAIYIgM2AgggAiACKQIQIgQ3AwAgASADNgIIIAEgBDcCAAsgASgCCCEDIAFBADYCCCABKQIAIQQgAUKAgICAEDcCACACIAM2AhggAiAENwMQAkBBDBDegICAACIBDQBBBEEMEL2AgIAAAAsgASACKAIYNgIIIAEgAikDEDcCACAAQbisw4AANgIEIAAgATYCACACQSBqJICAgIAAC6EBAgJ/AX4jgICAgABBIGsiAiSAgICAAAJAIAEoAgBBf0cNACABKAIMIQMgAkEANgIcIAJCgICAgBA3AhQgAkEUakGMqsOAACADKAIAIgMoAgAgAygCBBDCgICAABogAiACKAIcIgM2AhAgAiACKQIUIgQ3AwggASADNgIIIAEgBDcCAAsgAEG4rMOAADYCBCAAIAE2AgAgAkEgaiSAgICAAAufAQEBfyOAgICAAEEQayIDJICAgIAAAkAgAiABaiIBIAJPDQBBAEEAELyAgIAAAAsgA0EEaiAAKAIAIgIgACgCBCABIAJBAXQiAiABIAJLGyICQQggAkEISxsiAhDpgICAAAJAIAMoAgRBAUcNACADKAIIIAMoAgwQvICAgAAACyADKAIIIQEgACACNgIAIAAgATYCBCADQRBqJICAgIAAC/QGAQV/AkACQCADQQBODQBBASEBQQQhAkEAIQMMAQsCQAJAAkACQAJAAkACQAJAAkAgAUUNACACQXxqIgQoAgAiBUF4cSIGQQRBCCAFQQNxIgcbIAFqSQ0BAkAgB0UNACAGIAFBJ2pLDQMLQRAgA0ELakF4cSADQQtJGyEBIAJBeGohCAJAIAcNACABQYACSQ0GIAhFDQYgBiABTQ0GIAYgAWtBgIAISw0GIAIhAQwHCyAIIAZqIQcCQAJAIAYgAU8NACAHQQAoArzJw4AARg0BAkAgB0EAKAK4ycOAAEYNACAHKAIEIgVBAnENCCAFQXhxIgUgBmoiBiABSQ0IIAcgBRDvgICAAAJAIAYgAWsiB0EQSQ0AIAQgASAEKAIAQQFxckECcjYCACAIIAFqIgEgB0EDcjYCBCAIIAZqIgYgBigCBEEBcjYCBCABIAcQ8ICAgAAMCAsgBCAGIAQoAgBBAXFyQQJyNgIAIAggBmoiASABKAIEQQFyNgIEDAcLQQAoArDJw4AAIAZqIgYgAUkNBwJAAkAgBiABayIHQQ9LDQAgBCAFQQFxIAZyQQJyNgIAIAggBmoiASABKAIEQQFyNgIEQQAhB0EAIQEMAQsgBCABIAVBAXFyQQJyNgIAIAggAWoiASAHQQFyNgIEIAggBmoiBiAHNgIAIAYgBigCBEF+cTYCBAtBACABNgK4ycOAAEEAIAc2ArDJw4AADAYLIAYgAWsiBkEPTQ0FIAQgASAFQQFxckECcjYCACAIIAFqIgEgBkEDcjYCBCAHIAcoAgRBAXI2AgQgASAGEPCAgIAADAULQQAoArTJw4AAIAZqIgYgAUsNAwwFCyADEN6AgIAAIgENBQwGC0H8qsOAAEEuQayrw4AAEKiAgIAAAAtBvKvDgABBLkHsq8OAABCogICAAAALIAQgASAFQQFxckECcjYCACAIIAFqIgcgBiABayIBQQFyNgIEQQAgATYCtMnDgABBACAHNgK8ycOAAAsgCEUNACACIQEMAQsgAxDegICAACIBRQ0BAkAgA0F8QXggBCgCACIGQQNxGyAGQXhxaiIGIAMgBkkbIgZFDQAgASACIAb8CgAACyACEMeAgIAACyAAIAE2AgRBACEBDAELQQEhASAAQQE2AgQLQQghAgsgACACaiADNgIAIAAgATYCAAseAQF/AkAgACgCACIBRQ0AIAAoAgQgARDGgICAAAsLHgAgAEEAKQL0qsOAADcCCCAAQQApAuyqw4AANwIAC1oBAX8CQAJAAkAgAiAAKAIAIAAoAggiA2tNDQAgACADIAIQ6ICAgAAgACgCCCEDDAELIAJFDQELIAJFDQAgACgCBCADaiABIAL8CgAACyAAIAMgAmo2AghBAAuaAgEGfyAAKAIIIQICQAJAIAFBgAFPDQBBASEDDAELAkAgAUGAEE8NAEECIQMMAQtBA0EEIAFBgIAESRshAwsCQCADIAAoAgAgAmtNDQAgACACIAMQ6ICAgAALIAAoAgQgAmohBAJAAkAgAUGAAUkNACABQT9xQYB/ciEFIAFBBnYhBgJAIAFBgBBPDQAgBCAFOgABIAQgBkHAAXI6AAAMAgsgAUEMdiEHIAZBP3FBgH9yIQYCQCABQf//A0sNACAEIAU6AAIgBCAGOgABIAQgB0HgAXI6AAAMAgsgBCAFOgADIAQgBjoAAiAEIAdBP3FBgH9yOgABIAQgAUESdkFwcjoAAAwBCyAEIAE6AAALIAAgAyACajYCCEEACxQAIABBjKrDgAAgASACEMKAgIAAC5IDAQR/IAAoAgwhAgJAAkACQAJAIAFBgAJJDQAgACgCGCEDAkACQAJAIAIgAEcNACAAQRRBECAAKAIUIgIbaigCACIBDQFBACECDAILIAAoAggiASACNgIMIAIgATYCCAwBCyAAQRRqIABBEGogAhshBANAIAQhBSABIgJBFGogAkEQaiACKAIUIgEbIQQgAkEUQRAgARtqKAIAIgENAAsgBUEANgIACyADRQ0CAkACQCAAIAAoAhxBAnRBkMbDgABqIgEoAgBGDQAgAygCECAARg0BIAMgAjYCFCACDQMMBAsgASACNgIAIAJFDQQMAgsgAyACNgIQIAINAQwCCwJAIAIgACgCCCIERg0AIAQgAjYCDCACIAQ2AggPC0EAQQAoAqjJw4AAQX4gAUEDdndxNgKoycOAAA8LIAIgAzYCGAJAIAAoAhAiAUUNACACIAE2AhAgASACNgIYCyAAKAIUIgFFDQAgAiABNgIUIAEgAjYCGA8LDwtBAEEAKAKsycOAAEF+IAAoAhx3cTYCrMnDgAALtAQBAn8gACABaiECAkACQAJAIAAoAgQiA0EBcQ0AIANBAnFFDQEgACgCACIDIAFqIQECQCAAIANrIgBBACgCuMnDgABHDQAgAigCBEEDcUEDRw0BQQAgATYCsMnDgAAgAiACKAIEQX5xNgIEIAAgAUEBcjYCBCACIAE2AgAPCyAAIAMQ74CAgAALAkACQAJAIAIoAgQiA0ECcQ0AIAJBACgCvMnDgABGDQIgAkEAKAK4ycOAAEYNBCACIANBeHEiAxDvgICAACAAIAMgAWoiAUEBcjYCBCAAIAFqIAE2AgAgAEEAKAK4ycOAAEcNAUEAIAE2ArDJw4AADwsgAiADQX5xNgIEIAAgAUEBcjYCBCAAIAFqIAE2AgALAkAgAUGAAkkNACAAIAEQ9YCAgAAPCwJAAkBBACgCqMnDgAAiAkEBIAFBA3Z0IgNxDQBBACACIANyNgKoycOAACABQfgBcUGgx8OAAGoiASECDAELIAFB+AFxIgFBoMfDgABqIQIgAUGox8OAAGooAgAhAQsgAiAANgIIIAEgADYCDCAAIAI2AgwgACABNgIIDwtBACAANgK8ycOAAEEAQQAoArTJw4AAIAFqIgE2ArTJw4AAIAAgAUEBcjYCBCAAQQAoArjJw4AARw0AQQBBADYCsMnDgABBAEEANgK4ycOAAAsPC0EAIAA2ArjJw4AAQQBBACgCsMnDgAAgAWoiATYCsMnDgAAgACABQQFyNgIEIAAgAWogATYCAAskACABKAIAIAAoAgAgACgCBCABKAIEKAIMEYCAgIAAgICAgAALTAECfyABKAIEIQIgASgCACEDAkBBCBDegICAACIBDQBBBEEIEL2AgIAAAAsgASACNgIEIAEgAzYCACAAQaisw4AANgIEIAAgATYCAAsUACAAQaisw4AANgIEIAAgATYCAAsMACAAIAEpAgA3AwALwwIBBH9BHyECAkAgAUGAgIAITw0AIAFBJiABQQh2ZyICa3ZBAXEgAkEBdHJBPnMhAgsgAEIANwIQIAAgAjYCHCACQQJ0QZDGw4AAaiEDAkBBACgCrMnDgABBASACdCIEcQ0AIAMgADYCACAAIAM2AhggACAANgIMIAAgADYCCEEAQQAoAqzJw4AAIARyNgKsycOAAA8LAkACQAJAIAMoAgAiBCgCBEF4cSABRw0AIAQhAgwBCyABQQBBGSACQQF2ayACQR9GG3QhAwNAIAQgA0EddkEEcWoiBSgCECICRQ0CIANBAXQhAyACIQQgAigCBEF4cSABRw0ACwsgAigCCCIDIAA2AgwgAiAANgIIIABBADYCGCAAIAI2AgwgACADNgIIDwsgBUEQaiAANgIAIAAgBDYCGCAAIAA2AgwgACAANgIICw0AIAAgARDhgICAAAALC4utAwEAQYCAwAALgK0DYXNzZXJ0aW9uIGZhaWxlZDogZi5sZW4oKSA9PSBuAACgBhAAVwAAAOwBAAAFAAAAYXNzZXJ0aW9uIGZhaWxlZDogc2lnLmxlbigpID09IHNpZ25hdHVyZV9zaXplKGxvZ24pAKAGEABXAAAA8QEAAAUAAACgBhAAVwAAAAMCAAAeAAAAoAYQAFcAAABDAgAAJAAAAKAGEABXAAAARAIAACQAAACgBhAAVwAAAEUCAAAhAAAAoAYQAFcAAABLAgAAIAAAAKAGEABXAAAAaAIAACQAAACgBhAAVwAAAGkCAAAkAAAAoAYQAFcAAABqAgAAIwAAAKAGEABXAAAAawIAACAAAACgBhAAVwAAAH8CAAARAAAAoAYQAFcAAACQAgAAEQAAAKAGEABXAAAAlgIAADIAAACgBhAAVwAAAJ0CAAAfAAAAoAYQAFcAAACeAgAAHwAAAKAGEABXAAAAnwIAABwAAACgBhAAVwAAAMkCAAAeAAAAoAYQAFcAAADZAgAAEgAAABZzbGljZSBpbmRleCBzdGFydHMgYXQgwA0gYnV0IGVuZHMgYXQgwAAgaW5kZXggb3V0IG9mIGJvdW5kczogdGhlIGxlbiBpcyDAEiBidXQgdGhlIGluZGV4IGlzIMAAEnJhbmdlIHN0YXJ0IGluZGV4IMAiIG91dCBvZiByYW5nZSBmb3Igc2xpY2Ugb2YgbGVuZ3RoIMAAEHJhbmdlIGVuZCBpbmRleCDAIiBvdXQgb2YgcmFuZ2UgZm9yIHNsaWNlIG9mIGxlbmd0aCDAAC9yb290Ly5jYXJnby9yZWdpc3RyeS9zcmMvaW5kZXguY3JhdGVzLmlvLTE5NDljZjhjNmI1YjU1N2YvZm4tZHNhLXNpZ24tMC40LjAvc3JjL3BvbHkucnMAL3Jvb3QvLmNhcmdvL3JlZ2lzdHJ5L3NyYy9pbmRleC5jcmF0ZXMuaW8tMTk0OWNmOGM2YjViNTU3Zi9mbi1kc2Eta2dlbi0wLjQuMC9zcmMvcG9seS5ycwAvcnVzdGMvMmQ4MTQ0Yjc4ODA1OTdiNmU2ZDNkZmQ2M2E5YTllZmFlM2Y1MzNkMy9saWJyYXJ5L2NvcmUvc3JjL3NsaWNlL2luZGV4LnJzAC9yb290Ly5jYXJnby9yZWdpc3RyeS9zcmMvaW5kZXguY3JhdGVzLmlvLTE5NDljZjhjNmI1YjU1N2YvZm4tZHNhLWtnZW4tMC40LjAvc3JjL250cnUucnMAL3Jvb3QvLmNhcmdvL3JlZ2lzdHJ5L3NyYy9pbmRleC5jcmF0ZXMuaW8tMTk0OWNmOGM2YjViNTU3Zi9mbi1kc2Eta2dlbi0wLjQuMC9zcmMvdmVjdC5ycwAvcm9vdC8uY2FyZ28vcmVnaXN0cnkvc3JjL2luZGV4LmNyYXRlcy5pby0xOTQ5Y2Y4YzZiNWI1NTdmL3JhbmRfY29yZS0wLjYuNC9zcmMvaW1wbHMucnMAL3J1c3RjLzJkODE0NGI3ODgwNTk3YjZlNmQzZGZkNjNhOWE5ZWZhZTNmNTMzZDMvbGlicmFyeS9zdGQvc3JjL3N5cy9zeW5jL3J3bG9jay9ub190aHJlYWRzLnJzAC9yb290Ly5jYXJnby9yZWdpc3RyeS9zcmMvaW5kZXguY3JhdGVzLmlvLTE5NDljZjhjNmI1YjU1N2YvZm4tZHNhLXNpZ24tMC40LjAvc3JjL3NhbXBsZXIucnMAL3Jvb3QvLmNhcmdvL3JlZ2lzdHJ5L3NyYy9pbmRleC5jcmF0ZXMuaW8tMTk0OWNmOGM2YjViNTU3Zi9mbi1kc2EtY29tbS0wLjQuMC9zcmMvbXEucnMAL3Jvb3QvLmNhcmdvL3JlZ2lzdHJ5L3NyYy9pbmRleC5jcmF0ZXMuaW8tMTk0OWNmOGM2YjViNTU3Zi9mbi1kc2EtY29tbS0wLjQuMC9zcmMvc2hha2UucnMAL3J1c3RjLzJkODE0NGI3ODgwNTk3YjZlNmQzZGZkNjNhOWE5ZWZhZTNmNTMzZDMvbGlicmFyeS9hbGxvYy9zcmMvcmF3X3ZlYy9tb2QucnMAL3J1c3QvZGVwcy9kbG1hbGxvYy0wLjIuMTMvc3JjL2RsbWFsbG9jLnJzAC9yb290Ly5jYXJnby9yZWdpc3RyeS9zcmMvaW5kZXguY3JhdGVzLmlvLTE5NDljZjhjNmI1YjU1N2YvZm4tZHNhLWNvbW0tMC40LjAvc3JjL2NvZGVjLnJzAC9yb290Ly5jYXJnby9yZWdpc3RyeS9zcmMvaW5kZXguY3JhdGVzLmlvLTE5NDljZjhjNmI1YjU1N2YvZm4tZHNhLXNpZ24tMC40LjAvc3JjL2xpYi5ycwAvcm9vdC8uY2FyZ28vcmVnaXN0cnkvc3JjL2luZGV4LmNyYXRlcy5pby0xOTQ5Y2Y4YzZiNWI1NTdmL2ZuLWRzYS1rZ2VuLTAuNC4wL3NyYy9saWIucnMAL3Jvb3QvLmNhcmdvL3JlZ2lzdHJ5L3NyYy9pbmRleC5jcmF0ZXMuaW8tMTk0OWNmOGM2YjViNTU3Zi9mbi1kc2Eta2dlbi0wLjQuMC9zcmMvemludDMxLnJzACZjb3B5X2Zyb21fc2xpY2U6IHNvdXJjZSBzbGljZSBsZW5ndGggKMArKSBkb2VzIG5vdCBtYXRjaCBkZXN0aW5hdGlvbiBzbGljZSBsZW5ndGggKMABKQBhc3NlcnRpb24gZmFpbGVkOiBqID09IHZyZnlfa2V5Lmxlbigp+AYQAFcAAADwAAAABQAAAPgGEABXAAAA+wAAAEEAAAD4BhAAVwAAAPwAAAA6AAAA+AYQAFcAAAD9AAAADQAAAPgGEABXAAAA/QAAABMAAAC9BBAAWwAAAP0BAAAaAAAAvQQQAFsAAAD+AQAAJQAAAL0EEABbAAAA/gEAAC0AAAC9BBAAWwAAAP8BAAAaAAAAvQQQAFsAAAAQAgAAFgAAAL0EEABbAAAAEQIAABYAAAAAAAAAAAAAAJkWJH7rSHw/2K6MVArlez8rdp7gLoV7PzXaytNe/Ho/7LN2CTt7ej+XnMqCEgF6PzUnX85JjXk/7dluxVcfeT/Jx2TewrZ4P+IaMfYeU3g/vQQQAFsAAAAUAgAAKAAAAL0EEABbAAAAIgIAAB0AAAC9BBAAWwAAACICAAArAAAAvQQQAFsAAAApAgAAKAAAAL0EEABbAAAAPAIAACAAAAC9BBAAWwAAAD4CAAAQAAAAvQQQAFsAAAA/AgAAEAAAAL0EEABbAAAAPwIAACsAAAC9BBAAWwAAAD8CAAAYAAAAvQQQAFsAAABBAgAAEAAAAL0EEABbAAAAQgIAABAAAAC9BBAAWwAAAEQCAAAMAAAAvQQQAFsAAABEAgAAJwAAAL0EEABbAAAARQIAAAwAAAC9BBAAWwAAAEUCAAAoAAAAvQQQAFsAAABGAgAAKAAAAL0EEABbAAAARgIAABQAAAC9BBAAWwAAAFYCAAAhAAAAvQQQAFsAAABXAgAAIQAAAL0EEABbAAAAaQIAACgAAAC9BBAAWwAAAGsCAAApAAAAAAAAAAAAAACLVkQGON3xPyaGrdwuHfI/enyq4UZc8j8l+0pXXLnyP7Yi/serFPM/w9d1NE5u8z8kwqFmWsbzP6CzjDXlHPQ/dXofvwFy9D9kx5CZwcX0P70EEABbAAAAkAAAABwAAAAX+vtRHNZpABoFjACMlWkqvp8PAPfE7QDo5j4RFKRJAAMD4QChumgFzOO7ABl1pQA2wkoBn3lXAJa6jwBjpTsAunaqADqyXgBuEggAuxWqALB0tQD/0AAA1jLuAHzvsQDADwAAPUVsADMWsgDhAAAAAtn+AE42BgAJAAAAaJJnADz/GAAAAAAAxU9KAM6QhAAAAAAALrMBANnM1AAAAAAAXwcAADJetwAAAAAAFwAAAH2/rgAAAAAAAAAAAGtMOAAAAAAAAAAAAApjAAAAAAAAAAAAAIEAAABjYXBhY2l0eSBvdmVyZmxvdwAAAMoFEABQAAAAHAAAAAUAAAAwMDAxMDIwMzA0MDUwNjA3MDgwOTEwMTExMjEzMTQxNTE2MTcxODE5MjAyMTIyMjMyNDI1MjYyNzI4MjkzMDMxMzIzMzM0MzUzNjM3MzgzOTQwNDE0MjQzNDQ0NTQ2NDc0ODQ5NTA1MTUyNTM1NDU1NTY1NzU4NTk2MDYxNjI2MzY0NjU2NjY3Njg2OTcwNzE3MjczNzQ3NTc2Nzc3ODc5ODA4MTgyODM4NDg1ODY4Nzg4ODk5MDkxOTI5Mzk0OTU5Njk3OTg5OQAAAAABAAAAAAAAAIKAAAAAAAAAioAAAAAAAIAAgACAAAAAgIuAAAAAAAAAAQAAgAAAAACBgACAAAAAgAmAAAAAAACAigAAAAAAAACIAAAAAAAAAAmAAIAAAAAACgAAgAAAAACLgACAAAAAAIsAAAAAAACAiYAAAAAAAIADgAAAAAAAgAKAAAAAAACAgAAAAAAAAIAKgAAAAAAAAAoAAIAAAACAgYAAgAAAAICAgAAAAAAAgAEAAIAAAAAACIAAgAAAAIBwBRAAWQAAAIgCAAAJAAAAYXNzZXJ0aW9uIGZhaWxlZDogIXNlbGYuZmxpcHBlZABwBRAAWQAAAIYCAAAJAAAAcAUQAFkAAAB2AgAALAAAAHAFEABZAAAAdgIAABEAAABwBRAAWQAAAHACAAAJAAAAYXNzZXJ0aW9uIGZhaWxlZDogc2VsZi5mbGlwcGVkAABwBRAAWQAAAJQCAAAJAAAAcAUQAFkAAACeAgAAGwAAAHAFEABZAAAAngIAABEAAAAZBRAAVgAAADcBAAARAAAAGQUQAFYAAAA5AQAAFwAAABkFEABWAAAAKgEAACAAAAAZBRAAVgAAACoBAAAtAAAAZBUpAr4UMwOmBVwBOg1/GCQlhA6tLBsW2ha2AqcSkyCfL94Jlgs2LpUBoyNfJHkcGiP9Fu8f8ikOKtMhvALQC1UYJiCbIXISbxTUGrQBuBbnIX0Z+x9ED+Mc/C+ABPYeGgr/CrUKaip3LCguRAN4HaopIyDoLdIROAFjGv8QLh/eH70ncgM0BzwQsAjEIUwPeymfAB0UICFOCmUXigWcH+8G9B3DAV8NJQUlGFsimxdzHPkYLC3FI4EvkBxWBTYTsy2mLxgFDC0zGZ0S2h+hEF8Q4RIOCcwumSgNJwkligJiKTMA6B6gCqEmgQcLHC0AdAytIB0Iki4IFbEulCECGuUq2huGD0wNkS/+GKwozwSBIiADDwCoJosTswU1AvAvNSaaB4sFYyUED04exRAfIAUteALZEKgDmi/8HIwqtinmIpcKGiW/BGcS2y5hBcIizSeRDIoqKB4LG0wJLRLMLw0oSi7fJ40UdQRqD7EdBSaGKSsQaCY5Du0r8hCFFq4ndAAfLisomBsRARcp3whID+ggYyjcGskZXyccAZ8DKhvhC3ovfhnhE2gvJBwhELcsRyv8EfADFw/8LVwlTQRXGPIoMRmTF28PJgbNFOQHSQX/H2AmUgqBLhcVWCW0JIInYx8uAdMZ6h4kLm8coyxWDMwYmS9lGlYK8RWzAB0CSgWqJZ4Ulyh/G5EahRjDGJsrjgodCd8CARaILT4nIwzALP8vcySWH80HtQ/QLKQFzyXILfYYeAklI0ocHxyhFKwb4x3dJtUpiyilJbwnjBf/FhUetSc/FIolAB2DF4sa3CVVKvsLhyHpLmEaOyPDDs8mfBIrGMEJ2xgxKEEOXy8mGDQWwAMSAPwHQAQ+LaYCuRxHHMoKARRfDwcJWwZsIe8iBQYqFgQB/Q24EsgiQRbaHmsIKhHsAFgTDi12BrkSjygpJkgiCwMwJEANKAucAvQSrx85CKgZghZSGbIFTxa6D9MBzQlJEasatQQiAQYbahzzDhkcOy1sGgsTQyKLByUTXhkFG88Y7RBsG6gpYhZ9HWEQbx55Gf8m5Bg+KmUfvAy4A5YbUiYiHxAM/R5IA5ME5gGQFz4FkRiBF3MHcRVDHRUflh6TCR8vqiL7L5oYwS4fIv4MpQvdJCAVVimUJmgcmAvDCUkaliiqFKof/x2dCCgi/BCFDcMZcxayHzINSBotKCYniQ7AJyspeRJzIyEJFR3TAOse9RtWFwwvfBz3HPAOxAqbLB8OmhJ5BQEQ2gNgGZMmOikgCbcL2Sy+EK8nPx10A6snJwiEHQ8SCgYMA9cnVhafHCgnhCxBGfolxAK/KzYn8BwVG6MP1CTkAQIMwSSbEg0YNgBJCMAM1wnyB6EXTwAcLHUA9CmgG1IdNxHhGcoPGRQECrIerSL0JDoZ8y8gDxYdmgbxDaoZfCekGHIgtx5HEv4FAgbVBGQAsAExEQYgzQTIK34XHybRFPYQjxLuJbctwRb8CpIUyin/GE0I3COtKlkopCiYBlMHpB9iISoZRhT6HVIpxQOTKwcZaQtAGn4A4wfAHawcihILCe0FhRsFLJcLMA99LPAphAQjKiMLHAfpAQYjcwPEC/IX7AokGHQGZidcGzotDSPkKxob9C9NFUsNvywXHkQSqiTFHY4JlSOLDTsh3icmDBQOxQyaFP0YqirzIO4HJy3iBqMIqwSXHPEoSyXRL8wEASaPISAtph15FvEvkgOrDGcOpRIFFUwi9CA5HqwHvxsjKQgaFgE5HOoZbyTnGPgWBSBKDe0UsiT0G4QUJAQUBtEMjxkWFgQT0ymhAtcvMxxBJ9Uu8SqCIQYS3QNUAQce1AYnIVQU/CcVLKMAoh31EUoMFC/iFqIuUiQiDdodXSz1JzYpBSK9BTsmJwBNISAI5g+PC8UFaRivA1cTTilgB70KjghbGzcY1wI0Ik8mBRD2Gp0hAB6QAN8PACLpGTAVxCW1DCwYqCUQCZgOZx5GKlQV3CZXDFUIEyKWF8Qg0RlcEzMSdSKMCpAtcw3HETwNDSRCETsiWBh6Af4JPyngFJ0HPQzyAqgMEy3xLO8eryypIYIB4BVpAJMeyyjlJ3MPii9uGzUFzSawFRoJHhRhFdUgHRtIEe0VmBkwLeAKzgn0A0UEIBqxEzkhzyD3J6clSQOWJvYnwAkUE0otExE5H44uVigAJBQn2S8zH+QL0w8eGqQCKxHTHI0DdROcFqANvSUsA9MiKCkkAXcHnC8YDvYKVCawKgEsfCSUI8QHWRkjLiYjUCxvIiUr0iv4BOUQ+xjrDuIdkBufCd4hfxUbHl4amS5UIAIVBwwKK5gBOwf/JPUfmxw9GIElngNjFecQiSSxG0IIwiRiGPYiBQdvGFkmkR0pLcAoWRiUCeUEyw4GJQ4fJiYeGGsCohHPDFgsEgtXAlkEySzcJyEYwBPGJkAdiACoEVUMmC0DJAAZeAA6FSEHzB4uHF4KgSzsB1oleCbfH4QtqCNOG2IgSSLyHmUUlxIlJGEPjicqLFYhOhPGEagBZQFUGF8aYh6GBEkEOwErJ7ckygj4JTUD0SYIKwsmUBoGITkrHCEHL8kr7AsFD00taCLZH9oKMQreL4Afthi1Fvgc8hrgCDsXEiPcFkQOoAPxIFIhvByICLIo9xY+GlMtERUZIXQjEwtwCZQOSwexBegQhR+YBVwGwSwkE68i9xOaBbUYugrzD/oSjyIBJIonhAmVLHYbLwFlFh8PSCoZBRAAVgAAABcBAAAVAAAAGQUQAFYAAAAbAQAAGgAAABkFEABWAAAAHAEAABoAAAAZBRAAVgAAAOIAAAARAAAAyCqvK5sphQYEL40VSS21JNweswqVKk0CywOoBvkSuhVhGIkqXBzmCx4MJCAHAs4ZECdEF7wY1yyWA9UYRRzEAKYhAw48K5EtXQwyBLwfrgwSJXkpsgMUBy4LlxoDGs0bFiIBJwoAPCZ5EQwgCC00HJECmSxaKiMHHQvMHLYfWC/+K9ocoALxBd4Cxx+oHhkXpy/sJ/8gwBLBGjIimy8+De0q8BXoEdAOagLlHT8KQw+/Dk4gxwqcLeoF0SW2AJwElQlVJeImAAF4GKoFEC4cJ8sATBu4L7clQxV7LBokIyLKIO0kNwFlG8IdxwfDLgwNaRF6HKEeiQ+ZIR0piBBGIG0lxyubLh8EVRs4K9AAai5VF7wGJCe6Ay4iXCylLTwh/hCaFlIV0wUAA10bQhMEIG8lOSBnBrUjIxHbAKAtHg5UL2cnShUKBNMRISgJDHQJlAa/D7onMgE/CAYtDgE/GK4pwyjJLUQRcCxKKjwPMh5xEUMe1A3fLdIorA/EAxkvphD3Ah0OKAiPEzITqw/2DPgToCQtERcn5wZEEG4D6A9qAKcLaR3sKbIj7grfFmgQfho/JUwCMwuDJs4V0xo2GpYM6goKJs4AsShPDhEr+AXEH3cOZiP5ETwV6yTNIJgTIgCXK5sk6wiyEuMvwSkAG2Mmqg4GLuAAaRX1EE4oOAodIFMcgRZvH5Uv6C/LCoAW/Rc5LFoWuxDYKSImlhGECHkqDhSALfoGshHEJlUDVBDpKe0j4wv6JLMfrBAZKYQlpBCFDlAGkxjBHY4N3BJCLU0o/w8PJc0KwxPMBnkaIRIUJgon6gFVARgoLCJbLtglvx0cGQ8LrA2CEO8SthGoD3IrnRWeIBsDfCz3FAkOshvHHgQkriCtBtYOcCt7HNEYMifaElYNwQVIFrcYBRbEG4ACzi4MAK4axAHbHNYi2CF8JR8FGyH/AOAuhSXhADUs2yZxKQgi4Re+IV4T1iiRKIkWOCGGCzouBBIQLSQjPw8IJT0DsgwqKScOZC74KUYttwnrIHwb6wkqK4wF0CcbEi4n9im9LZcmrCpvDWccWyyNEGMDnSReLf0CsiyPH6QgGQrJKrEZgRWiF+spchuwE+QOjwoVI+YFUQkpLq0NKx9OIn8DchqRCgcU+S2tA/cjJBoqHUsj8x1DEf8HbRp0J5AmtSqGBYEnCSDdL4EomQO2L0QBfxOgD0wufxysLwkLZBJ7EowZQCswAvQcCxhYC0oU7Cr7AAIm7hSDB5gQ2CMDAukAihC4FOwOWAxIEjwkqii/BsQnbie4GREdFi5yBGQUuSRiBpcQZyDWIBwXBACCBrsXhhHyBP8DQyrHHeUazAh8Lvgu4CoEKdQOxQauFHILwxE3A6MtFinYBvkc7hAAGOQaDQobEI0amC7NJBMIpBq5CYAGSSPRJPggMQ6fJGsh2RIhHdsZGhnQHd8FXAWGKxMCng7xHoomXh0gHsEoeRNJAt4ZiwFBHh4qEiaXApYuAiFGAJ8bTRpQIDIbaAX3ESkYcAj0AcodkAn2HWIr7BPyCWASlykSFG0elBasEYstbyf1Jj4jRCtaLzctsSx1DI0JVh2uB+YQPxG4F9MKNwceInAbPh9mKbIY+gREIBITThUpIAAHRRumJ2oivyGNBREvAi78F9IEVxexDPEugiV2EoEIwC9KEHAGTydTK90ZUgdjFr0MKyvGL7YT5iH2FWsSNybZHFAvgg6wBeAkUBMkL/chFho+L34WfR+gKPAWMw47BcUoABWIL8wmGCAEFosh0SzuCfMX/QVaH9ACRivMIwMFRhzDHOIoPiQrEgwuNw4RJl4IuAkkG2IHthm8A1AteSDaGAoXAAiiCloTFRrRE8oAEyG5LbINXBqpKYgUwRTJAhcJ5yhcJqsNuSrGK1sQORicIVAA2hECGFYP5gKQIdsNbgXZCYEcFhDWEm8ptBQUEGQekB2fCMIrdycZKGUcQRqiBdIsJwRxDcgpWB4/BcUHzR2hBGgSlyUmKe4AGxE4EGwO3CIvL0EE/SywHKQGJCIgBtwFsRYdKocXxyBBBoQNBRwNLVIvjBt9DegXiRVzDBsV4gTpGhgbmwtJCWAseh7VANwbVx9TF0oSWQV2CzQj0RLhHbIUqi+XFnoUoQUwLAIcQxDhLgIkyBwWKvcPZBOaG1MqlC9MKeUehxpBIWYNUwmjKDAvdyTjGDUQwR9oHbMvjBOHJPgblg0YEEgHTiS9FV4XvgI9AtoBbRcXDL4kuy7YBwoQWQe0HVki9CNZLUco9Qv+HCAKWAKAEZwnVAC/KlwM+QnVA+QsXxbZI7kn+QYaKJ4WJwZtFfgfEQI0LiQXLiyQJ9Ut8iu8DYQoqSCQIxoeahv3BbcKMxOrFt0oIAAPA7YkwgXkHAAUaSZgAGwVIA7UJqsmux49IrQFJSAcHq4KCC7NBncW2RO1F0YQjB3rFNgY5Rx4JK4WeQvUI4QGaxVnBRoAzik6COgZjgVKKTYRGSO6LykaHQB5GBsp9hkvLMkhuxm8C/kmIgwIB6ER0xj4B/goJyTrHe0KqiaCJDsgBS+CKy8Z9C3cCHcoXg0OJHUHri0+HbogWyHRIroOUA+oCkoYZx8ELm4M3QYJGn8ClAQmFOMKFQ5fBsQTBQFyCGcm9h+fDaEsOS9XJv0jBSRzC5QiHh+6LgoRriwfFM0i1iXBERwAji0aFqganiL5G88HbRBALJMNXiXCKBoMFy/KB2MvvwAZBRAAVgAAAP0AAAAVAAAAGQUQAFYAAAABAQAAGgAAABkFEABWAAAAAgEAACIAAAAZBRAAVgAAAO0AAAASAAAAGQUQAFYAAADVAAAAGAAAABkFEABWAAAA1wAAAAkAAAAZBRAAVgAAAMIAAAAUAAAAGQUQAFYAAADDAAAACQAAAEYGEABZAAAAWAAAAAoAAABhc3NlcnRpb24gZmFpbGVkOiAoaC5sZW4oKSAmIDMpID09IDBGBhAAWQAAAFAAAAAFAAAAYXNzZXJ0aW9uIGZhaWxlZDogKG5lZWRlZCAmIDB4MDcpID09IDAAAEYGEABZAAAAKgAAAAUAAABGBhAAWQAAABEAAAANAAAAcAUQAFkAAADNAgAAEQAAAGRlc3QgaXMgb3V0IG9mIGJvdW5kcwBnc/ZapkR9MQIiPBbPDSMIjARnAjQBkgBBABwACwAEAAEAAQAAAAEAAAACAAAAAwAAAAQAAAAIAAAADgAAABsAAAA1AAAAaAAAAM8AAABVAxAAWAAAAPQCAAAQAAAAVQMQAFgAAAD1AgAAEAAAAFUDEABYAAAA/QIAAAoAAABVAxAAWAAAAP4CAAAbAAAAVQMQAFgAAAD/AgAAGwAAAFUDEABYAAAAAAMAABwAAABVAxAAWAAAAAUDAAAcAAAAVQMQAFgAAAAGAwAAHQAAAFUDEABYAAAAIgMAABwAAAAB2P9//9e/eQTA/hgx77JqMfHbLv5PAAABkP5//4/+bvR/C0RWMmQoQJCyeMIZMjgBiP5//4e+V/M3DSEboJohQyrDVTGOeR4BYP5//1/+2+8fFRCG7VQ6xLN+dXzVa3MBGP5//xe+3ecHKAmEOjtwOIhBEd5byg8BAP5////9f+T/LwArRjE0QgHYdmKvXkcB6P1//+e9HeGHOAmxQqNLPfj5XEBp6n0ByP1//8e9k93HRDEcYikStIFYDGymODIBWP1//1e9ccx/fznWR290i4VtEmPSeQQBKP1//ye9acQ/n1nxTRcVFunsZjptN3wBIP1//x/9O8K/phDjIrolDUsBGUJDUQIBSPx//0e8q5ZPe1IFslwqun8VLfDCHSoBOPx//ze8M5LPkDLhCQFh4l5Nb5U7I0sB8Pt//+/7/oC/9wXQnGFlPM0kQHk9FxYBwPt//7/7b3T/QUICkqkC8QPCXKET7AEBoPt//5/7W2tfehKgWKZNNJbaaZfdBmgBWPt//1e70VdHADxa41c7lFiHcYexmCABKPp//ye6WfOWDB8Zz/QBhEvAL2bZlVMB4Pl//9/5+9h+/BZODwsoRqjNFIxlpkkBwPl//7/5b8z+a0eDEVgBevHAFtpw4RIBaPl//2e5BalGu3HBHvxnAB21Bx5TUT4BSPl//0e5W5u2QxoXgJcyKsZ7D4oacAQBOPl//ze5g5V2gno2m5pC7u2vVxcTIgcBcPh//2/4TjuOQ1Hcc7J592B+HKIRzggBEPh//w/4fgz+YBNobEd7lKszNFaS2E0BAPh////3fwT+vw+jzP0z+wdHHmpboXYBsPd//6/3Ztz9qXUcxNoLVhl/IVJEsEsBOPd//ze3Y5vF4wU9b4tpInETU5cCrGwB4PZ//9/2O2o9dCe577Y/uto1JtSBjSMBqPZ//6e2MUotL1JBZaBq+iIxORpcySIBSPZ//0e2CxHlW21PtU8x6zZYd+QeL20BGPZ//xe2XfMkESdM5tVs2EuEd4iOtAUB2PV//9e1WcukaTm2bDxlUE6vRL7uCk0BMPV//y/1ll0sJ0uq/h9xaSgJdnXNhD4B6PR//+e0bSx8S3OSmJ5OU7oUEg90cRIBuPR//7e0OwoMgj1YAfMJZaR5B0l6RwwBoPR//5/0G/kboj0DWSl6hZdbDpwqw30BmPR//5e0ZfOjBhfn8D92xDbLF5LIRW8BQPR//z/0b7T7TXLesW4vVkHlf4tuuicB+PN///ezv37rCzewfHgYqGFHMRkZjTQBYPN//1/zGwnbe07oUNMwraPQaQYq1i0BSPN//0ezu/ZK5FBABt9pgLrWS/J+FUABOPN//zezI+nS2jGWtVUz3LtqM8kQkFYBMPN//y/zVuNKUGXm60hDADeISl+i2yABkPJ//4/y7l+qbQ9MYO5klG6zUW9jbzUBGPJ//xeyHfmxmVwL8OpQHKzFefFTURwBuPF//7exi6S5mCsRGSA0NF6rN4qsenkBIPF//x/xOxq5YXbD5ko7SEGUWMBxmQQB4PB//9/wu964pXu5k9VftvItbOROeD8B2PB//9ewydboV0WTPOBuctOsLdRr3WoBYPB//1/wW2I4xgY168VpCvcDGqcgXB4BMPB//y/wdjNIGh8mp6g6AbLgNgqIR3IBGPB//xewfRvgUgbAGlplRBNUA7DRPiIBCPB//wewfwx4wH8YDOlde4d9UIvipm8B8O9//+/vfvOHEAUhkJMOWR0WB/8yFiIBwO9//7/vb8M3nkXQUNNp1fM3SL9NelUBkO9//4/vTpJXTk6gU7JgGPSgA0W4/TwBiO9//4evR4pnFWwmGkZFVr2PC+TYX0gBKO9//yevySaH1G1yRCsOMy39dt0vNmIB6O5//+euTeJmlGSoU1JuZ9qAIL0g7WwByO5//8euA79OEhBwWjgp1GgXLfD3UmUBgO5//3/uP3F2ACem9ItvKG1rBsexbEUBIO5//x/u+wdW+0FsK8INH5BKfi7NnyAB2O1//9et2bblhlMQZBFb7Gadcw4huDcBsO1//6/tJog1bCOwP4herhrCBjuXvTUBeOx//3esBxecUElfoXB7xpyAXxuRpgsBuOt//7erKyiTK1U4ob8Bz6f3XnbZ8H4BiOt//4erh+vqc2yT0bAmNdlhO63SyScBUOt//0/rhqMiIXiESF0MusqGcYFmCXkB4Op//9/qOxByGTamuVYhMMwTCbStVVIByOp//8eqQ/CRDhtFIVhml9eaLsQ0kSUBwOp//7/q7+ZxU2tPdL1AJJ+YacIQDnQBkOp//4/q7qaRU3dODnFTY3mdE9dRRX4BSOp//0eqy0QxrBB1wlFkbLxmcHJA9yoBGOp//xeqnQOZ/lCCvS0bBPTGS9ulx2gBAOp////pf+LwO0zt2DgEHxLZcUHVhncBqOl//6epQWjQElXWI1cNPgjuL5teFlEBKOl//yepqbOHA03ltapd5pn1Xat0kHIBAOl////of3rvrXu5ggEtDMewGNek9wsB0Oh//8/o1jRvHSk9K5NW2y8NM5O41hgB8Od//+/nfukd6TYEZVkoSXYIJ1BdBmwBeOd//3entzO10m2GYAtPPZFyEni9ZXwBaOd//2enpRodZjmHIsM8ddB4WRf+9iYB8OZ//+/mXmCsdW/e28IMtoTNXHNx/h0B0OZ//8/mFi287RZ39uQnx1CvLi5TDUIBkOZ//4/mbsir6kWrLwJuOM1JMX5o8TIBGOZ//xemXQfz6ic3ZppzX7vqXCSVvSUBoOV//5/l20NK70w0pOI4CfN2BT/14kgBcOV//2/l7vP5Tg2xEEM433GmNjhfaVYBOOV//zelQ5aZ20gDyUF+Dkc0VWiRdTMByOR//8eko9mQwGZBslBhrgdmPVE6MUEBqOR//6ek0aLYhDeyUD4D0Q6eH8b/LXUBmOR//5ekZYdw3mtYe0ZeGMGedvdXQxoBYOR//1/kWyaodyK7VD9TWUTBZtq6HWkBuON//7ejqwDHlhO63mcCBmjCW/hZ0mMBMON//y/jVg0WNg/DFHhTFX1OVVY/hmUBEON//w/jHtRl5Xg45ZVYJqJqJrAcvUsBIOJ//x/i+xqk/1Ab5j9EK/dgNGHQDkgBqOF//6ehwThD22GysLIZyxKNSpBy7BcBOOF//zehA2H6SgBoxUFQ537KO6OLyVcB6OB//+egrcfZP3RSTn4MO2fVdyLXXAsBEOB//w/gfh3w4X1XgNt1ibkeDz2FbyoByN9//8efc4xfGEb+orwNFow+XUz//hIBoN9//5/fWzs/aDRc1fJWGFATLznrkD0BmN9//5efVSvHdFA/YZYJyGg6MsPqRjoBiN9//4efRwpPsQ4NTipmWYQNV95g/wkBWN9//1efEalWPnnVJBkFVQZUBeTjdkwBEN9//w/fnhVuqGCjaclU8544EQ0jVjYB+N5///eeb+OlSSeQGzoes0IMVJha2AcB4N5//9/eO7Id03/n9dIjpch1Eh8I/GQBsN5//6/exk49RGdyXK9zypq3d8PpsxIBaN5//2ee9bfU1UmjdiZr2JozIdkHRGoBqN1//6edAR/TBWsCuto9Hs3XXP6MqTUBcN1//2/d7qY6bE6fr9U/8gHnKwenDlYB+Nx///ecT6C5xgCfbwZOdpVFb/uo0xcB4Nx//9/cu2zZgVpbJNJ2Opw8KZF8sCQByNx//8ecIzfxaUYRqO4pRgRFWiPrHh0BUNt//0/bhunlmGs53CN0pTjZC7f4DiYBcNp//2/ajuCT2zwJ5m81UxcMEZw+5FUBWNp//1eagajzOn6lXG1fV5ywFOU2BEUBKNp//yeaWTbjZDfaO3ZjuMs2Akd3QCYBgNl//3/ZP6VRFXi9DoIwGQzaMPalzgMBQNl//z/Z7wpRIVs1M8xTSaCCef+K4nABINl//x/ZO7zQ1zyhUllL1MPcBzuprFsBgNh//3/YPzNPAwdOHNRiwDEXb05Y1RIBaNh//2eY1fgutj2NC6Alk+k4DccS530BSNh//0eY66l2GHiOKwdnPZahWa8gpncBCNh//weY/wk2aE0NrHUgpTngS1e8JXIBeNd//3eXt568+ULaGooJyvY4HChHeTABKNd//yeXSdI7kyvXBQx4HHNLacMtGjMBANd////Wf2zLD2tV30EDKQe+FA0crngBuNZ//7eWW7Ka1ihhashL9p4vE5WsWVABcNZ//2/WDveZLwkYpP5aMnRycdLCaFUBaNZ//2eWdeOhH3NU+OwH7mKIYmFckVkB+NV///eV373ADxPm2wsz/iWCfyH8G1sB8NV//+/VPqgIPRvS6KcmVtYySLgvBj4BeNV//3eVl2pXAQdE1JsX73uLUHJnrmUBCNV//weVLz/e8HHLDSkUreP3aD4pMzwBmNN//5eTlVCinVviGgIiiweYJivB80ABUNN//0/ThocxDEspIhZibn62AZZJkxIBQNN//z/T71pB0TLq9OguLqjlfdfWIFkBCNN//weTT73IGF3Z68t/Mu4HbV6qynIB2NJ//9eSaTXY8RgFk2JBgW08ZjJrSwABqNJ//6eSca3n/Rx+fCAW4fUSJbYBzg4BANJ////Rf829cWTfZ1toa8+UQsteZBYB2NF//9eRGVk1sxxZZ28MfICHY+WTPzsBSNF//0eR27YLpgaeNzcdBzSpIzU+0FkBGNF//xeRTSoLGmVbNbFpFX/6Rupy6ykBgNB//3/QP2i5dRgZpmVuy6L+SVqEOXIBKNB//yeQeWKor3qod7QWXXYjaUxIakAB+M9///ePf9EPUQvv2BVqIO/fRP7tn20B4M9//9/Pe4kXni4mkmQfQhC7V7dx3iwB2M9//9ePeXFvZT4OiFVK7ME/WPArXEYBkM9//4/PTpfmCyc9QXNfG2uLID+TJi4BYM9//1/PGwUWihxD//9QmneLEMugxEQBSM9//0eP+7y1XTIpUD9wNZ88AQxlVjUBkM5//4/OboZTCQgV6zwCJKB1eM66dWoBeM5//3eOJzyzhTpKx9cwA8hnMXwXZGsBUM1//0/NRptfNE6kPFwdsqvwEP89GjsBOM1//zeNw0/X0HH+bOA94TJAIVuC+BQB8Mx//+/MHmneYUk8WEREh6jeSFw4fj0BsMx//6/Mhpyt3WavrR8FHHh2duxO5VsB8Mt//+/L/i6LJEOfFf84KU2fenD783IB2Mt//9eLOeAK/G97iNA+UPELI/DPYhgBSMt//0eLOwfBQ3mMXhQFB1dAKd+TeXkBAMt////KfxioMzK2s4Yig4ZdUSMgQDUBIMp//x/K+ypl8Syo/ocUFtI4Ip5dtDgB8Ml//+/JvojkLlSnPjEpbUzqSfulfQwBmMl//5eJdV07KljuugdwowbXXxbMyl0BUMl//0/JxmcSxGE0Baxv5ImSHuUOdDoBMMl//y/JFvkRBEWXEbhEgW0kfOYbZAoBGMl//xeJzaaRoQR3V9FLP7MXJmz9BS8BoMh//5/IGwggZ1G+CPQN/GnaYJib9Q8BWMh//1eI4Q139QvJg9QvNhr5OYXuIl4BOMd//zeHYxeD6lGUZEcHREkyH4FBeh8BIMd//x/Hu8E6ew3GdBV4W59JOohJRwwBeMZ//3eGp2fAMyj5QcMdK1ygcqdTIwoBIMZ//x/G+yk3s0JtpHkR92a4IGUD4WUB0MV//8/Ftga2mTlNQppuG62Yc/EXpFEBwMV//7/Fb8yVa2myqeRe+cNUJXqLnXUBcMV//2/F7qdkoVEm1itZ7gfJM2K+UywBYMV//1/Fm2yU2TGulS0Im8LzQZtrgXEBSMV//0eFmxRUHlHcTm8kmJU/VYt50CUBEMV//w/F3kUjYQvwWDIbtGdiTourxk4BuMR//7eEO/+5PQm0PTNoN3PCT0Oa1lkBQMR//z/Eb0CQIFTNPU050jsCBsEiPQABKMR//yeEOeYfpEzOKg9oWK4bA5pJJnEBCMR//weEP24fw17EcU0mNiI4NDsnLEUB2MN//9eDubkGZjbkX54xCaJOR0PIAgMBsMN//6/D5iKuqzZJ8b8rRKEvP27vDjkBkMN//4/Dzqndd0H9Bzx/PacBbKfoEjkBUMN//0/DhraspzdGyQYb7KMeV0mFtlkBCMN//weDT6TLVHYx2p97nMMtWOuDcz8BwMJ//7/C75CKFlitATNay4sJb7i62jsBGMJ//xeCHQeQFgsUNgFSBR1aCm7Lh3wBcMF//2/BbnjF4TTmpj9/aXvkX+slCWMBWMF//1eBsRrVX0zdzMVMVsPLHJUYcXUBIMF//x/BOz7ESXQDjOJC+82KRYXemWoBkL9//4+/TgLeXHvG1plrcL8qS4mR1jUBWL9//1d/ER+FIEY4bTt01/dzErj3I1sByL5//8d+A9UCB12QiwANmJfYSpeAN2UBsL5//6++xnNKg3W4Xy93Q7babgF1m3QBCL5//wd+n7+PdxzDjLU0xM/zfeIk2VYBkL1//4+9js0FkiAb0TdN9poAfIC340cBeL1//3d9F2mNgyRdHutkPkCQAg7I/gABIL1//x+9O/kTSCMWcq1BC7jOEv6TwVIBAL1///+8f3Nz2kdZ9Nc/n7CAEInOSWwB2Lx//9d8icsa4mL/msN+haVHamshzXEBiLx//4d8d3nZFTBINTQ9ytlXebbk/iwBYLx//1+8W9Dw/mFtE5lcDt1RemKBvHQB+Lt///d7PxWn4gJtv+xatvJvbr8CBi0BsLt//6+75uKNj2DhkHB/90fYAXk6pk8BiLt//4d7hzY9ZCJtHBUAPGi1SGRkwHYBOLt//zd7o97brjyitvFWbiJHJKskXgsBELt//w+7HjG7aRUyVbpQ4xMIf0zc6U4BULp//0+6Ju9XCUhTG/RvI3YFXU2EUVUB8Ll//++5vkqGRhREP/Utw8cmTayZgVAB2Ll//9d5meGddVQLYc4zrvadPknf/x0BoLl//5+52+okEjG75khPqe95YE1ylSgBeLl//3d51zn8EAvW44gDVMXGQH1XvysBALl///+4fyVioEaafFFAMFjCLzPTBVMBmLh//5d4pVU4LHEdxYck3KWbLA604yoBULh//0+4ZhI/hnPTHL81PnCBcnz8Qz0BOLh//zd486aO5G16jf84oJZEPSKdGRoBYLd//1+3G9RaeGq0GaN6O+6OI5JHrDEBILd//x+3u7DZ4WZybpYGd5pBHaWJByIBYLZ//1+22z4WRGFsopkPFe2LN5Nwh3cBELZ//w+2vsxULHWPTV4YcBSAaEXDqkQB8LR//++0HopvbEDRw2xa9rhMXA/oFzEBeLR//3d0h1MVbBcRH4Ar3zDuNgGitQcBaLR//2d0FQfFBwEafJQ9eWhbcwFc6zYBYLR//1+0W+KMjXhaoEEjH1YfH6O5/00BALR///+zfxlLYzM4K9dz4POzKxLTsxUB8LN//++z/s06RlnRM5cVLd+ueu5anlMBsLJ//6+yRsrkiGyQMtEzDbobQ1YpGzEB4LF//9+x+9RAFGazKQQyRDHyLWkkKzUBsLF//6+xpuh/HSbiYzEcMYB+D30/JTwBYLF//1+xm17+JQeHjIo1KQ8UYBfnMlMBILF//x+xOyL96RgTP8E44mXJV+dY6FoBwLB//7+w70a7ViWHiNhABPtNbYkLukwBqLB//6dwEc+yqVVElaJ2VlbMKqqln38BkLB//4+wLldqYhgEZhtCml44aLIitFMBWLB//1dwYUCZbk9goPFWrwedSVYybDMBgK9//3+vPwO1S1M1YnpBF0FoQdugKnUB2K5//9duKa85mD8ZzTMAo54iFGApAXsB0K1//8+ttmZMtxG4+VQLPgEqB34T+FQBqK1//6dtAZiLCUrMO00elxZbfsbfBWIBiK1//4dtZ/LaDwL/jIEn0X6FbcMswlIBeK1//3dtF6AK0GnMd4wgTsTwLHoOrUwBAK1///+sfzEo0Ha/mTcBfJVFaPt2CxsBuKx//7dsu7n+0j7q8egM+mFkCgSSQncBgKx//3+sP5Ql6zzgxTIJ6rpaUZHAhkgB8Kt//++r/p/yWDQ83tUaRK8RMgrgzTcBeKt//3dr9yTgyQopHk1pjQIjMaa3jzUBUKt//0+rhlBf5TY/QjsIsPk0XyrFW2QBSKt//0drOybv0HjWyOEuGjdEHVi0q1gB2Kp//9dq6dHUxGkkQKRZ4QLmd8yK4i8BqKp//6dq8dA7Cko4HMNfWlEJOpfcaU0BKKp//ydqWSC51AJ91mRs6iQ5c1IGJE8ByKl//8dp0xqH3B/mhtsdJNNCfpMMNFkBmKl//5dpdRaGSBtHyScp43tFYV9RmScBEKl//w+pXjODgW2bqBR5aTpIdcnD9TUB2Kh//9doSQFKe16wkDwDJdTAEhifQjcBqKh//6dokfrA1USnj3pSp3aFdTMCp30BgKh//3+oPx+QCHwR1DczYl1ZR6LfGHABiKd//4dnx8XS2B5RvmtcAQ5NYfYz4TgBWKd//1dnkbpZSgHd8PV5MtbsILNqKgYBSKd//0dne2FxhgfE895nNt5cWIFSHiQBEKd//w+nninY3BwdRR5bNWIlFVRGZCMBCKZ//wdmH18aRCLjv/c40vH0KCU4aD0B+KV///dl3wW6xFGr6z1EKij9Ch+qOFcB2KV//9dlWVDhQUml7bJbbktTEyi991QBaKV//2dlRdUmZGm4I6wZwXGbdDnPZRUB8KR//++kHiksPXA7i9RGO38vD9RKcCoBoKR//5+kG1/a6HBLiP5+5UcpBERdc34BcKR//2+kzkuJrTjyYAFL2gU7MYMooQsBEKR//w+k/iJXySFiWNYDTECUV7ZGaFcBkKJ//4+i7miucx4r53t60mWRXwgcDXEBCKJ//wdiX0hLcRIOS7YuOTFnMltfR34B6KF//+dh3YuCfwKmjKpIyHF3dDPEK1wBcKF//2+hbsXXz0VO/cs6Wmk0Wz+JClEBKKF//ydhKRluMEimk1sysUUyRKAsMRYB+KB///dgj/vsNU+xMt0rczhDTY2yFmAByKB//8dg49zjBR+5O1AfGxHEeDcRHSABWKB//1dgYT05DR6HsYknKtajKqlFDQIBUKB//0+gZg0x9CPJdW5VOGYjSeEXUlUBKKB//ydgeR0IpF8/oEVJi2zULHJXI3ABwJ9//7+fb6pdU2eM3rZrpBOvFWSwYnYBmJ9//5dfVbh80lgEE7VOLCDcYa4sdCIBMJ5//y+eNiWEFDToG8pcLcTOJoTLijwB4J1//9+d+zkyXTqflQdpuCGmKuKrGiUBsJ1//6+dJhFBnjiWYL94lQaLCUyqfSEBgJ1//3+dP+lPTn8L+Zw2coKUU8wptSwBQJ1//z+d71zOdiRIFMFF0bWFXFgkohMBEJ1//w+d3jIt8BRCO387+jsVebZSLXMBCJ1//wddrwH1d27BRKpGP58kDrvJRRoB+Jx///dcT53EVig0zoUdG2LRW9pEvywBMJx//y+c9r33DmJPBkt9xbq6fiiGn10B8Jt//++b/ivWPy1Tc/YzLpp5KvqMuWMB0Jt//8+b9mKlI0PhKA0dxhYeL6K3bXcBWJt//1db0W2aQBV3KUEpvX+lb/fllHoBmJp//5daRaul5BVYsMMgfOTCW7QiKW4B2Jl//9dZmeAYQyEkYltdTh8XXjvdOXQBgJl//3+ZP6s27VoNqCQdUxZmT58oA1cBeJl//3dZ13deCxuHDWo/Row5L8W4jHsBcJh//2+YTss/0UT3HXxKcudmTJVVO2EBQJh//z+Yb5NuTH6COaYPiviCarWdTwMByJd//8dX84MjoUx0RtIEsiIqDW0DmFZVAxAAWAAAACQDAAAVAAAAVQMQAFgAAAA9AwAAHQAAAFUDEABYAAAAPQMAACgAAABVAxAAWAAAADwDAAARAAAAVQMQAFgAAAA4AwAAGAAAAFUDEABYAAAAMgMAAB0AAABVAxAAWAAAADIDAAAoAAAAVQMQAFgAAAAxAwAAEQAAAFUDEABYAAAALQMAABgAAABVAxAAWAAAAAgDAAAVAAAAVQMQAFgAAAAWAwAAIgAAAFUDEABYAAAAFwMAACIAAABVAxAAWAAAAA8DAAAdAAAAVQMQAFgAAAAPAwAALQAAAFUDEABYAAAADgMAABEAAABVAxAAWAAAABIDAAAdAAAAVQMQAFgAAAASAwAALQAAAFUDEABYAAAA4wIAABkAAABVAxAAWAAAAOQCAAAZAAAAVQMQAFgAAADlAgAAGQAAAFUDEABYAAAAYQMAABIAAABVAxAAWAAAAGIDAAAdAAAAVQMQAFgAAACNAAAACQAAAAEAAAACAAAAAwAAAAYAAAALAAAAFQAAACgAAABOAAAAmwAAADQBAABVAxAAWAAAAMoAAAARAAAAVQMQAFgAAADDAAAAGQAAAFUDEABYAAAA1gAAAA0AAABVAxAAWAAAANcAAAANAAAAVQMQAFgAAADeAAAAJgAAAFUDEABYAAAA3wAAAB4AAABVAxAAWAAAAOAAAAAcAAAAAQAAAAEAAAACAAAAAgAAAAIAAAADAAAAAwAAAAQAAAAFAAAABwAAAFUDEABYAAAAjgEAABwAAABVAxAAWAAAAJcBAAAvAAAAVQMQAFgAAAC2AQAAHAAAAFUDEABYAAAAvgEAAB8AAABVAxAAWAAAAMsBAAAjAAAAVQMQAFgAAADZAQAAFAAAAFUDEABYAAAABwIAAB8AAABVAxAAWAAAAAgCAAAYAAAAVQMQAFgAAADAAQAAGQAAAFUDEABYAAAAyQEAACUAAABVAxAAWAAAAMcBAAAcAAAAVQMQAFgAAADGAQAAFQAAAFUDEABYAAAA+AAAABUAAABVAxAAWAAAAAQBAAAkAAAAVQMQAFgAAAAFAQAAJwAAAFUDEABYAAAABgEAACgAAABVAxAAWAAAAAcBAAAkAAAAVQMQAFgAAAASAQAAIAAAAFUDEABYAAAACwEAACsAAABVAxAAWAAAAAsBAAAYAAAAVQMQAFgAAAAMAQAAKgAAAFUDEABYAAAAGwEAACkAAABVAxAAWAAAACYBAAAmAAAAVQMQAFgAAAAgAQAAHgAAAFUDEABYAAAAIQEAAB4AAABVAxAAWAAAACIBAAAnAAAAVQMQAFgAAAAjAQAAFQAAAFUDEABYAAAAJAEAABUAAABVAxAAWAAAAOIAAAAVAAAAVQMQAFgAAADpAAAAGAAAAFUDEABYAAAA6AAAABEAAAAAAAACAAEAA4AAgAKAAYADQABAAkABQAPAAMACwAHAAyAAIAIgASADoACgAqABoANgAGACYAFgA+AA4ALgAeADEAAQAhABEAOQAJACkAGQA1AAUAJQAVAD0ADQAtAB0AMwADACMAEwA7AAsAKwAbADcABwAnABcAPwAPAC8AHwAwgACAIIAQgDiACIAogBiANIAEgCSAFIA8gAyALIAcgDKAAoAigBKAOoAKgCqAGoA2gAaAJoAWgD6ADoAugB6AMYABgCGAEYA5gAmAKYAZgDWABYAlgBWAPYANgC2AHYAzgAOAI4ATgDuAC4ArgBuAN4AHgCeAF4A/gA+AL4AfgDBAAEAgQBBAOEAIQChAGEA0QARAJEAUQDxADEAsQBxAMkACQCJAEkA6QApAKkAaQDZABkAmQBZAPkAOQC5AHkAxQAFAIUARQDlACUApQBlANUAFQCVAFUA9QA1ALUAdQDNAA0AjQBNAO0ALQCtAG0A3QAdAJ0AXQD9AD0AvQB9AMMAAwCDAEMA4wAjAKMAYwDTABMAkwBTAPMAMwCzAHMAywALAIsASwDrACsAqwBrANsAGwCbAFsA+wA7ALsAewDHAAcAhwBHAOcAJwCnAGcA1wAXAJcAVwD3ADcAtwB3AM8ADwCPAE8A7wAvAK8AbwDfAB8AnwBfAP8APwC/AH8AwIAAgICAQIDggCCAoIBggNCAEICQgFCA8IAwgLCAcIDIgAiAiIBIgOiAKICogGiA2IAYgJiAWID4gDiAuIB4gMSABICEgESA5IAkgKSAZIDUgBSAlIBUgPSANIC0gHSAzIAMgIyATIDsgCyArIBsgNyAHICcgFyA/IA8gLyAfIDCgAKAgoBCgOKAIoCigGKA0oASgJKAUoDygDKAsoBygMqACoCKgEqA6oAqgKqAaoDagBqAmoBagPqAOoC6gHqAxoAGgIaARoDmgCaApoBmgNaAFoCWgFaA9oA2gLaAdoDOgA6AjoBOgO6ALoCugG6A3oAegJ6AXoD+gD6AvoB+gMGAAYCBgEGA4YAhgKGAYYDRgBGAkYBRgPGAMYCxgHGAyYAJgImASYDpgCmAqYBpgNmAGYCZgFmA+YA5gLmAeYDFgAWAhYBFgOWAJYClgGWA1YAVgJWAVYD1gDWAtYB1gM2ADYCNgE2A7YAtgK2AbYDdgB2AnYBdgP2APYC9gH2Aw4ADgIOAQ4DjgCOAo4BjgNOAE4CTgFOA84AzgLOAc4DLgAuAi4BLgOuAK4CrgGuA24AbgJuAW4D7gDuAu4B7gMeAB4CHgEeA54AngKeAZ4DXgBeAl4BXgPeAN4C3gHeAz4APgI+AT4DvgC+Ar4BvgN+AH4CfgF+A/4A/gL+Af4DAQABAgEBAQOBAIECgQGBA0EAQQJBAUEDwQDBAsEBwQMhACECIQEhA6EAoQKhAaEDYQBhAmEBYQPhAOEC4QHhAxEAEQIRAREDkQCRApEBkQNRAFECUQFRA9EA0QLRAdEDMQAxAjEBMQOxALECsQGxA3EAcQJxAXED8QDxAvEB8QMJAAkCCQEJA4kAiQKJAYkDSQBJAkkBSQPJAMkCyQHJAykAKQIpASkDqQCpAqkBqQNpAGkCaQFpA+kA6QLpAekDGQAZAhkBGQOZAJkCmQGZA1kAWQJZAVkD2QDZAtkB2QM5ADkCOQE5A7kAuQK5AbkDeQB5AnkBeQP5APkC+QH5AwUABQIFAQUDhQCFAoUBhQNFAEUCRQFFA8UAxQLFAcUDJQAlAiUBJQOlAKUCpQGlA2UAZQJlAWUD5QDlAuUB5QMVABUCFQEVA5UAlQKVAZUDVQBVAlUBVQPVANUC1QHVAzUANQI1ATUDtQC1ArUBtQN1AHUCdQF1A/UA9QL1AfUDDQANAg0BDQONAI0CjQGNA00ATQJNAU0DzQDNAs0BzQMtAC0CLQEtA60ArQKtAa0DbQBtAm0BbQPtAO0C7QHtAx0AHQIdAR0DnQCdAp0BnQNdAF0CXQFdA90A3QLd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////eXDxMQAAAAAfbcT+AAAAALymFxkAAAAARFno5v////8fbcT+AAAAACiZZ6IAAAAAWQPkxQAAAACn/Bs6/////yiZZ6IAAAAAjJfF4QAAAADgdK14AAAAACCLUof/////jJfF4QAAAAC7GFBKAAAAALYK+vQAAAAASvUFC/////+7GFBKAAAAALYK+vQAAAAAuxhQSgAAAABF56+1/////7YK+vQAAAAA4HSteAAAAACMl8XhAAAAAHRoOh7/////4HSteAAAAABZA+TFAAAAACiZZ6IAAAAA2GaYXf////9ZA+TFAAAAALymFxkAAAAAH23E/gAAAADhkjsB/////7ymFxkAAAAAHA+x/wAAAAD5so8MAAAAAAdNcPP/////HA+x/wAAAACkSeurAAAAABP5rr0AAAAA7QZRQv////+kSeurAAAAAKLXa+cAAAAAKEB0bQAAAADYv4uS/////6LXa+cAAAAA12k+VgAAAAAoCAnxAAAAANj39g7/////12k+VgAAAADd91P4AAAAAPbyMz4AAAAACg3Mwf/////d91P4AAAAAMk8nIMAAAAAKRqU2wAAAADX5Wsk/////8k8nIMAAAAAQAKfzQAAAADnv3+YAAAAABlAgGf/////QAKfzQAAAADdIJAlAAAAAPirOv0AAAAACFTFAv/////dIJAlAAAAAPirOv0AAAAA3SCQJQAAAAAj32/a//////irOv0AAAAA579/mAAAAABAAp/NAAAAAMD9YDL/////579/mAAAAAApGpTbAAAAAMk8nIMAAAAAN8NjfP////8pGpTbAAAAAPbyMz4AAAAA3fdT+AAAAAAjCKwH//////byMz4AAAAAKAgJ8QAAAADXaT5WAAAAACmWwan/////KAgJ8QAAAAAoQHRtAAAAAKLXa+cAAAAAXiiUGP////8oQHRtAAAAABP5rr0AAAAApEnrqwAAAABcthRU/////xP5rr0AAAAA+bKPDAAAAAAcD7H/AAAAAOTwTgD/////+bKPDAAAAAAEQ+z/AAAAAH5VSAYAAAAAgqq3+f////8EQ+z/AAAAAKm6hbAAAAAAv0FouQAAAABBvpdG/////6m6hbAAAAAAiqYJ6gAAAAAP5b1nAAAAAPEaQpj/////iqYJ6gAAAADEFCJcAAAAALad2O4AAAAASmInEf/////EFCJcAAAAAGOdx/kAAAAA1QQXOAAAAAAr++jH/////2Odx/kAAAAAoZr1iAAAAADBUkjYAAAAAD+ttyf/////oZr1iAAAAAACPU3RAAAAAGcqaJMAAAAAmdWXbP////8CPU3RAAAAAIkoxCsAAAAA1Cc7/AAAAAAs2MQD/////4koxCsAAAAAhyMT/gAAAABXTlYfAAAAAKmxqeD/////hyMT/gAAAABJ0X+dAAAAAE0S0ckAAAAAs+0uNv////9J0X+dAAAAAGMFvt4AAAAAcJMufgAAAACQbNGB/////2MFvt4AAAAAi0lHRAAAAAA7B7r2AAAAAMX4RQn/////i0lHRAAAAABiRxTzAAAAAFByTVAAAAAAsI2yr/////9iRxTzAAAAAGW6GXMAAAAAClmq5AAAAAD2plUb/////2W6GXMAAAAAYHDYwQAAAADfVTanAAAAACGqyVj/////YHDYwQAAAACTINUSAAAAAGhtTv8AAAAAmJKxAP////+TINUSAAAAAGhtTv8AAAAAkyDVEgAAAABt3yrt/////2htTv8AAAAA31U2pwAAAABgcNjBAAAAAKCPJz7/////31U2pwAAAAAKWarkAAAAAGW6GXMAAAAAm0XmjP////8KWarkAAAAAFByTVAAAAAAYkcU8wAAAACeuOsM/////1ByTVAAAAAAOwe69gAAAACLSUdEAAAAAHW2uLv/////Owe69gAAAABwky5+AAAAAGMFvt4AAAAAnfpBIf////9wky5+AAAAAE0S0ckAAAAASdF/nQAAAAC3LoBi/////00S0ckAAAAAV05WHwAAAACHIxP+AAAAAHnc7AH/////V05WHwAAAADUJzv8AAAAAIkoxCsAAAAAd9c71P/////UJzv8AAAAAGcqaJMAAAAAAj1N0QAAAAD+wrIu/////2cqaJMAAAAAwVJI2AAAAAChmvWIAAAAAF9lCnf/////wVJI2AAAAADVBBc4AAAAAGOdx/kAAAAAnWI4Bv/////VBBc4AAAAALad2O4AAAAAxBQiXAAAAAA8692j/////7ad2O4AAAAAD+W9ZwAAAACKpgnqAAAAAHZZ9hX/////D+W9ZwAAAAC/QWi5AAAAAKm6hbAAAAAAV0V6T/////+/QWi5AAAAAH5VSAYAAAAABEPs/wAAAAD8vBMA/////35VSAYAAAAAtRD7/wAAAABAOiQDAAAAAMDF2/z/////tRD7/wAAAAAwyciyAAAAAKciOrcAAAAAWd3FSP////8wyciyAAAAAJ4LS+sAAAAAj6ncZAAAAABxViOb/////54LS+sAAAAAxKQOXwAAAAASk7LtAAAAAO5sTRL/////xKQOXwAAAADYAXP6AAAAAEtABTUAAAAAtb/6yv/////YAXP6AAAAAB9rmosAAAAA8eSV1gAAAAAPG2op/////x9rmosAAAAA2EgY0wAAAADKzNOQAAAAADYzLG//////2EgY0wAAAAC9s9suAAAAAB3NrPsAAAAA4zJTBP////+9s9suAAAAAOuvcP4AAAAAyIU3HAAAAAA4esjj/////+uvcP4AAAAAmsr2nwAAAAAfZd7HAAAAAOGaITj/////msr2nwAAAAA0IUbgAAAAAExlcHsAAAAAtJqPhP////80IUbgAAAAAP0QTUcAAAAAR8be9QAAAAC5OSEK//////0QTUcAAAAAWt0L9AAAAAAMQ1BNAAAAAPS8r7L/////Wt0L9AAAAABu3eV1AAAAAKRZPOMAAAAAXKbDHP////9u3eV1AAAAAH4A4sMAAAAA3STSpAAAAAAj2y1b/////34A4sMAAAAAC9D2FQAAAADmVw7/AAAAABqo8QD/////C9D2FQAAAAAsq4T/AAAAAD23sg8AAAAAw0hN8P////8sq4T/AAAAAJUUlKkAAAAAG2fHvwAAAADlmDhA/////5UUlKkAAAAAoIcP5gAAAABgJ0lwAAAAAKDYto//////oIcP5gAAAAAKiUdTAAAAAFlSE/IAAAAAp63sDf////8KiUdTAAAAAB/Fi/cAAAAAOeA+QQAAAADHH8G+/////x/Fi/cAAAAAOuTngAAAAAA6Uy3dAAAAAMas0iL/////OuTngAAAAACm97vLAAAAAIjFApsAAAAAeDr9ZP////+m97vLAAAAAJ7hcyIAAAAAjcur/QAAAABzNFQC/////57hcyIAAAAAJsm//AAAAABi7aooAAAAAJ4SVdf/////Jsm//AAAAAAw2faVAAAAAHkfes8AAAAAh+CFMP////8w2faVAAAAAPhp8tkAAAAAa4JLhgAAAACVfbR5//////hp8tkAAAAAy58mOwAAAAC8lxL5AAAAAERo7Qb/////y58mOwAAAAARc/XvAAAAAHX3MVkAAAAAiwjOpv////8Rc/XvAAAAAK4gm2oAAAAAoju/6AAAAABexEAX/////64gm2oAAAAA+DqPuwAAAADz3TuuAAAAAA0ixFH/////+DqPuwAAAAC7MmwJAAAAAICX0/8AAAAAgGgsAP////+7MmwJAAAAAICX0/8AAAAAuzJsCQAAAABFzZP2/////4CX0/8AAAAA8907rgAAAAD4Oo+7AAAAAAjFcET/////8907rgAAAACiO7/oAAAAAK4gm2oAAAAAUt9klf////+iO7/oAAAAAHX3MVkAAAAAEXP17wAAAADvjAoQ/////3X3MVkAAAAAvJcS+QAAAADLnyY7AAAAADVg2cT/////vJcS+QAAAABrgkuGAAAAAPhp8tkAAAAACJYNJv////9rgkuGAAAAAHkfes8AAAAAMNn2lQAAAADQJglq/////3kfes8AAAAAYu2qKAAAAAAmyb/8AAAAANo2QAP/////Yu2qKAAAAACNy6v9AAAAAJ7hcyIAAAAAYh6M3f////+Ny6v9AAAAAIjFApsAAAAApve7ywAAAABaCEQ0/////4jFApsAAAAAOlMt3QAAAAA65OeAAAAAAMYbGH//////OlMt3QAAAAA54D5BAAAAAB/Fi/cAAAAA4Tp0CP////854D5BAAAAAFlSE/IAAAAAColHUwAAAAD2dris/////1lSE/IAAAAAYCdJcAAAAACghw/mAAAAAGB48Bn/////YCdJcAAAAAAbZ8e/AAAAAJUUlKkAAAAAa+trVv////8bZ8e/AAAAAD23sg8AAAAALKuE/wAAAADUVHsA/////z23sg8AAAAA5lcO/wAAAAAL0PYVAAAAAPUvCer/////5lcO/wAAAADdJNKkAAAAAH4A4sMAAAAAgv8dPP/////dJNKkAAAAAKRZPOMAAAAAbt3ldQAAAACSIhqK/////6RZPOMAAAAADENQTQAAAABa3Qv0AAAAAKYi9Av/////DENQTQAAAABHxt71AAAAAP0QTUcAAAAAA++yuP////9Hxt71AAAAAExlcHsAAAAANCFG4AAAAADM3rkf/////0xlcHsAAAAAH2XexwAAAACayvafAAAAAGY1CWD/////H2XexwAAAADIhTccAAAAAOuvcP4AAAAAFVCPAf/////IhTccAAAAAB3NrPsAAAAAvbPbLgAAAABDTCTR/////x3NrPsAAAAAyszTkAAAAADYSBjTAAAAACi35yz/////yszTkAAAAADx5JXWAAAAAB9rmosAAAAA4ZRldP/////x5JXWAAAAAEtABTUAAAAA2AFz+gAAAAAo/owF/////0tABTUAAAAAEpOy7QAAAADEpA5fAAAAADxb8aD/////EpOy7QAAAACPqdxkAAAAAJ4LS+sAAAAAYvS0FP////+PqdxkAAAAAKciOrcAAAAAMMnIsgAAAADQNjdN/////6ciOrcAAAAAQDokAwAAAAC1EPv/AAAAAEvvBAD/////QDokAwAAAAAsxP7/AAAAABAfkgEAAAAA8OBt/v////8sxP7/AAAAACW857MAAAAAnmsgtgAAAABilN9J/////yW857MAAAAAFljo6wAAAAC7lGpjAAAAAEVrlZz/////Fljo6wAAAADBjoNgAAAAAEsdHO0AAAAAteLjEv/////BjoNgAAAAAIwVxfoAAAAA5pd7MwAAAAAaaITM/////4wVxfoAAAAAUNDqjAAAAADJkrnVAAAAADdtRir/////UNDqjAAAAACVwvrTAAAAAF6Eh48AAAAAont4cP////+VwvrTAAAAANHNZjAAAAAA8Pth+wAAAAAQBJ4E/////9HNZjAAAAAAocib/gAAAAAkt6caAAAAANxIWOX/////ocib/gAAAAC8+C+hAAAAAJkp4sYAAAAAZ9YdOf////+8+C+hAAAAAP3xBuEAAAAArIMPegAAAABUfPCF//////3xBuEAAAAAr+7OSAAAAABHl231AAAAALlokgr/////r+7OSAAAAACxIYT0AAAAAGyL0EsAAAAAlHQvtP////+xIYT0AAAAAFI8SncAAAAACRCC4gAAAAD3730d/////1I8SncAAAAA0vTjxAAAAADdqJ2jAAAAACNXYlz/////0vTjxAAAAABqWIcXAAAAAACd6v4AAAAAAGMVAf////9qWIcXAAAAAHwYnP8AAAAAiUYhDgAAAAB3ud7x/////3wYnP8AAAAAxYHAqgAAAABmG7y+AAAAAJrkQ0H/////xYHAqgAAAABMzL7mAAAAAIw8324AAAAAdMMgkf////9MzL7mAAAAAANiw1QAAAAARFeP8QAAAAC8qHAO/////wNiw1QAAAAAYBDx9wAAAAA2uLk/AAAAAMpHRsD/////YBDx9wAAAAA1sUKCAAAAAJTGYdwAAAAAbDmeI/////81sUKCAAAAAHd5rswAAAAAaADCmQAAAACY/z1m/////3d5rswAAAAAqi0CJAAAAABydHT9AAAAAI6LiwL/////qi0CJAAAAACtcv78AAAAAGK3HScAAAAAnkji2P////+tcv78AAAAAB8HPJcAAAAAr4+NzgAAAABRcHIx/////x8HPJcAAAAA9U/E2gAAAAChg/SEAAAAAF98C3v/////9U/E2gAAAAA8lK08AAAAAKB6tPgAAAAAYIVLB/////88lK08AAAAAFFmgPAAAAAA3py4VwAAAAAiY0eo/////1FmgPAAAAAAsjUIbAAAAAD2pxboAAAAAApY6Rf/////sjUIbAAAAAC6AqC8AAAAAFNpFK0AAAAArZbrUv////+6AqC8AAAAAGkA/goAAAAA147D/wAAAAApcTwA/////2kA/goAAAAA8Cjh/wAAAADMTdoHAAAAADSyJfj/////8Cjh/wAAAACspGGvAAAAAG2kfLoAAAAAk1uDRf////+spGGvAAAAAAeRZekAAAAAnwQtaQAAAABh+9KW/////weRZekAAAAA93WqWgAAAAC/L2jvAAAAAEHQlxD/////93WqWgAAAABITm75AAAAAGYZnzkAAAAAmuZgxv////9ITm75AAAAANk1oYcAAAAAOGoe2QAAAADIleEm/////9k1oYcAAAAAVq9k0AAAAAA7ObCUAAAAAMXGT2v/////Vq9k0AAAAAALvzcqAAAAAP2vfvwAAAAAA1CBA/////8LvzcqAAAAAL+w4P0AAAAAj0DlIAAAAABxvxrf/////7+w4P0AAAAALwxCnAAAAAAkf8fKAAAAANyAODX/////LwxCnAAAAAAlvvbdAAAAADDZi38AAAAA0CZ0gP////8lvvbdAAAAAD9nw0IAAAAAExck9wAAAADt6NsI/////z9nw0IAAAAAJPiU8gAAAACV4spRAAAAAGsdNa7/////JPiU8gAAAAAm/bFxAAAAAE0LXuUAAAAAs/ShGv////8m/bFxAAAAAJ7Z0MAAAAAA+wRmqAAAAAAF+5lX/////57Z0MAAAAAANQFEEQAAAABmx2r/AAAAAJo4lQD/////NQFEEQAAAAB5nS//AAAAAHkRZhQAAAAAh+6Z6/////95nS//AAAAAC8KBaYAAAAA1yjewgAAAAAp1yE9/////y8KBaYAAAAAkXL04wAAAACkW4B0AAAAAFykf4v/////kXL04wAAAADoO89OAAAAANs+kfMAAAAAJcFuDP/////oO89OAAAAAJ6WTfYAAAAAXoPKRQAAAACifDW6/////56WTfYAAAAAWRbQfAAAAAALJ4PfAAAAAPXYfCD/////WRbQfAAAAAB/s9jIAAAAAMYRvJ4AAAAAOu5DYf////9/s9jIAAAAAMwOxx0AAAAAaCND/gAAAACY3LwB/////8wOxx0AAAAATzH1+wAAAAAKJlAtAAAAAPbZr9L/////TzH1+wAAAADdrx6SAAAAAEHGM9IAAAAAvznMLf/////drx6SAAAAAKIlcNcAAAAAeq1IigAAAACGUrd1/////6IlcNcAAAAA3mWONgAAAAAwhB76AAAAANB74QX/////3mWONgAAAABavkbuAAAAAD3QmF0AAAAAwy9nov////9avkbuAAAAAIXFTWYAAAAAl3qr6gAAAABphVQV/////4XFTWYAAAAAmRVSuAAAAAAZHaixAAAAAOfiV07/////mRVSuAAAAACvTbYEAAAAAKLl9P8AAAAAXhoLAP////+vTbYEAAAAAKLl9P8AAAAAr022BAAAAABRskn7/////6Ll9P8AAAAAGR2osQAAAACZFVK4AAAAAGfqrUf/////GR2osQAAAACXeqvqAAAAAIXFTWYAAAAAezqymf////+XeqvqAAAAAD3QmF0AAAAAWr5G7gAAAACmQbkR/////z3QmF0AAAAAMIQe+gAAAADeZY42AAAAACKaccn/////MIQe+gAAAAB6rUiKAAAAAKIlcNcAAAAAXtqPKP////96rUiKAAAAAEHGM9IAAAAA3a8ekgAAAAAjUOFt/////0HGM9IAAAAACiZQLQAAAABPMfX7AAAAALHOCgT/////CiZQLQAAAABoI0P+AAAAAMwOxx0AAAAANPE44v////9oI0P+AAAAAMYRvJ4AAAAAf7PYyAAAAACBTCc3/////8YRvJ4AAAAACyeD3wAAAABZFtB8AAAAAKfpL4P/////CyeD3wAAAABeg8pFAAAAAJ6WTfYAAAAAYmmyCf////9eg8pFAAAAANs+kfMAAAAA6DvPTgAAAAAYxDCx/////9s+kfMAAAAApFuAdAAAAACRcvTjAAAAAG+NCxz/////pFuAdAAAAADXKN7CAAAAAC8KBaYAAAAA0fX6Wf/////XKN7CAAAAAHkRZhQAAAAAeZ0v/wAAAACHYtAA/////3kRZhQAAAAAZsdq/wAAAAA1AUQRAAAAAMv+u+7/////Zsdq/wAAAAD7BGaoAAAAAJ7Z0MAAAAAAYiYvP//////7BGaoAAAAAE0LXuUAAAAAJv2xcQAAAADaAk6O/////00LXuUAAAAAleLKUQAAAAAk+JTyAAAAANwHaw3/////leLKUQAAAAATFyT3AAAAAD9nw0IAAAAAwZg8vf////8TFyT3AAAAADDZi38AAAAAJb723QAAAADbQQki/////zDZi38AAAAAJH/HygAAAAAvDEKcAAAAANHzvWP/////JH/HygAAAACPQOUgAAAAAL+w4P0AAAAAQU8fAv////+PQOUgAAAAAP2vfvwAAAAAC783KgAAAAD1QMjV//////2vfvwAAAAAOzmwlAAAAABWr2TQAAAAAKpQmy//////OzmwlAAAAAA4ah7ZAAAAANk1oYcAAAAAJ8peeP////84ah7ZAAAAAGYZnzkAAAAASE5u+QAAAAC4sZEG/////2YZnzkAAAAAvy9o7wAAAAD3dapaAAAAAAmKVaX/////vy9o7wAAAACfBC1pAAAAAAeRZekAAAAA+W6aFv////+fBC1pAAAAAG2kfLoAAAAArKRhrwAAAABUW55Q/////22kfLoAAAAAzE3aBwAAAADwKOH/AAAAABDXHgD/////zE3aBwAAAADXjsP/AAAAAGkA/goAAAAAl/8B9f/////XjsP/AAAAAFNpFK0AAAAAugKgvAAAAABG/V9D/////1NpFK0AAAAA9qcW6AAAAACyNQhsAAAAAE7K95P/////9qcW6AAAAADenLhXAAAAAFFmgPAAAAAAr5l/D//////enLhXAAAAAKB6tPgAAAAAPJStPAAAAADEa1LD/////6B6tPgAAAAAoYP0hAAAAAD1T8TaAAAAAAuwOyX/////oYP0hAAAAACvj43OAAAAAB8HPJcAAAAA4fjDaP////+vj43OAAAAAGK3HScAAAAArXL+/AAAAABTjQED/////2K3HScAAAAAcnR0/QAAAACqLQIkAAAAAFbS/dv/////cnR0/QAAAABoAMKZAAAAAHd5rswAAAAAiYZRM/////9oAMKZAAAAAJTGYdwAAAAANbFCggAAAADLTr19/////5TGYdwAAAAANri5PwAAAABgEPH3AAAAAKDvDgj/////Nri5PwAAAABEV4/xAAAAAANiw1QAAAAA/Z08q/////9EV4/xAAAAAIw8324AAAAATMy+5gAAAAC0M0EZ/////4w8324AAAAAZhu8vgAAAADFgcCqAAAAADt+P1X/////Zhu8vgAAAACJRiEOAAAAAHwYnP8AAAAAhOdjAP////+JRiEOAAAAAACd6v4AAAAAaliHFwAAAACWp3jo/////wCd6v4AAAAA3aidowAAAADS9OPEAAAAAC4LHDv/////3aidowAAAAAJEILiAAAAAFI8SncAAAAArsO1iP////8JEILiAAAAAGyL0EsAAAAAsSGE9AAAAABP3nsL/////2yL0EsAAAAAR5dt9QAAAACv7s5IAAAAAFERMbf/////R5dt9QAAAACsgw96AAAAAP3xBuEAAAAAAw75Hv////+sgw96AAAAAJkp4sYAAAAAvPgvoQAAAABEB9Be/////5kp4sYAAAAAJLenGgAAAAChyJv+AAAAAF83ZAH/////JLenGgAAAADw+2H7AAAAANHNZjAAAAAALzKZz//////w+2H7AAAAAF6Eh48AAAAAlcL60wAAAABrPQUs/////16Eh48AAAAAyZK51QAAAABQ0OqMAAAAALAvFXP/////yZK51QAAAADml3szAAAAAIwVxfoAAAAAdOo6Bf/////ml3szAAAAAEsdHO0AAAAAwY6DYAAAAAA/cXyf/////0sdHO0AAAAAu5RqYwAAAAAWWOjrAAAAAOqnFxT/////u5RqYwAAAACeayC2AAAAACW857MAAAAA20MYTP////+eayC2AAAAABAfkgEAAAAALMT+/wAAAADUOwEA/////xAfkgEAAAAAC7H//wAAAADGD8kAAAAAADrwNv//////C7H//wAAAABVj3a0AAAAAGnnkrUAAAAAlxhtSv////9Vj3a0AAAAACIkNuwAAAAAGy6xYgAAAADl0U6d/////yIkNuwAAAAArKo9YQAAAADsBtDsAAAAABT5LxP/////rKo9YQAAAABqN+36AAAAANOTtjIAAAAALWxJzf////9qN+36AAAAALmAko0AAAAA0aNK1QAAAAAvXLUq/////7mAko0AAAAAcztr1AAAAAAn2+COAAAAANkkH3H/////cztr1AAAAABQLiwxAAAAALSqO/sAAAAATFXEBP////9QLiwxAAAAAG1psP4AAAAA67bfGQAAAAAVSSDm/////21psP4AAAAA2frLoQAAAACpU2PGAAAAAFesnDn/////2frLoQAAAABKimbhAAAAALWhXnkAAAAAS16hhv////9KimbhAAAAAGWaj0kAAAAAnxw09QAAAABh48sK/////2Waj0kAAAAAsGG/9AAAAAA6aRBLAAAAAMaW77T/////sGG/9AAAAACb/ft3AAAAAIoZJOIAAAAAdubbHf////+b/ft3AAAAAPc4ZMUAAAAASdMCowAAAAC3LP1c//////c4ZMUAAAAAE4dPGAAAAACp09f+AAAAAFcsKAH/////E4dPGAAAAACm4qb/AAAAAN+AWA0AAAAAIX+n8v////+m4qb/AAAAAI0aVqsAAAAA58Q1vgAAAAAZO8pB/////40aVqsAAAAAPZkV5wAAAABU4CluAAAAAKwf1pH/////PZkV5wAAAABMAIFVAAAAACJ6TPEAAAAA3oWzDv////9MAIFVAAAAAKbQIvgAAAAAAen2PgAAAAD/FgnB/////6bQIvgAAAAAYp/vggAAAAA3NPvbAAAAAMnLBCT/////Yp/vggAAAAAh/SbNAAAAAGIPIZkAAAAAnvDeZv////8h/SbNAAAAAJwyySQAAAAAWN5X/QAAAACoIagC/////5wyySQAAAAAZN0c/QAAAADz91YmAAAAAA0Iqdn/////ZN0c/QAAAABaEt6XAAAAAIiIFs4AAAAAeHfpMf////9aEt6XAAAAAKh4LNsAAAAAAolIhAAAAAD+drd7/////6h4LNsAAAAAjNZwPQAAAADkhYT4AAAAABx6ewf/////jNZwPQAAAAB/AcXwAAAAAC6e+1YAAAAA0mEEqf////9/AcXwAAAAAHdcvmwAAAAARofB5wAAAAC6eD4Y/////3dcvmwAAAAAPrgnvQAAAACwDoCsAAAAAFDxf1P/////PrgnvQAAAABT3cYLAAAAANmduv8AAAAAJ2JFAP////9T3cYLAAAAAOcE5/8AAAAA01MRBwAAAAAtrO74/////+cE5/8AAAAA7+XzrwAAAABwrPK5AAAAAJBTDUb/////7+XzrwAAAADe47fpAAAAAA+VdWgAAAAA8WqKl//////e47fpAAAAAI5hZlsAAAAAe7Ag7wAAAACFT98Q/////45hZlsAAAAA0kKb+QAAAACnINs4AAAAAFnfJMf/////0kKb+QAAAABHkkuIAAAAAFKhs9gAAAAArl5MJ/////9HkkuIAAAAAJY22dAAAAAAel8MlAAAAACGoPNr/////5Y22dAAAAAADQH+KgAAAAC+OV38AAAAAELGogP/////DQH+KgAAAAB4OPr9AAAAAFvRHSAAAAAApS7i3/////94OPr9AAAAAB8f4ZwAAAAAHYdMygAAAADjeLM1/////x8f4ZwAAAAAWKZa3gAAAABxXd1+AAAAAI+iIoH/////WKZa3gAAAAA4bYVDAAAAAFBb7/YAAAAAsKQQCf////84bYVDAAAAAKjq1PIAAAAAckMMUQAAAACOvPOu/////6jq1PIAAAAADv9lcgAAAADOeATlAAAAADKH+xr/////Dv9lcgAAAACg4FTBAAAAAC5hzqcAAAAA0p4xWP////+g4FTBAAAAAHWWDBIAAAAAKulc/wAAAADWFqMA/////3WWDBIAAAAAKlQ//wAAAAATn50TAAAAAO1gYuz/////KlQ//wAAAABr452mAAAAAI2IW8IAAAAAc3ekPf////9r452mAAAAADisT+QAAAAAvC7NcwAAAABE0TKM/////zisT+QAAAAApm+OTwAAAAArDlPzAAAAANXxrAz/////pm+OTwAAAAD1GoT2AAAAAL/7CEUAAAAAQQT3uv/////1GoT2AAAAAJl7f30AAAAACdsg3wAAAAD3JN8g/////5l7f30AAAAA/iBVyQAAAABMIh6eAAAAALTd4WH//////iBVyQAAAAD+t44eAAAAANxxK/4AAAAAJI7UAf/////+t44eAAAAAFJ6GPwAAAAABjWKLAAAAAD6ynXT/////1J6GPwAAAAAZprDkgAAAABTwsDRAAAAAK09Py7/////ZprDkgAAAADFftzXAAAAAH9On4kAAAAAgbFgdv/////FftzXAAAAAGrGUjcAAAAA4V3z+QAAAAAfogwG/////2rGUjcAAAAAnPeP7gAAAAAlj91cAAAAANtwIqP/////nPeP7gAAAAAQ9QVnAAAAANnYWuoAAAAAJyelFf////8Q9QVnAAAAALBk3bgAAAAAfyIXsQAAAACB3ehO/////7Bk3bgAAAAASFN/BQAAAABE4/D/AAAAALwcDwD/////SFN/BQAAAAAeSvj/AAAAAC1F7QMAAAAA07oS/P////8eSvj/AAAAAByqOLIAAAAAzlTGtwAAAAAyqzlI/////xyqOLIAAAAAlIv76gAAAADfVpVlAAAAACGpapr/////lIv76gAAAACY11NeAAAAAB3y/O0AAAAA4w0DEv////+Y11NeAAAAADYQSfoAAAAArOPJNQAAAABUHDbK/////zYQSfoAAAAAJ7fxigAAAACaRwPXAAAAAGa4/Cj/////J7fxigAAAACFSKbSAAAAADFreZEAAAAAz5SGbv////+FSKbSAAAAABr7FS4AAAAA4UzR+wAAAAAfsy4E/////xr7FS4AAAAAHTha/gAAAAA7U/8cAAAAAMWsAOP/////HTha/gAAAABWn1mfAAAAABvKW8gAAAAA5TWkN/////9Wn1mfAAAAAC3p5N8AAAAAG2QgfAAAAADlm9+D/////y3p5N8AAAAA8N+LRgAAAABZehb2AAAAAKeF6Qn/////8N+LRgAAAABN2c7zAAAAAI3XD04AAAAAcyjwsf////9N2c7zAAAAAK9AM3UAAAAATayY4wAAAACzU2cc/////69AM3UAAAAA7VBgwwAAAACLymulAAAAAHU1lFr/////7VBgwwAAAABKdy4VAAAAAF9JH/8AAAAAobbgAP////9Kdy4VAAAAABQIeP8AAAAATmF7EAAAAACynoTv/////xQIeP8AAAAA50D9qAAAAACrW0zAAAAAAFWksz//////50D9qAAAAABQELflAAAAAB21/XAAAAAA40oCj/////9QELflAAAAAERPiVIAAAAA/G9U8gAAAAAEkKsN/////0RPiVIAAAAAYzpY9wAAAAAYOAFCAAAAAOjH/r3/////YzpY9wAAAABBBjqAAAAAAAZNkt0AAAAA+rJtIv////9BBjqAAAAAABb6QcsAAAAA3JiimwAAAAAkZ11k/////xb6QcsAAAAAeZusIQAAAABrjMb9AAAAAJVzOQL/////eZusIQAAAAB8ip/8AAAAAP9icSkAAAAAAZ2O1v////98ip/8AAAAAES3U5UAAAAAiqfvzwAAAAB2WBAw/////0S3U5UAAAAAMK2I2QAAAADChfaGAAAAAD56CXn/////MK2I2QAAAACa7mI6AAAAAOK/QPkAAAAAHkC/Bv////+a7mI6AAAAAFUbr+8AAAAAc1LuWQAAAACNrRGm/////1Ubr+8AAAAATzPkaQAAAAA3rhLpAAAAAMlR7Rb/////TzPkaQAAAABiKQa7AAAAADr3zq4AAAAAxggxUf////9iKQa7AAAAAO5CowgAAAAAIa/a/wAAAADfUCUA/////+5CowgAAAAAEOLL/wAAAAC4HDUKAAAAAEjjyvX/////EOLL/wAAAAAyWaitAAAAAN3YF7wAAAAAIyfoQ/////8yWaitAAAAAHs5a+gAAAAAScxRawAAAAC3M66U/////3s5a+gAAAAAcmV1WAAAAADJNjvwAAAAADfJxA//////cmV1WAAAAADx1eP4AAAAAH4s6jsAAAAAgtMVxP/////x1eP4AAAAADwsoIUAAAAAT6Bb2gAAAACxX6Ql/////zwsoIUAAAAAbhcEzwAAAACanpmWAAAAAGZhZmn/////bhcEzwAAAACwXuQnAAAAAOhr3/wAAAAAGJQgA/////+wXuQnAAAAADRukP0AAAAAgRI7IwAAAAB/7cTc/////zRukP0AAAAAlpJimgAAAACKdzXMAAAAAHaIyjP/////lpJimgAAAAD/0MfcAAAAAK9ylYEAAAAAUY1qfv//////0MfcAAAAABtgfEAAAAAAKbe+9wAAAADXSEEI/////xtgfEAAAAAAZJ/R8QAAAABwjwVUAAAAAJBw+qv/////ZJ/R8QAAAABgVJRvAAAAAAZxZ+YAAAAA+o6YGf////9gVJRvAAAAAD78Qb8AAAAAqX8qqgAAAABXgNVV/////z78Qb8AAAAAfQPqDgAAAACnsJD/AAAAAFlPbwD/////fQPqDgAAAAAYyfz+AAAAAD4bvxYAAAAAwuRA6f////8Yyfz+AAAAAIMZOKQAAAAAOjdjxAAAAADGyJw7/////4MZOKQAAAAA0Hrf4gAAAAB0MZh2AAAAAIzOZ4n/////0Hrf4gAAAADZfpBMAAAAAN1KSPQAAAAAI7W3C//////ZfpBMAAAAAIt6pvUAAAAADxYOSAAAAADx6fG3/////4t6pvUAAAAAWBrAegAAAADizqbgAAAAAB4xWR//////WBrAegAAAADahGDHAAAAADKTk6AAAAAAzmxsX//////ahGDHAAAAAOymbxsAAAAAx4qG/gAAAAA5dXkB/////+ymbxsAAAAAGrKH+wAAAAB4T6EvAAAAAIiwXtD/////GrKH+wAAAAAM1S2QAAAAAPXGidMAAAAACzl2LP////8M1S2QAAAAAOr9J9YAAAAA+shCjAAAAAAGN71z/////+r9J9YAAAAANnxANAAAAAD9WJz6AAAAAAOnYwX/////NnxANAAAAABnoWftAAAAAE43yV8AAAAAssg2oP////9noWftAAAAAAi+I2QAAAAAhPqZ6wAAAAB8BWYU/////wi+I2QAAAAAen+ttgAAAAD7eVizAAAAAAWGp0z/////en+ttgAAAABiLVsCAAAAAGU5/f8AAAAAm8YCAP////9iLVsCAAAAAGU5/f8AAAAAYi1bAgAAAACe0qT9/////2U5/f8AAAAA+3lYswAAAAB6f622AAAAAIaAUkn/////+3lYswAAAACE+pnrAAAAAAi+I2QAAAAA+EHcm/////+E+pnrAAAAAE43yV8AAAAAZ6Fn7QAAAACZXpgS/////043yV8AAAAA/Vic+gAAAAA2fEA0AAAAAMqDv8v//////Vic+gAAAAD6yEKMAAAAAOr9J9YAAAAAFgLYKf/////6yEKMAAAAAPXGidMAAAAADNUtkAAAAAD0KtJv//////XGidMAAAAAeE+hLwAAAAAasof7AAAAAOZNeAT/////eE+hLwAAAADHiob+AAAAAOymbxsAAAAAFFmQ5P/////Hiob+AAAAADKTk6AAAAAA2oRgxwAAAAAme584/////zKTk6AAAAAA4s6m4AAAAABYGsB6AAAAAKjlP4X/////4s6m4AAAAAAPFg5IAAAAAIt6pvUAAAAAdYVZCv////8PFg5IAAAAAN1KSPQAAAAA2X6QTAAAAAAngW+z/////91KSPQAAAAAdDGYdgAAAADQet/iAAAAADCFIB3/////dDGYdgAAAAA6N2PEAAAAAIMZOKQAAAAAfebHW/////86N2PEAAAAAD4bvxYAAAAAGMn8/gAAAADoNgMB/////z4bvxYAAAAAp7CQ/wAAAAB9A+oOAAAAAIP8FfH/////p7CQ/wAAAACpfyqqAAAAAD78Qb8AAAAAwgO+QP////+pfyqqAAAAAAZxZ+YAAAAAYFSUbwAAAACgq2uQ/////wZxZ+YAAAAAcI8FVAAAAABkn9HxAAAAAJxgLg7/////cI8FVAAAAAApt773AAAAABtgfEAAAAAA5Z+Dv/////8pt773AAAAAK9ylYEAAAAA/9DH3AAAAAABLzgj/////69ylYEAAAAAinc1zAAAAACWkmKaAAAAAGptnWX/////inc1zAAAAACBEjsjAAAAADRukP0AAAAAzJFvAv////+BEjsjAAAAAOhr3/wAAAAAsF7kJwAAAABQoRvY/////+hr3/wAAAAAmp6ZlgAAAABuFwTPAAAAAJLo+zD/////mp6ZlgAAAABPoFvaAAAAADwsoIUAAAAAxNNfev////9PoFvaAAAAAH4s6jsAAAAA8dXj+AAAAAAPKhwH/////34s6jsAAAAAyTY78AAAAAByZXVYAAAAAI6aiqf/////yTY78AAAAABJzFFrAAAAAHs5a+gAAAAAhcaUF/////9JzFFrAAAAAN3YF7wAAAAAMlmorQAAAADOpldS/////93YF7wAAAAAuBw1CgAAAAAQ4sv/AAAAAPAdNAD/////uBw1CgAAAAAhr9r/AAAAAO5CowgAAAAAEr1c9/////8hr9r/AAAAADr3zq4AAAAAYikGuwAAAACe1vlE/////zr3zq4AAAAAN64S6QAAAABPM+RpAAAAALHMG5b/////N64S6QAAAABzUu5ZAAAAAFUbr+8AAAAAq+RQEP////9zUu5ZAAAAAOK/QPkAAAAAmu5iOgAAAABmEZ3F/////+K/QPkAAAAAwoX2hgAAAAAwrYjZAAAAANBSdyb/////woX2hgAAAACKp+/PAAAAAES3U5UAAAAAvEisav////+Kp+/PAAAAAP9icSkAAAAAfIqf/AAAAACEdWAD//////9icSkAAAAAa4zG/QAAAAB5m6whAAAAAIdkU97/////a4zG/QAAAADcmKKbAAAAABb6QcsAAAAA6gW+NP/////cmKKbAAAAAAZNkt0AAAAAQQY6gAAAAAC/+cV//////wZNkt0AAAAAGDgBQgAAAABjOlj3AAAAAJ3Fpwj/////GDgBQgAAAAD8b1TyAAAAAERPiVIAAAAAvLB2rf/////8b1TyAAAAAB21/XAAAAAAUBC35QAAAACw70ga/////x21/XAAAAAAq1tMwAAAAADnQP2oAAAAABm/Alf/////q1tMwAAAAABOYXsQAAAAABQIeP8AAAAA7PeHAP////9OYXsQAAAAAF9JH/8AAAAASncuFQAAAAC2iNHq/////19JH/8AAAAAi8prpQAAAADtUGDDAAAAABOvnzz/////i8prpQAAAABNrJjjAAAAAK9AM3UAAAAAUb/Miv////9NrJjjAAAAAI3XD04AAAAATdnO8wAAAACzJjEM/////43XD04AAAAAWXoW9gAAAADw34tGAAAAABAgdLn/////WXoW9gAAAAAbZCB8AAAAAC3p5N8AAAAA0xYbIP////8bZCB8AAAAABvKW8gAAAAAVp9ZnwAAAACqYKZg/////xvKW8gAAAAAO1P/HAAAAAAdOFr+AAAAAOPHpQH/////O1P/HAAAAADhTNH7AAAAABr7FS4AAAAA5gTq0f/////hTNH7AAAAADFreZEAAAAAhUim0gAAAAB7t1kt/////zFreZEAAAAAmkcD1wAAAAAnt/GKAAAAANlIDnX/////mkcD1wAAAACs48k1AAAAADYQSfoAAAAAyu+2Bf////+s48k1AAAAAB3y/O0AAAAAmNdTXgAAAABoKKyh/////x3y/O0AAAAA31aVZQAAAACUi/vqAAAAAGx0BBX/////31aVZQAAAADOVMa3AAAAAByqOLIAAAAA5FXHTf/////OVMa3AAAAAC1F7QMAAAAAHkr4/wAAAADitQcA/////y1F7QMAAAAAROPw/wAAAABIU38FAAAAALisgPr/////ROPw/wAAAAB/IhexAAAAALBk3bgAAAAAUJsiR/////9/IhexAAAAANnYWuoAAAAAEPUFZwAAAADwCvqY/////9nYWuoAAAAAJY/dXAAAAACc94/uAAAAAGQIcBH/////JY/dXAAAAADhXfP5AAAAAGrGUjcAAAAAljmtyP/////hXfP5AAAAAH9On4kAAAAAxX7c1wAAAAA7gSMo/////39On4kAAAAAU8LA0QAAAABmmsOSAAAAAJplPG3/////U8LA0QAAAAAGNYosAAAAAFJ6GPwAAAAAroXnA/////8GNYosAAAAANxxK/4AAAAA/reOHgAAAAACSHHh/////9xxK/4AAAAATCIengAAAAD+IFXJAAAAAALfqjb/////TCIengAAAAAJ2yDfAAAAAJl7f30AAAAAZ4SAgv////8J2yDfAAAAAL/7CEUAAAAA9RqE9gAAAAAL5XsJ/////7/7CEUAAAAAKw5T8wAAAACmb45PAAAAAFqQcbD/////Kw5T8wAAAAC8Ls1zAAAAADisT+QAAAAAyFOwG/////+8Ls1zAAAAAI2IW8IAAAAAa+OdpgAAAACVHGJZ/////42IW8IAAAAAE5+dEwAAAAAqVD//AAAAANarwAD/////E5+dEwAAAAAq6Vz/AAAAAHWWDBIAAAAAi2nz7f////8q6Vz/AAAAAC5hzqcAAAAAoOBUwQAAAABgH6s+/////y5hzqcAAAAAzngE5QAAAAAO/2VyAAAAAPIAmo3/////zngE5QAAAAByQwxRAAAAAKjq1PIAAAAAWBUrDf////9yQwxRAAAAAFBb7/YAAAAAOG2FQwAAAADIknq8/////1Bb7/YAAAAAcV3dfgAAAABYplreAAAAAKhZpSH/////cV3dfgAAAAAdh0zKAAAAAB8f4ZwAAAAA4eAeY/////8dh0zKAAAAAFvRHSAAAAAAeDj6/QAAAACIxwUC/////1vRHSAAAAAAvjld/AAAAAANAf4qAAAAAPP+AdX/////vjld/AAAAAB6XwyUAAAAAJY22dAAAAAAaskmL/////96XwyUAAAAAFKhs9gAAAAAR5JLiAAAAAC5bbR3/////1Khs9gAAAAApyDbOAAAAADSQpv5AAAAAC69ZAb/////pyDbOAAAAAB7sCDvAAAAAI5hZlsAAAAAcp6ZpP////97sCDvAAAAAA+VdWgAAAAA3uO36QAAAAAiHEgW/////w+VdWgAAAAAcKzyuQAAAADv5fOvAAAAABEaDFD/////cKzyuQAAAADTUxEHAAAAAOcE5/8AAAAAGfsYAP/////TUxEHAAAAANmduv8AAAAAU93GCwAAAACtIjn0/////9mduv8AAAAAsA6ArAAAAAA+uCe9AAAAAMJH2EL/////sA6ArAAAAABGh8HnAAAAAHdcvmwAAAAAiaNBk/////9Gh8HnAAAAAC6e+1YAAAAAfwHF8AAAAACB/joP/////y6e+1YAAAAA5IWE+AAAAACM1nA9AAAAAHQpj8L/////5IWE+AAAAAACiUiEAAAAAKh4LNsAAAAAWIfTJP////8CiUiEAAAAAIiIFs4AAAAAWhLelwAAAACm7SFo/////4iIFs4AAAAA8/dWJgAAAABk3Rz9AAAAAJwi4wL/////8/dWJgAAAABY3lf9AAAAAJwyySQAAAAAZM022/////9Y3lf9AAAAAGIPIZkAAAAAIf0mzQAAAADfAtky/////2IPIZkAAAAANzT72wAAAABin++CAAAAAJ5gEH3/////NzT72wAAAAAB6fY+AAAAAKbQIvgAAAAAWi/dB/////8B6fY+AAAAACJ6TPEAAAAATACBVQAAAAC0/36q/////yJ6TPEAAAAAVOApbgAAAAA9mRXnAAAAAMNm6hj/////VOApbgAAAADnxDW+AAAAAI0aVqsAAAAAc+WpVP/////nxDW+AAAAAN+AWA0AAAAApuKm/wAAAABaHVkA/////9+AWA0AAAAAqdPX/gAAAAATh08YAAAAAO14sOf/////qdPX/gAAAABJ0wKjAAAAAPc4ZMUAAAAACcebOv////9J0wKjAAAAAIoZJOIAAAAAm/37dwAAAABlAgSI/////4oZJOIAAAAAOmkQSwAAAACwYb/0AAAAAFCeQAv/////OmkQSwAAAACfHDT1AAAAAGWaj0kAAAAAm2Vwtv////+fHDT1AAAAALWhXnkAAAAASopm4QAAAAC2dZke/////7WhXnkAAAAAqVNjxgAAAADZ+suhAAAAACcFNF7/////qVNjxgAAAADrtt8ZAAAAAG1psP4AAAAAk5ZPAf/////rtt8ZAAAAALSqO/sAAAAAUC4sMQAAAACw0dPO/////7SqO/sAAAAAJ9vgjgAAAABzO2vUAAAAAI3ElCv/////J9vgjgAAAADRo0rVAAAAALmAko0AAAAAR39tcv/////Ro0rVAAAAANOTtjIAAAAAajft+gAAAACWyBIF/////9OTtjIAAAAA7AbQ7AAAAACsqj1hAAAAAFRVwp7/////7AbQ7AAAAAAbLrFiAAAAACIkNuwAAAAA3tvJE/////8bLrFiAAAAAGnnkrUAAAAAVY92tAAAAACrcIlL/////2nnkrUAAAAAxg/JAAAAAAALsf//AAAAAPVOAAD/////xg/JAAAAAACuAxAAWAAAABgAAAAVAAAArgMQAFgAAAAaAAAAIwAAAK4DEABYAAAAGgAAAC0AAACuAxAAWAAAABsAAAAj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";

// src/fndsa.ts
var SECRET = 1345;
var PUBLIC = 897;
var SIGNATURE = 666;
var MESSAGE = 256;
var IO = SECRET + PUBLIC + SIGNATURE + MESSAGE + 32;
var loaded;
function wasm() {
  if (!loaded) {
    const bytes2 = import_buffer4.Buffer.from(FNDSA_WASM_BASE64, "base64");
    loaded = new WebAssembly.Instance(new WebAssembly.Module(bytes2), {}).exports;
  }
  return loaded;
}
function window() {
  const instance = wasm();
  return new Uint8Array(instance.memory.buffer, instance.io(), IO);
}
function fnDsa512KeyPair(seed) {
  if (seed.length !== 32) throw new TypeError("An FN-DSA seed is 32 bytes");
  const io = window();
  io.set(seed, 0);
  wasm().keygen();
  const out = window();
  const keys = { secretKey: out.slice(0, SECRET), publicKey: out.slice(SECRET, SECRET + PUBLIC) };
  out.fill(0, 0, SECRET);
  return keys;
}
function fnDsa512Sign(secretKey, message) {
  if (secretKey.length !== SECRET || message.length > MESSAGE) throw new TypeError("Invalid FN-DSA signing input");
  if (!globalThis.crypto?.getRandomValues) throw new Error("FN-DSA signing requires Web Crypto randomness");
  const io = window();
  io.set(secretKey, 0);
  io.set(message, SECRET + PUBLIC + SIGNATURE);
  io.set(globalThis.crypto.getRandomValues(new Uint8Array(32)), SECRET + PUBLIC + SIGNATURE + MESSAGE);
  const signed = wasm().sign(message.length) === 1;
  const out = window();
  const signature = out.slice(SECRET + PUBLIC, SECRET + PUBLIC + SIGNATURE);
  out.fill(0, 0, SECRET);
  if (!signed) throw new TypeError("Not an FN-DSA secret key");
  return signature;
}
function fnDsa512Verify(publicKey, message, signature) {
  if (publicKey.length !== PUBLIC || signature.length !== SIGNATURE || message.length > MESSAGE) return false;
  const io = window();
  io.set(publicKey, SECRET);
  io.set(signature, SECRET + PUBLIC);
  io.set(message, SECRET + PUBLIC + SIGNATURE);
  return wasm().verify(message.length) === 1;
}

// src/keys.ts
function schemeKeyAddressV1(key) {
  const scheme = KEY_SCHEMES_V1[key.scheme];
  if (!scheme) throw new TypeError("Unknown key scheme");
  const bytes2 = fixedHexV1(key.key, scheme.publicKeyBytes, "key");
  switch (key.scheme) {
    case "secp256k1":
      return walletAddress(bytes2);
    case "ed25519":
      return ed25519Address(bytes2);
    case "fndsa512":
      return fnDsa512Address(bytes2);
    case "mldsa65":
      return mlDsa65Address(bytes2);
  }
}
function verifySchemeSignatureV1(key, message, signature) {
  const scheme = KEY_SCHEMES_V1[key.scheme];
  if (!scheme || signature.length !== scheme.signatureBytes) return false;
  const bytes2 = import_buffer5.Buffer.from(key.key, "hex");
  if (bytes2.length !== scheme.publicKeyBytes) return false;
  switch (key.scheme) {
    case "secp256k1":
      if (message.length !== 32) return false;
      try {
        return secp256k1.verify(signature, message, bytes2, { prehash: false, lowS: true });
      } catch {
        return false;
      }
    case "ed25519":
      return verifyEd25519(message, bytes2, signature);
    case "fndsa512":
      return fnDsa512Verify(bytes2, message, signature);
    case "mldsa65":
      return ml_dsa65.verify(signature, message, bytes2);
  }
}
function secp256k1SignerV1(privateKey) {
  if (privateKey.length !== 32) throw new TypeError("A secp256k1 private key is 32 bytes");
  const secret = Uint8Array.from(privateKey);
  const key = { scheme: "secp256k1", key: import_buffer5.Buffer.from(secp256k1.getPublicKey(secret, true)).toString("hex") };
  const signMessage = (message) => {
    if (message.length !== 32) throw new TypeError("A secp256k1 key signs a 32-byte digest");
    return secp256k1.sign(message, secret, { prehash: false, lowS: true, format: "compact" });
  };
  return Object.freeze({ key: Object.freeze(key), address: schemeKeyAddressV1(key), signMessage });
}
function mlDsa65SignerV1(seed) {
  if (seed.length !== 32) throw new TypeError("Expected a 32-byte ML-DSA-65 seed");
  const { secretKey, publicKey } = ml_dsa65.keygen(seed);
  const key = { scheme: "mldsa65", key: import_buffer5.Buffer.from(publicKey).toString("hex") };
  return Object.freeze({ key: Object.freeze(key), address: schemeKeyAddressV1(key), signMessage: (message) => ml_dsa65.sign(message, secretKey) });
}
function fnDsa512SignerV1(seed) {
  const { secretKey, publicKey } = fnDsa512KeyPair(seed);
  const key = { scheme: "fndsa512", key: import_buffer5.Buffer.from(publicKey).toString("hex") };
  return Object.freeze({ key: Object.freeze(key), address: schemeKeyAddressV1(key), signMessage: (message) => fnDsa512Sign(secretKey, message) });
}
var AGENT_KEY_ID_BYTES_V1 = 32;
function agentKeyIdV1(key) {
  const scheme = KEY_SCHEMES_V1[key.scheme];
  if (!scheme) throw new TypeError("Unknown key scheme");
  return sha256Bytes(import_buffer5.Buffer.from([scheme.byte]), fixedHexV1(key.key, scheme.publicKeyBytes, "key"));
}

// src/signing.ts
var MAX_MULTISIG_MEMBERS_V1 = 16;
var DOMAIN_TYPE = "EIP712Domain(string name,string version,uint256 chainId,bytes32 salt)";
var ACTION_TYPE = "Action(address account,address signer,uint64 nonce,uint16 module,uint16 action,bytes32 payload)";
var ED25519_ACTION_PREFIX = import_buffer6.Buffer.from("Hydoria/action/v1\0", "ascii");
var keccak256 = (...parts) => import_buffer6.Buffer.from(keccak_256(import_buffer6.Buffer.concat(parts)));
var ascii = (text) => import_buffer6.Buffer.from(text, "ascii");
function word(value) {
  if (value < 0n || value >= 1n << 256n) throw new TypeError("EIP-712 word out of range");
  return import_buffer6.Buffer.from(value.toString(16).padStart(64, "0"), "hex");
}
function domainParts(domain) {
  if (typeof domain?.evmChainId !== "bigint" || domain.evmChainId <= 0n || domain.evmChainId >= 1n << 64n || typeof domain.chainDomain !== "string" || !/^[0-9a-f]{64}$/.test(domain.chainDomain) || /^0+$/.test(domain.chainDomain)) {
    throw new TypeError("Signing domain needs a nonzero u64 EVM chain ID and a nonzero 32-byte chain domain");
  }
  return { chainId: domain.evmChainId, salt: import_buffer6.Buffer.from(domain.chainDomain, "hex") };
}
function signingDomainSeparatorV1(domain) {
  const { chainId, salt } = domainParts(domain);
  return keccak256(keccak256(ascii(DOMAIN_TYPE)), keccak256(ascii("Hydoria")), keccak256(ascii("1")), word(chainId), salt);
}
function actionFields(action) {
  if (typeof action.nonce !== "bigint" || action.nonce < 0n || action.nonce >= 1n << 64n || !Number.isInteger(action.module) || action.module < 0 || action.module > 65535 || !Number.isInteger(action.action) || action.action < 0 || action.action > 65535) {
    throw new TypeError("Invalid action identity");
  }
  return { account: addressBytes(action.account), signer: addressBytes(action.signer), payload: keccak256(action.payload) };
}
function actionDigestV1(domain, action) {
  const fields2 = actionFields(action);
  const struct = keccak256(
    keccak256(ascii(ACTION_TYPE)),
    word(BigInt(`0x${fields2.account.toString("hex")}`)),
    word(BigInt(`0x${fields2.signer.toString("hex")}`)),
    word(action.nonce),
    word(BigInt(action.module)),
    word(BigInt(action.action)),
    fields2.payload
  );
  return keccak256(import_buffer6.Buffer.from([25, 1]), signingDomainSeparatorV1(domain), struct);
}
function actionTypedDataV1(domain, action) {
  const { chainId, salt } = domainParts(domain);
  const fields2 = actionFields(action);
  return {
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "salt", type: "bytes32" }
      ],
      Action: [
        { name: "account", type: "address" },
        { name: "signer", type: "address" },
        { name: "nonce", type: "uint64" },
        { name: "module", type: "uint16" },
        { name: "action", type: "uint16" },
        { name: "payload", type: "bytes32" }
      ]
    },
    primaryType: "Action",
    domain: { name: "Hydoria", version: "1", chainId: chainId.toString(), salt: `0x${salt.toString("hex")}` },
    message: {
      account: parseAddress(action.account),
      signer: parseAddress(action.signer),
      nonce: action.nonce.toString(),
      module: action.module,
      action: action.action,
      payload: `0x${fields2.payload.toString("hex")}`
    }
  };
}
function ed25519ActionMessageV1(digest) {
  if (digest.length !== 32) throw new TypeError("Expected a 32-byte digest");
  return import_buffer6.Buffer.concat([ED25519_ACTION_PREFIX, digest]);
}
var PROOF_SCHEMES = { wallet: "secp256k1", ed25519: "ed25519", mldsa65: "mldsa65", fndsa512: "fndsa512" };
function proofKey(proof) {
  const scheme = Object.hasOwn(PROOF_SCHEMES, proof?.kind) ? PROOF_SCHEMES[proof.kind] : void 0;
  const sizes = scheme && KEY_SCHEMES_V1[scheme];
  if (!scheme || !sizes || typeof proof.publicKey !== "string" || !new RegExp(`^[0-9a-f]{${sizes.publicKeyBytes * 2}}$`).test(proof.publicKey) || typeof proof.signature !== "string" || !new RegExp(`^[0-9a-f]{${sizes.signatureBytes * 2}}$`).test(proof.signature)) {
    throw new TypeError("Invalid key proof");
  }
  return { key: { scheme, key: proof.publicKey }, signature: import_buffer6.Buffer.from(proof.signature, "hex") };
}
function keyProofMessageV1(scheme, digest) {
  if (digest.length !== 32) throw new TypeError("Expected a 32-byte digest");
  return scheme === "secp256k1" ? import_buffer6.Buffer.from(digest) : ed25519ActionMessageV1(digest);
}
function keyProofAddressV1(proof) {
  return schemeKeyAddressV1(proofKey(proof).key);
}
function keyProofSignerV1(proof, digest) {
  const { key, signature } = proofKey(proof);
  if (!verifySchemeSignatureV1(key, keyProofMessageV1(key.scheme, digest), signature)) throw new TypeError("Invalid key proof signature");
  return schemeKeyAddressV1(key);
}
async function keyProofV1(signer, digest) {
  const kind = signer.key.scheme === "secp256k1" ? "wallet" : signer.key.scheme;
  if (kind !== "wallet" && kind !== "ed25519" && kind !== "fndsa512" && kind !== "mldsa65") throw new TypeError(`A ${kind} key proves no action`);
  const signature = import_buffer6.Buffer.from(await signer.signMessage(keyProofMessageV1(signer.key.scheme, digest)));
  const proof = Object.freeze({ kind, publicKey: signer.key.key, signature: signature.toString("hex") });
  keyProofSignerV1(proof, digest);
  return proof;
}
function walletProofFromSignatureV1(digest, signature) {
  const hex = typeof signature === "string" ? signature.replace(/^0x/, "") : "";
  if (digest.length !== 32 || !/^[0-9a-fA-F]{130}$/.test(hex)) throw new TypeError("Expected a 65-byte wallet signature");
  const bytes2 = import_buffer6.Buffer.from(hex, "hex");
  const v = bytes2[64];
  const recovery = v >= 27 ? v - 27 : v;
  if (recovery !== 0 && recovery !== 1) throw new TypeError("Invalid wallet signature recovery byte");
  const recovered = secp256k1.Signature.fromBytes(bytes2.subarray(0, 64), "compact").addRecoveryBit(recovery);
  const publicKey = recovered.recoverPublicKey(digest).toBytes(true);
  const lowS = recovered.hasHighS() ? new secp256k1.Signature(recovered.r, secp256k1.Point.CURVE().n - recovered.s) : recovered;
  const proof = Object.freeze({
    kind: "wallet",
    publicKey: import_buffer6.Buffer.from(publicKey).toString("hex"),
    signature: import_buffer6.Buffer.from(lowS.toBytes("compact")).toString("hex")
  });
  keyProofSignerV1(proof, digest);
  return proof;
}
function encodeKeyProofV1(proof) {
  const { key, signature } = proofKey(proof);
  return import_buffer6.Buffer.concat([encodeSchemeKeyV1(key, "proof key"), signature]);
}
function decodeKeyProofV1(bytes2, offset) {
  const entry = Object.entries(PROOF_SCHEMES).find(([, scheme2]) => KEY_SCHEMES_V1[scheme2].byte === bytes2[offset]);
  if (!entry) throw new TypeError("Unknown key proof kind");
  const [kind, scheme] = entry;
  const { publicKeyBytes, signatureBytes } = KEY_SCHEMES_V1[scheme];
  const end = offset + 1 + publicKeyBytes + signatureBytes;
  if (end > bytes2.length) throw new TypeError("Truncated key proof");
  const proof = Object.freeze({
    kind,
    publicKey: bytes2.subarray(offset + 1, offset + 1 + publicKeyBytes).toString("hex"),
    signature: bytes2.subarray(offset + 1 + publicKeyBytes, end).toString("hex")
  });
  return { proof, next: end };
}
function canonicalMultisigV1(value) {
  if (!Array.isArray(value?.members) || value.members.length === 0 || value.members.length > MAX_MULTISIG_MEMBERS_V1) {
    throw new TypeError(`A multisig has 1 to ${MAX_MULTISIG_MEMBERS_V1} members`);
  }
  const members = value.members.map((member) => parseAddress(member, "member")).sort();
  members.forEach((member, i) => {
    accountBytes(member, "member");
    if (i > 0 && members[i - 1] === member) throw new TypeError("Multisig members must be distinct");
  });
  if (!Number.isInteger(value.threshold) || value.threshold < 1 || value.threshold > members.length) {
    throw new TypeError("Multisig threshold must be between 1 and its member count");
  }
  return Object.freeze({ threshold: value.threshold, members: Object.freeze(members) });
}
function encodeMultisigV1(value) {
  const multisig = canonicalMultisigV1(value);
  return import_buffer6.Buffer.concat([import_buffer6.Buffer.from([multisig.threshold, multisig.members.length]), ...multisig.members.map((m) => addressBytes(m))]);
}
function decodeMultisigV1(bytes2, offset) {
  if (offset + 2 > bytes2.length) throw new TypeError("Truncated multisig");
  const threshold = bytes2[offset], count2 = bytes2[offset + 1];
  const end = offset + 2 + 20 * count2;
  if (count2 > MAX_MULTISIG_MEMBERS_V1 || end > bytes2.length) throw new TypeError("Invalid multisig");
  const members = Array.from({ length: count2 }, (_, i) => addressFromBytes(bytes2.subarray(offset + 2 + 20 * i, offset + 22 + 20 * i)));
  const multisig = canonicalMultisigV1({ threshold, members });
  if (multisig.members.some((member, i) => member !== members[i])) throw new TypeError("Multisig members are not in canonical order");
  return { multisig, next: end };
}
function verifyMultisigProofsV1(multisig, digest, proofs) {
  const canonical = canonicalMultisigV1(multisig);
  if (proofs.length < canonical.threshold || proofs.length > canonical.members.length) throw new TypeError("Multisig proof count is outside the threshold");
  let previous;
  for (const proof of proofs) {
    const signer = keyProofSignerV1(proof, digest);
    if (previous !== void 0 && previous >= signer) throw new TypeError("Multisig proofs must be in ascending signer order");
    if (!canonical.members.includes(signer)) throw new TypeError("A multisig proof is not a member's");
    previous = signer;
  }
}
function sortMultisigProofsV1(proofs) {
  return proofs.map((proof) => ({ proof, address: keyProofAddressV1(proof) })).sort((a, b) => a.address < b.address ? -1 : a.address > b.address ? 1 : 0).map((entry) => entry.proof);
}

// src/lane-frame.ts
var import_buffer7 = __toESM(require_buffer(), 1);
var MAX_LANE_UNSIGNED_BYTES_V1 = 1984;
var MAX_LANE_ACTION_BYTES_V1 = 27009;
var NO_LANE_SIGNATURE_V1 = 0;
function splitLaneFrameV1(frame) {
  const bytes2 = import_buffer7.Buffer.from(frame);
  if (bytes2.length < 2 || bytes2.length > MAX_LANE_ACTION_BYTES_V1) throw new TypeError("Lane frame size out of bounds");
  const byte = bytes2[bytes2.length - 1];
  if (byte === NO_LANE_SIGNATURE_V1) return Object.freeze({ unsigned: bytes2.subarray(0, bytes2.length - 1) });
  const entry = Object.entries(KEY_SCHEMES_V1).find(([, scheme]) => scheme.byte === byte);
  if (!entry) throw new TypeError("Lane frame names no known scheme");
  const split2 = bytes2.length - 1 - entry[1].signatureBytes;
  if (split2 < 1 || split2 > MAX_LANE_UNSIGNED_BYTES_V1) throw new TypeError("Agent frame size out of bounds");
  return Object.freeze({
    unsigned: bytes2.subarray(0, split2),
    signed: Object.freeze({ scheme: entry[0], signature: bytes2.subarray(split2, bytes2.length - 1) })
  });
}
function laneActionIdV1(unsigned, agentKey) {
  if (agentKey === void 0) return sha256Bytes(unsigned, import_buffer7.Buffer.from([NO_LANE_SIGNATURE_V1])).toString("hex");
  return sha256Bytes(unsigned, agentKeyIdV1(agentKey), import_buffer7.Buffer.from([KEY_SCHEMES_V1[agentKey.scheme].byte])).toString("hex");
}
async function signLaneFrameV1(unsigned, digest, signer) {
  if (unsigned.length > MAX_LANE_UNSIGNED_BYTES_V1) throw new TypeError("Agent frame exceeds its bound");
  const signature = import_buffer7.Buffer.from(await signer.signMessage(digest));
  if (!verifySchemeSignatureV1(signer.key, digest, signature)) throw new TypeError("The agent's signature does not verify");
  const frame = import_buffer7.Buffer.concat([unsigned, signature, import_buffer7.Buffer.from([KEY_SCHEMES_V1[signer.key.scheme].byte])]);
  return Object.freeze({ canonicalTransaction: frame.toString("hex"), requestId: laneActionIdV1(unsigned, signer.key), agentKey: signer.key });
}
function ownerLaneFrameV1(unsigned) {
  const frame = import_buffer7.Buffer.concat([unsigned, import_buffer7.Buffer.from([NO_LANE_SIGNATURE_V1])]);
  if (frame.length > MAX_LANE_ACTION_BYTES_V1) throw new TypeError("Owner frame exceeds its bound");
  return Object.freeze({ canonicalTransaction: frame.toString("hex"), requestId: laneActionIdV1(unsigned) });
}
function inspectLaneFrameV1(input) {
  const exact = input?.canonicalTransaction;
  if (typeof exact !== "string" || exact.length % 2 !== 0 || !/^[0-9a-f]+$/.test(exact)) throw new TypeError("Invalid lane submission");
  const { unsigned, signed } = splitLaneFrameV1(import_buffer7.Buffer.from(exact, "hex"));
  if (signed === void 0 !== (input.agentKey === void 0) || signed && signed.scheme !== input.agentKey.scheme)
    throw new TypeError("The frame is not of its agent key's scheme");
  if (input.requestId !== laneActionIdV1(unsigned, input.agentKey)) throw new TypeError("Lane request identity changed");
  return unsigned;
}

// src/signin.ts
var import_buffer8 = __toESM(require_buffer(), 1);
var SIGN_IN_TYPE = "SignIn(address account,string site,string origin,bytes32 nonce,uint64 expiresMs)";
var DOMAIN_TYPE2 = [
  { name: "name", type: "string" },
  { name: "version", type: "string" },
  { name: "chainId", type: "uint256" },
  { name: "salt", type: "bytes32" }
];
function fields(signIn) {
  const text = (value, label) => {
    if (typeof value !== "string" || value.length === 0 || value.length > 256 || !/^[\x20-\x7e]+$/.test(value)) {
      throw new TypeError(`Sign-in ${label} must be 1 to 256 printable ASCII characters`);
    }
    return value;
  };
  if (typeof signIn?.nonce !== "string" || !/^[0-9a-f]{64}$/.test(signIn.nonce)) throw new TypeError("Sign-in nonce must be 32 bytes of hex");
  if (typeof signIn.expiresMs !== "bigint" || signIn.expiresMs <= 0n || signIn.expiresMs >= 1n << 64n) {
    throw new TypeError("Sign-in expiry must be a nonzero millisecond time");
  }
  return { account: parseAddress(signIn.account, "account"), site: text(signIn.site, "site"), origin: text(signIn.origin, "origin") };
}
var word2 = (value) => import_buffer8.Buffer.from(value.toString(16).padStart(64, "0"), "hex");
function signInDigestV1(domain, signIn) {
  const f = fields(signIn);
  const struct = keccak256(
    keccak256(import_buffer8.Buffer.from(SIGN_IN_TYPE, "ascii")),
    word2(BigInt(f.account)),
    keccak256(import_buffer8.Buffer.from(f.site, "ascii")),
    keccak256(import_buffer8.Buffer.from(f.origin, "ascii")),
    import_buffer8.Buffer.from(signIn.nonce, "hex"),
    word2(signIn.expiresMs)
  );
  return keccak256(import_buffer8.Buffer.from([25, 1]), signingDomainSeparatorV1(domain), struct);
}
function signInTypedDataV1(domain, signIn) {
  const f = fields(signIn);
  signingDomainSeparatorV1(domain);
  return {
    types: {
      EIP712Domain: DOMAIN_TYPE2,
      SignIn: [
        { name: "account", type: "address" },
        { name: "site", type: "string" },
        { name: "origin", type: "string" },
        { name: "nonce", type: "bytes32" },
        { name: "expiresMs", type: "uint64" }
      ]
    },
    primaryType: "SignIn",
    domain: { name: "Hydoria", version: "1", chainId: domain.evmChainId.toString(), salt: `0x${domain.chainDomain}` },
    message: { account: f.account, site: f.site, origin: f.origin, nonce: `0x${signIn.nonce}`, expiresMs: signIn.expiresMs.toString() }
  };
}
function signInSignerV1(domain, signIn, proof) {
  return keyProofSignerV1(proof, signInDigestV1(domain, signIn));
}

// src/products/evm.ts
var import_buffer9 = __toESM(require_buffer(), 1);
function addressWord(account) {
  return import_buffer9.Buffer.concat([import_buffer9.Buffer.alloc(12), accountBytes(account)]);
}
function contract(value, label) {
  const bytes2 = addressBytes(value, label);
  if (bytes2.every((byte) => byte === 0) || isProtocolAddress(bytes2)) throw new TypeError(`${label} must be a contract address`);
  return bytes2;
}
var MAX_AA_INPUT_BYTES = MAX_NATIVE_CONTROL_PAYLOAD_BYTES_V2 - 59 - 49 - 93;
function prepareNativeAaEvmRequestV1(input) {
  if (input.gasLimit <= 0n || input.maxPriorityFeePerGas > input.maxFeePerGas) {
    throw new TypeError("Invalid AA EVM request");
  }
  if (input.signer !== void 0 && input.signer.toLowerCase() !== accountOwnerV1(input.account, input.subAccount)) {
    throw new TypeError("The EVM takes no agents: the account's key or multisig signs, a sub-account's master's");
  }
  let data, target, kind, value = 0n, coreAction = import_buffer9.Buffer.from([0]);
  const domain = (name) => {
    if (name !== "spot" && name !== "perp") throw new TypeError("Invalid EVM Core funds domain");
    return name === "spot" ? 1 : 2;
  };
  if (input.action === "call" || input.action === "create") {
    if (typeof input.input !== "string" || input.input.length % 2 !== 0 || input.input.length > 2 * MAX_AA_INPUT_BYTES || !/^[0-9a-f]*$/.test(input.input) || input.action === "create" && "target" in input) throw new TypeError("Invalid AA EVM input");
    data = import_buffer9.Buffer.from(input.input, "hex");
    value = input.value;
    target = input.action === "call" ? addressBytes(input.target, "target") : import_buffer9.Buffer.alloc(20);
    kind = input.action === "create" ? 0 : 1;
  } else if (input.action === "register" || input.action === "deposit") {
    target = contract(input.token, "token");
    if (input.action === "register") {
      if (input.fee.fundsDomain !== "evm" || input.policyVersion <= 0n || input.fee.amount < 0n) throw new TypeError("Invalid registration fee");
      kind = 2;
      data = import_buffer9.Buffer.concat([
        unsignedBigEndianV1(input.policyVersion, 4),
        import_buffer9.Buffer.from([4]),
        fixedHexV1(input.fee.asset, 32, "fee asset", true),
        accountBytes(input.fee.recipient, "fee recipient"),
        unsignedBigEndianV1(input.fee.amount, 16)
      ]);
    } else {
      if (input.amount <= 0n) throw new TypeError("Invalid deposit amount");
      kind = 3;
      data = import_buffer9.Buffer.concat([import_buffer9.Buffer.from([domain(input.fundsDomain)]), unsignedBigEndianV1(input.amount, 16)]);
      const asset = sha256Bytes(import_buffer9.Buffer.from("G6/erc20-asset/v2\0", "ascii"), fixedHexV1(input.domain.chainDomain, 32, "chainDomain", true), target);
      coreAction = import_buffer9.Buffer.concat([import_buffer9.Buffer.from([2, domain(input.fundsDomain)]), asset, unsignedBigEndianV1(input.amount, 16)]);
    }
  } else throw new TypeError("Invalid AA EVM action");
  const maximum = input.gasLimit * input.maxFeePerGas + value + (input.action === "register" ? input.fee.amount : 0n);
  const request = import_buffer9.Buffer.concat([
    import_buffer9.Buffer.from(input.action === "register" ? "EVC2" : "EVC1"),
    unsignedBigEndianV1(input.domain.evmChainId, 8),
    unsignedBigEndianV1(input.gasLimit, 8),
    unsignedBigEndianV1(input.maxFeePerGas, 16),
    unsignedBigEndianV1(input.maxPriorityFeePerGas, 16),
    import_buffer9.Buffer.from([kind]),
    target,
    unsignedBigEndianV1(value, 16),
    unsignedBigEndianV1(BigInt(data.length), 4),
    data
  ]);
  const payload2 = import_buffer9.Buffer.concat([
    import_buffer9.Buffer.from("APC3"),
    unsignedBigEndianV1(6n, 2),
    addressWord(input.account),
    unsignedBigEndianV1(maximum, 16),
    coreAction,
    unsignedBigEndianV1(BigInt(request.length), 4),
    request
  ]);
  return prepareNativeControlV2(input, { kind: NATIVE_CONTROL_KINDS_V2.applicationCall, version: 2, payload: payload2 });
}

// src/codec/read.ts
var import_buffer10 = __toESM(require_buffer(), 1);
function bytes(hex, maximum) {
  if (typeof hex !== "string" || hex.length / 2 > maximum || !/^(?:[0-9a-f]{2})+$/.test(hex)) {
    throw new TypeError("Expected bounded lowercase hex without prefix");
  }
  return import_buffer10.Buffer.from(hex, "hex");
}
function payload(frame, tag) {
  if (frame.length < 20 || !frame.subarray(0, 10).equals(import_buffer10.Buffer.from("843f36b2b881ab3a0100", "hex")) || frame.subarray(10, 14).toString("ascii") !== tag || frame.readUInt16BE(14) !== 4 || frame.readUInt32BE(16) !== frame.length - 20) {
    throw new TypeError("Invalid Native frame envelope");
  }
  return frame.subarray(20);
}
function retainedIntent(canonicalFrame, maximumFrameBytes) {
  if (!Number.isSafeInteger(maximumFrameBytes) || maximumFrameBytes <= 0) {
    throw new TypeError("Explicit positive frame byte bound required");
  }
  const outer = bytes(canonicalFrame, maximumFrameBytes);
  const signed = payload(outer, "NUP7");
  if (signed.length < 5) throw new TypeError("Missing signed intent");
  const intentLength = signed.readUInt32BE(0);
  if (intentLength > signed.length - 5) throw new TypeError("Truncated signed intent");
  const intent = signed.subarray(4, 4 + intentLength);
  payload(intent, "NUI6");
  return { outer, intent };
}
function inspectNativeHistoryRequestV3(canonicalFrame, maximumFrameBytes) {
  const { intent } = retainedIntent(canonicalFrame, maximumFrameBytes);
  return inspectNativeIntentV2(intent.toString("hex"), MAX_NATIVE_INTENT_BYTES_V2 + 20);
}
function inspectNativeSignedRequestV3(canonicalFrame, maximumFrameBytes) {
  const { outer, intent } = retainedIntent(canonicalFrame, maximumFrameBytes);
  return Object.freeze({
    canonicalFrame: outer.toString("hex"),
    requestId: sha256Bytes(import_buffer10.Buffer.from("G6/request/v3\0"), intent).toString("hex")
  });
}
function retainNativeSignedRequestV3(canonicalFrame, expectedRequestId, maximumFrameBytes) {
  const inspected = inspectNativeSignedRequestV3(canonicalFrame, maximumFrameBytes);
  if (!/^[0-9a-f]{64}$/.test(expectedRequestId)) {
    throw new TypeError("requestId must be lowercase 32-byte hex without prefix");
  }
  if (inspected.requestId !== expectedRequestId) {
    throw new TypeError("requestId does not identify the retained NUP7 frame");
  }
  return inspected;
}

// src/products/evm-settlement.ts
var import_buffer12 = __toESM(require_buffer(), 1);

// src/codec/lane-location.ts
var import_buffer11 = __toESM(require_buffer(), 1);
function decodeLaneSegmentIdentityV1(input) {
  const bytes2 = import_buffer11.Buffer.from(input);
  if (bytes2.length !== 43) throw new TypeError("Invalid lane segment identity length");
  const lane = bytes2.readUInt16BE(40), sequence = bytes2[42];
  const anchorHash = bytes2.subarray(8, 40).toString("hex");
  if (![3, 6, 200, 203].includes(lane) || sequence >= 100 || /^0+$/.test(anchorHash))
    throw new TypeError("Invalid lane segment identity");
  return Object.freeze({ anchorHeight: bytes2.readBigUInt64BE(0), anchorHash, lane, sequence });
}
function decodeLaneOperationLocationV1(input) {
  const bytes2 = import_buffer11.Buffer.from(input);
  if (bytes2.length !== 47) throw new TypeError("Invalid lane operation location length");
  return Object.freeze({ ...decodeLaneSegmentIdentityV1(bytes2.subarray(0, 43)), operationIndex: bytes2.readUInt32BE(43) });
}
function decodeOperationLocationV2(input) {
  const bytes2 = import_buffer11.Buffer.from(input);
  if (bytes2.length !== 12 || bytes2.readBigUInt64BE(0) === 0n) throw new TypeError("Invalid Core operation location");
  return Object.freeze({ height: bytes2.readBigUInt64BE(0), operationIndex: bytes2.readUInt32BE(8) });
}

// src/products/evm-settlement.ts
var maximumBytes = 1048576;
var zero = "00".repeat(32);
var ZERO_ADDRESS = `0x${"00".repeat(20)}`;
var invalid = () => new TypeError("Invalid canonical EVM settlement");
function decodeHydoTransferReceiptV1(exact) {
  const reader3 = new Reader(fixedHexV1(exact, exact.length === 300 ? 150 : 185, "HYDO receipt"));
  if (reader3.hex(4) !== "48545234") throw invalid();
  const requestId = reader3.hex(32), source = exact.length === 300 ? decodeOperationLocationV2(reader3.take(12)) : decodeLaneOperationLocationV1(reader3.take(47));
  const from = reader3.byte(), to = reader3.byte(), sequence = reader3.uint(8), account = reader3.address();
  const asset = reader3.hex(32), amount = reader3.uint(16), evmAddress = reader3.hex(20), callOrdinal = reader3.u32();
  const toEvm = to === 4 && (from === 1 || from === 2 || from === 3);
  if (!(toEvm || from === 4 && to === 3) || requestId === zero || account === ZERO_ADDRESS || asset === zero || amount === 0n || /^0+$/.test(evmAddress) || (toEvm ? !("height" in source) || callOrdinal !== 0 : !("lane" in source) || source.lane !== 6)) throw invalid();
  return Object.freeze({ requestId, source, from, to, sequence, account, asset, amount, evmAddress, callOrdinal });
}
var Reader = class {
  constructor(bytes2) {
    this.bytes = bytes2;
  }
  bytes;
  offset = 0;
  get remaining() {
    return this.bytes.length - this.offset;
  }
  take(length) {
    if (!Number.isSafeInteger(length) || length < 0 || length > this.remaining) throw invalid();
    const value = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }
  byte() {
    return this.take(1)[0];
  }
  u32() {
    return this.take(4).readUInt32BE();
  }
  uint(length) {
    return BigInt("0x" + this.take(length).toString("hex"));
  }
  hex(length) {
    return this.take(length).toString("hex");
  }
  address() {
    return addressFromBytes(this.take(20));
  }
};
function decodeEvmSettlementV1(exact, expectedContext, maximum) {
  if (!Number.isSafeInteger(maximum) || maximum < 40 || typeof exact !== "string" || exact.length < 80 || exact.length % 2 !== 0 || exact.length / 2 > Math.min(maximum, maximumBytes) || !/^[0-9a-f]+$/i.test(exact)) throw invalid();
  const context = fixedHexV1(expectedContext, 32, "settlement context").toString("hex");
  if (context === zero) throw invalid();
  const reader3 = new Reader(import_buffer12.Buffer.from(exact, "hex"));
  if (reader3.hex(4) !== "45534633" || reader3.hex(32) !== context) throw invalid();
  const count2 = reader3.u32();
  if (count2 > 4096 || count2 > Math.floor(reader3.remaining / 34)) throw invalid();
  const transactions = [];
  const identities = /* @__PURE__ */ new Set();
  let seenUser = false;
  for (let index = 0; index < count2; ++index) {
    const kind = reader3.byte(), request = reader3.hex(32), present2 = reader3.byte();
    const system = kind === 123 || kind === 124;
    if (kind !== 2 && kind !== 123 && kind !== 124 && kind !== 125 || request === zero || system && seenUser || identities.has(`${kind}:${request}`)) throw invalid();
    identities.add(`${kind}:${request}`);
    seenUser ||= !system;
    let native = null;
    if (present2 === 1) {
      const burned = reader3.uint(16), changeCount = reader3.u32();
      const account = kind === 125 ? reader3.address() : null;
      if (account === ZERO_ADDRESS || changeCount > Math.floor(reader3.remaining / 64) || system && changeCount === 0) throw invalid();
      const changes = [];
      let previous = "", net = 0n;
      for (let i = 0; i < changeCount; ++i) {
        const address = reader3.hex(32), expected = reader3.uint(16), replacement = reader3.uint(16);
        if (!address.startsWith("00".repeat(12)) || address <= previous || expected === replacement) throw invalid();
        previous = address;
        net += expected - replacement;
        changes.push(Object.freeze({ address, expected, replacement }));
      }
      const hydo = [];
      let incoming = 0n, outgoing = 0n, previousOrdinal = -1;
      const hydoCount = reader3.u32();
      const hydoBytes = kind === 123 ? 150 : 185;
      if (hydoCount > 4096 || hydoCount > Math.floor(reader3.remaining / hydoBytes)) throw invalid();
      for (let i = 0; i < hydoCount; ++i) {
        const receipt = decodeHydoTransferReceiptV1(reader3.hex(hydoBytes));
        if (kind === 123 && receipt.to === 4) incoming += receipt.amount;
        else if (kind !== 123 && receipt.from === 4 && receipt.source.operationIndex === index && receipt.callOrdinal > previousOrdinal) {
          outgoing += receipt.amount;
          previousOrdinal = receipt.callOrdinal;
        } else throw invalid();
        hydo.push(receipt);
      }
      if (net + incoming !== burned + outgoing || kind === 123 && (hydoCount !== 1 || burned !== 0n)) throw invalid();
      native = Object.freeze({ account, burned, changes: Object.freeze(changes), hydo: Object.freeze(hydo) });
    } else if (present2 !== 0) throw invalid();
    if (native === null && kind !== 124) throw invalid();
    transactions.push(Object.freeze({ index, kind, request, native }));
  }
  if (reader3.remaining !== 0) throw invalid();
  return Object.freeze({ context, exact: exact.toLowerCase(), transactions: Object.freeze(transactions) });
}

// src/products/evm-body.ts
var import_buffer13 = __toESM(require_buffer(), 1);
var EVM_BLOCK_BODY_MAXIMUM_BYTES_V1 = 96 * 1048576;
var receiptCeiling = 8 * 1048576;
var inputCeiling = 4194304 + 4 * 4096 + 16;
var invalid2 = () => new TypeError("Invalid canonical EVM block body");
function bodyBytes(hex) {
  if (typeof hex !== "string" || hex.length === 0 || hex.length % 2 !== 0 || hex.length > 2 * EVM_BLOCK_BODY_MAXIMUM_BYTES_V1 || !/^[0-9a-f]+$/i.test(hex)) throw invalid2();
  return import_buffer13.Buffer.from(hex, "hex");
}
function referenceFor(body) {
  const length = unsignedBigEndianV1(BigInt(body.length), 8);
  const module = unsignedBigEndianV1(6n, 2);
  const digest = sha256Bytes(import_buffer13.Buffer.from("G6/application-body/v1\0"), module, length, body);
  return import_buffer13.Buffer.concat([import_buffer13.Buffer.from("ABR1"), module, digest, length]);
}
function deriveEvmBlockBodyReferenceV1(bodyHex) {
  return referenceFor(bodyBytes(bodyHex)).toString("hex");
}
var Reader2 = class {
  constructor(bytes2) {
    this.bytes = bytes2;
  }
  bytes;
  offset = 0;
  get remaining() {
    return this.bytes.length - this.offset;
  }
  take(length) {
    if (!Number.isSafeInteger(length) || length < 0 || length > this.remaining) throw invalid2();
    const value = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }
  u32() {
    return this.take(4).readUInt32BE();
  }
  u64() {
    return this.take(8).readBigUInt64BE();
  }
  item(maximum) {
    const length = this.u32();
    if (length === 0 || length > maximum) throw invalid2();
    return this.take(length);
  }
  count(minimum) {
    const count2 = this.u32();
    if (count2 > 4096 || count2 > Math.floor(this.remaining / minimum)) throw invalid2();
    return count2;
  }
};
function decodeEvmReceiptV1(hex) {
  if (typeof hex !== "string" || hex.length < 130 || hex.length > 2 * receiptCeiling || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) throw invalid2();
  const reader3 = new Reader2(import_buffer13.Buffer.from(hex, "hex"));
  const magic = reader3.take(4).toString("latin1");
  const kind = magic === "ERC1" ? 2 : magic === "EAA1" ? 125 : magic === "ESR1" ? 124 : magic === "EHR1" ? 123 : -1;
  if (kind === -1) throw invalid2();
  const transactionHash = reader3.take(32).toString("hex");
  const transactionIndex = reader3.u32();
  const status = reader3.take(1)[0];
  if (status > 1) throw invalid2();
  const cumulativeGasUsed = reader3.u64(), gasUsed = reader3.u64();
  if (gasUsed > cumulativeGasUsed) throw invalid2();
  const count2 = reader3.u32();
  if (count2 > Math.floor(Math.max(0, reader3.remaining - 4) / 25)) throw invalid2();
  const logs = [];
  for (let i = 0; i < count2; ++i) {
    const address = reader3.take(20).toString("hex"), topicsCount = reader3.take(1)[0];
    if (topicsCount > 4) throw invalid2();
    const topics = Array.from({ length: topicsCount }, () => reader3.take(32).toString("hex"));
    logs.push(Object.freeze({ address, topics: Object.freeze(topics), data: reader3.take(reader3.u32()).toString("hex") }));
  }
  const output = reader3.take(reader3.u32()).toString("hex");
  if (reader3.remaining !== 0) throw invalid2();
  return Object.freeze({
    kind,
    transactionHash,
    transactionIndex,
    success: status === 1,
    cumulativeGasUsed,
    gasUsed,
    logs: Object.freeze(logs),
    output
  });
}
function verifyEvmBlockBodyV1(referenceHex, bodyHex, maximumInputBytes) {
  if (!Number.isSafeInteger(maximumInputBytes) || maximumInputBytes < 0) throw invalid2();
  const expected = fixedHexV1(referenceHex, 46, "application body reference", false);
  const bytes2 = bodyBytes(bodyHex);
  if (bytes2.length < 32 || !expected.equals(referenceFor(bytes2))) throw invalid2();
  const reader3 = new Reader2(bytes2);
  if (reader3.take(4).toString("latin1") !== "EBA1") throw invalid2();
  const input = reader3.item(Math.min(maximumInputBytes, inputCeiling));
  const source = new Reader2(input);
  if (source.take(4).toString("latin1") !== "EBS1") throw invalid2();
  const timestampSeconds = source.u64();
  if (timestampSeconds === 0n) throw invalid2();
  const userCount = source.count(5);
  const transactions = [];
  let transactionBytes = 0;
  for (let i = 0; i < userCount; ++i) {
    const exact = source.item(131072);
    if (exact[0] !== 2 && exact[0] !== 125) throw invalid2();
    transactionBytes += exact.length;
    transactions.push(exact.toString("hex"));
  }
  if (source.remaining !== 0) throw invalid2();
  const systemCount = reader3.count(5);
  if (systemCount + userCount > 4096) throw invalid2();
  const systemTransactions = [];
  for (let i = 0; i < systemCount; ++i) {
    const exact = reader3.item(131072);
    if (exact[0] !== 124 && exact[0] !== 123) throw invalid2();
    if (exact[0] === 123) {
      const delivery = decodeHydoTransferReceiptV1(exact.subarray(1).toString("hex"));
      if (delivery.to !== 4) throw invalid2();
    }
    transactionBytes += exact.length;
    systemTransactions.push(exact.toString("hex"));
  }
  if (transactionBytes > 4194304) throw invalid2();
  const count2 = reader3.count(69);
  if (count2 !== systemCount + userCount) throw invalid2();
  const all = [...systemTransactions, ...transactions];
  if (new Set(all).size !== count2) throw invalid2();
  const receipts = [];
  let cumulative = 0n;
  for (let i = 0; i < count2; ++i) {
    const exact = reader3.item(receiptCeiling);
    const receipt = decodeEvmReceiptV1(exact.toString("hex"));
    if (receipt.kind !== Number.parseInt(all[i].slice(0, 2), 16) || i < systemCount !== (receipt.kind === 124 || receipt.kind === 123) || receipt.transactionIndex !== i) throw invalid2();
    if (receipt.kind === 123 && (!receipt.success || receipt.gasUsed !== 0n || receipt.logs.length !== 0 || receipt.output !== all[i].slice(2))) throw invalid2();
    cumulative += receipt.gasUsed;
    if (cumulative > 0xffffffffffffffffn || receipt.cumulativeGasUsed !== cumulative) throw invalid2();
    receipts.push(exact.toString("hex"));
  }
  if (reader3.remaining !== 0) throw invalid2();
  const inputDigest = sha256Bytes(import_buffer13.Buffer.from("G6/evm-input/v1\0"), unsignedBigEndianV1(BigInt(input.length), 8), input).toString("hex");
  return Object.freeze({
    reference: expected.toString("hex"),
    input: input.toString("hex"),
    inputDigest,
    timestampSeconds,
    transactions: Object.freeze(transactions),
    systemTransactions: Object.freeze(systemTransactions),
    receipts: Object.freeze(receipts)
  });
}

// src/products/evm-descriptor.ts
var import_buffer14 = __toESM(require_buffer(), 1);
var invalid3 = () => new TypeError("Invalid canonical EVM context or descriptor");
var Reader3 = class {
  constructor(bytes2) {
    this.bytes = bytes2;
  }
  bytes;
  offset = 0;
  take(length) {
    if (length > this.bytes.length - this.offset) throw invalid3();
    const value = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }
  uint(length) {
    return BigInt("0x" + this.take(length).toString("hex"));
  }
  hex(length) {
    return this.take(length).toString("hex");
  }
};
var nonzero = (hex) => !/^0+$/.test(hex);
var SYSTEM_WITHDRAWAL_BYTES = 232;
function decodeEvmExecutionContextV1(exact) {
  const bytes2 = fixedHexV1(exact, 284, "EVM execution context", false);
  const r = new Reader3(bytes2);
  if (r.hex(4) !== "45564332") throw invalid3();
  const chainDomain = r.hex(32), protocolDomain = r.hex(32), evmChainId = r.uint(8);
  for (const tag of [6n, 2n, 1n, 3n]) if (r.uint(2) !== tag) throw invalid3();
  const coreHeight = r.uint(8), parentCoreRoot = r.hex(32), contextBindingDigest = r.hex(32);
  const parentEvmHash = r.hex(32), profileCommitment = r.hex(32), originRound = Number(r.uint(4));
  const feeRecipient = r.hex(20), timestampSeconds = r.uint(8), inputDigest = r.hex(32);
  if (coreHeight === 0n || evmChainId === 0n || timestampSeconds === 0n || ![
    chainDomain,
    protocolDomain,
    parentCoreRoot,
    contextBindingDigest,
    parentEvmHash,
    profileCommitment,
    feeRecipient,
    inputDigest
  ].every(nonzero)) throw invalid3();
  const digest = sha256Bytes(import_buffer14.Buffer.from("G6/evm-context/v2\0"), unsignedBigEndianV1(284n, 8), bytes2).toString("hex");
  return Object.freeze({
    exact: bytes2.toString("hex"),
    digest,
    chainDomain,
    protocolDomain,
    evmChainId,
    coreHeight,
    parentCoreRoot,
    contextBindingDigest,
    parentEvmHash,
    profileCommitment,
    originRound,
    feeRecipient,
    timestampSeconds,
    inputDigest
  });
}
function decodeEvmBlockDescriptorV1(exact, expectedContextDigest, body) {
  const bytes2 = fixedHexV1(exact, 837, "EVM block descriptor", false);
  const r = new Reader3(bytes2);
  if (r.hex(4) !== "45564432") throw invalid3();
  const context = decodeEvmExecutionContextV1(r.hex(284));
  if (context.digest !== fixedHexV1(expectedContextDigest, 32, "expected C digest").toString("hex")) throw invalid3();
  const systemCount = Number(r.uint(4)), userCount = Number(r.uint(4));
  const blockHash = r.hex(32), material = r.hex(509);
  if (systemCount + userCount > 4096 || !nonzero(blockHash)) throw invalid3();
  const m = new Reader3(import_buffer14.Buffer.from(material, "hex"));
  if (m.hex(4) !== "45424d33") throw invalid3();
  const blockNumber = m.uint(8), timestamp = m.uint(8), chain = m.uint(8);
  const gasLimit = m.uint(8), gasUsed = m.uint(8), baseFeePerGas = m.uint(16), fork = Number(m.uint(1));
  const recipient = m.hex(20), parent = m.hex(32);
  m.take(32);
  const stateRoot = m.hex(32), transactionRoot = m.hex(32), receiptRoot = m.hex(32), logsBloom = m.hex(256);
  const receiptCount = Number(m.uint(4)), systemGas = m.uint(8);
  if (blockNumber === 0n || gasLimit === 0n || baseFeePerGas === 0n || gasUsed > gasLimit || systemGas > gasUsed || ![1, 2, 3].includes(fork) || timestamp !== context.timestampSeconds || chain !== context.evmChainId || recipient !== context.feeRecipient || parent !== context.parentEvmHash || receiptCount !== systemCount + userCount || context.inputDigest !== body.inputDigest || context.timestampSeconds !== body.timestampSeconds || systemCount !== body.systemTransactions.length || userCount !== body.transactions.length || receiptCount !== body.receipts.length) throw invalid3();
  const total = body.receipts.length === 0 ? 0n : import_buffer14.Buffer.from(body.receipts[body.receipts.length - 1], "hex").readBigUInt64BE(41);
  const system = body.receipts.slice(0, systemCount).reduce((sum, receipt) => sum + import_buffer14.Buffer.from(receipt, "hex").readBigUInt64BE(49), 0n);
  if (gasUsed !== total || systemGas !== system) throw invalid3();
  for (let i = 0; i < systemCount; ++i) {
    const exact2 = import_buffer14.Buffer.from(body.systemTransactions[i], "hex");
    const receipt = decodeEvmReceiptV1(body.receipts[i]);
    const output = import_buffer14.Buffer.from(receipt.output, "hex");
    if (exact2.length !== SYSTEM_WITHDRAWAL_BYTES || exact2.subarray(0, 5).toString("hex") !== "7c45575332" || exact2.readUInt32BE(SYSTEM_WITHDRAWAL_BYTES - 4) !== 1 || output.length !== SYSTEM_WITHDRAWAL_BYTES + 1 || !output.subarray(0, SYSTEM_WITHDRAWAL_BYTES).equals(exact2) || output[SYSTEM_WITHDRAWAL_BYTES] > 2 || receipt.success !== (output[SYSTEM_WITHDRAWAL_BYTES] === 1)) throw invalid3();
    const target = decodeLaneOperationLocationV1(exact2.subarray(92, 139));
    if (target.lane !== 6 || target.anchorHeight + 1n !== context.coreHeight || target.operationIndex !== i) throw invalid3();
  }
  return Object.freeze({
    context,
    systemCount,
    userCount,
    blockHash,
    material,
    blockNumber,
    gasLimit,
    gasUsed,
    baseFeePerGas,
    fork,
    stateRoot,
    transactionRoot,
    receiptRoot,
    logsBloom,
    systemGas
  });
}

// src/products/spot.ts
var import_buffer15 = __toESM(require_buffer(), 1);
var VERSION_V3 = 3;
var SPOT_OWNER_AGENT = 255;
var SPOT_MODULE = 3;
var OWNER_LEG_VERSION = 3;
var OWNER_OPS_ACTION = 1;
var OWNER_HEADER_BYTES = 1 + 20 + 1 + 8;
var SIGNING_DOMAIN_V3 = "HYDORIA/SPOT/COMPACT/V3\0";
var MAX_NATIVE_SPOT_OPS_PER_ACTION_V3 = 32;
var TIFS = ["gtc", "ioc", "fok", "alo"];
var SPOT_MARKETS = 1 << 20;
function checkMarket(value) {
  if (!Number.isInteger(value) || value < 0 || value >= SPOT_MARKETS) throw new TypeError("Spot market must be below 2^20");
  return value;
}
function market(value) {
  return unsignedLeb128V1(BigInt(checkMarket(value)), 32);
}
function u128(value, label) {
  if (typeof value !== "bigint" || value < 0n || value >= 1n << 128n) throw new TypeError(`${label} must be a u128`);
  return import_buffer15.Buffer.from(value.toString(16).padStart(32, "0"), "hex");
}
function placeBody(op) {
  const tif = TIFS.indexOf(op.timeInForce);
  if (tif < 0 || op.side !== "buy" && op.side !== "sell") throw new TypeError("Invalid Spot place");
  if (op.selfTrade !== void 0 && op.selfTrade !== "cancel-taker" && op.selfTrade !== "cancel-maker")
    throw new TypeError("Invalid Spot self-trade prevention");
  const flags = (op.side === "sell" ? 1 : 0) | tif << 1 | (op.marketOrder ? 1 << 3 : 0) | (op.cloid !== void 0 ? 1 << 4 : 0) | (op.expiryHeight !== void 0 ? 1 << 5 : 0) | (op.selfTrade === "cancel-taker" ? 1 << 6 : 0);
  return [
    market(op.market),
    import_buffer15.Buffer.from([flags]),
    unsignedLeb128V1(op.price, 64),
    unsignedLeb128V1(op.size, 64),
    ...op.cloid === void 0 ? [] : [u128(op.cloid, "cloid")],
    ...op.expiryHeight === void 0 ? [] : [unsignedLeb128V1(op.expiryHeight, 64)]
  ];
}
function triggerOrder(order2) {
  if (order2.limitPrice === void 0) {
    if (order2.timeInForce !== void 0) throw new TypeError("Spot market trigger orders take no time in force");
    return [0, 0, []];
  }
  const tif = TIFS.indexOf(order2.timeInForce ?? "gtc");
  if (tif < 0) throw new TypeError("Invalid Spot trigger time in force");
  return [1, tif, [unsignedLeb128V1(order2.limitPrice, 64)]];
}
function encodeNativeSpotActionV3(action) {
  const account = accountBytes(action.account);
  if (!Number.isInteger(action.agent) || action.agent < 0 || action.agent >= SPOT_OWNER_AGENT) throw new TypeError("Spot agent slot must be 0..254");
  if (action.ops.some((op) => op.kind === "account-transfer" || op.kind === "extend-market")) throw new TypeError("An account transfer is the owner's to sign, in an owner frame");
  return import_buffer15.Buffer.concat([
    import_buffer15.Buffer.from([VERSION_V3]),
    account,
    import_buffer15.Buffer.from([action.agent]),
    unsignedLeb128V1(action.nonce, 64),
    encodeOps(action.ops)
  ]);
}
function encodeOps(ops) {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > MAX_NATIVE_SPOT_OPS_PER_ACTION_V3)
    throw new TypeError("Spot action must carry 1\u201332 operations");
  const parts = [unsignedLeb128V1(BigInt(ops.length), 64)];
  for (const op of ops) {
    switch (op.kind) {
      case "place":
        parts.push(import_buffer15.Buffer.from([1]), ...placeBody(op));
        break;
      case "cancel":
        parts.push(import_buffer15.Buffer.from([2]), market(op.market), unsignedLeb128V1(op.oid, 64));
        break;
      case "cancel-cloid":
        parts.push(import_buffer15.Buffer.from([3]), market(op.market), u128(op.cloid, "cloid"));
        break;
      case "cancel-all":
        parts.push(import_buffer15.Buffer.from([4]), market(op.market));
        break;
      case "modify":
        parts.push(
          import_buffer15.Buffer.from([5]),
          market(op.market),
          unsignedLeb128V1(op.oid, 64),
          unsignedLeb128V1(op.price, 64),
          unsignedLeb128V1(op.size, 64)
        );
        break;
      case "transfer": {
        const to = op.to === "native" ? 3 : op.to === "perp" ? 2 : op.to === "evm" ? 4 : void 0;
        if (to === void 0) throw new TypeError("Spot transfer leaves for Native, Perp or EVM");
        if (op.amount <= 0n) throw new TypeError("Spot transfer amount must be positive");
        if ("recipient" in op) throw new TypeError("A Spot transfer pays only the account itself");
        const asset = fixedHexV1(op.asset, 32, "asset");
        if (asset.every((byte) => byte === 0)) throw new TypeError("Spot transfer asset must be nonzero");
        parts.push(import_buffer15.Buffer.from([6, to]), asset, unsignedLeb128V1(op.amount, 128));
        break;
      }
      case "extend-market":
        parts.push(import_buffer15.Buffer.from([15]), market(op.market), unsignedLeb128V1(op.expectedEnd, 64), import_buffer15.Buffer.from([op.relist ? 1 : 0]));
        if (op.relist) parts.push(unsignedLeb128V1(op.maxFee, 128));
        break;
      case "account-transfer": {
        if (op.amount <= 0n) throw new TypeError("Spot account transfer amount must be positive");
        const asset = fixedHexV1(op.asset, 32, "asset");
        if (asset.every((byte) => byte === 0)) throw new TypeError("Spot account transfer asset must be nonzero");
        parts.push(import_buffer15.Buffer.from([14]), accountBytes(op.to, "recipient"), asset, unsignedLeb128V1(op.amount, 128));
        break;
      }
      case "schedule-cancel":
        if (op.height === void 0) parts.push(import_buffer15.Buffer.from([8, 0]));
        else {
          if (op.height <= 0n) throw new TypeError("Spot schedule height must be positive");
          parts.push(import_buffer15.Buffer.from([8, 1]), unsignedLeb128V1(op.height, 64));
        }
        break;
      case "place-trigger": {
        if (op.side !== "buy" && op.side !== "sell" || op.trigger !== "stop" && op.trigger !== "take")
          throw new TypeError("Invalid Spot place-trigger");
        const [limit, tif, price] = triggerOrder(op);
        const flags = (op.side === "sell" ? 1 : 0) | (op.trigger === "take" ? 2 : 0) | limit << 2 | tif << 3 | (op.cloid !== void 0 ? 1 << 5 : 0) | (op.expiryHeight !== void 0 ? 1 << 6 : 0) | (op.ocoWith !== void 0 ? 1 << 7 : 0);
        parts.push(
          import_buffer15.Buffer.from([9]),
          market(op.market),
          import_buffer15.Buffer.from([flags]),
          unsignedLeb128V1(op.triggerPrice, 64),
          unsignedLeb128V1(op.size, 64),
          ...price,
          ...op.cloid === void 0 ? [] : [u128(op.cloid, "cloid")],
          ...op.expiryHeight === void 0 ? [] : [unsignedLeb128V1(op.expiryHeight, 64)],
          ...op.ocoWith === void 0 ? [] : [unsignedLeb128V1(op.ocoWith, 64)]
        );
        break;
      }
      case "place-bracket": {
        if (op.takeProfit === void 0 && op.stopLoss === void 0) throw new TypeError("Spot bracket needs a leg");
        parts.push(
          import_buffer15.Buffer.from([10]),
          ...placeBody(op.entry),
          import_buffer15.Buffer.from([(op.takeProfit ? 1 : 0) | (op.stopLoss ? 2 : 0)])
        );
        for (const leg of [op.takeProfit, op.stopLoss]) {
          if (leg === void 0) continue;
          const [limit, tif, price] = triggerOrder(leg);
          parts.push(import_buffer15.Buffer.from([limit | tif << 1]), unsignedLeb128V1(leg.triggerPrice, 64), ...price);
        }
        break;
      }
      case "place-twap": {
        if (op.side !== "buy" && op.side !== "sell" || op.trigger === void 0 !== (op.triggerPrice === void 0) || op.trigger !== void 0 && op.trigger !== "stop" && op.trigger !== "take")
          throw new TypeError("Invalid Spot place-twap");
        if (!Number.isInteger(op.durationSeconds) || op.durationSeconds < 0 || op.durationSeconds > 4294967295)
          throw new TypeError("Spot TWAP duration must be a u32");
        const flags = (op.side === "sell" ? 1 : 0) | (op.randomize ? 2 : 0) | (op.trigger !== void 0 ? 4 : 0) | (op.trigger === "take" ? 8 : 0) | (op.limitPrice !== void 0 ? 16 : 0) | (op.cloid !== void 0 ? 32 : 0);
        parts.push(
          import_buffer15.Buffer.from([11]),
          market(op.market),
          import_buffer15.Buffer.from([flags]),
          unsignedLeb128V1(op.size, 64),
          unsignedLeb128V1(BigInt(op.durationSeconds), 32),
          ...op.triggerPrice === void 0 ? [] : [unsignedLeb128V1(op.triggerPrice, 64)],
          ...op.limitPrice === void 0 ? [] : [unsignedLeb128V1(op.limitPrice, 64)],
          ...op.cloid === void 0 ? [] : [u128(op.cloid, "cloid")]
        );
        break;
      }
      case "cancel-offbook":
        parts.push(import_buffer15.Buffer.from([12]), unsignedLeb128V1(op.id, 64));
        break;
      default:
        throw new TypeError("Unsupported Spot operation");
    }
  }
  return import_buffer15.Buffer.concat(parts);
}
function decodeNativeSpotActionV3(bytes2) {
  const unsigned = import_buffer15.Buffer.from(bytes2);
  const reader3 = new ExactNativeReaderV3(unsigned);
  if (reader3.u8() !== VERSION_V3) throw new TypeError("Expected a compact Spot action");
  const account = reader3.account();
  const agent = reader3.u8();
  if (agent === SPOT_OWNER_AGENT) return ownerFrame(unsigned);
  const nonce = reader3.uleb(64);
  const ops = readOps(reader3);
  reader3.finish();
  return Object.freeze({ account, agent, nonce, ops });
}
function ownerFrame(unsigned) {
  const head = new ExactNativeReaderV3(unsigned.subarray(0, OWNER_HEADER_BYTES));
  head.u8();
  const account = head.account();
  head.u8();
  const nonce = head.u64();
  head.finish();
  const request = inspectSignedNativeIntentV2(unsigned.subarray(OWNER_HEADER_BYTES).toString("hex"), MAX_LANE_ACTION_BYTES_V1);
  const body = request.body;
  if (request.account !== account || request.nonce !== nonce || body.kind !== "module" || body.moduleId !== SPOT_MODULE || body.moduleVersion !== OWNER_LEG_VERSION || body.payment !== void 0 || body.legs.length !== 1)
    throw new TypeError("Expected a Spot owner intent");
  const leg = body.legs[0];
  const envelope = new ExactNativeReaderV3(exactFramePayloadV3(import_buffer15.Buffer.from(leg.canonicalAction, "hex"), "ACV1", 1, 65600));
  if (envelope.uleb(16) !== 1n || envelope.uleb(16) !== BigInt(SPOT_MODULE) || envelope.uleb(16) !== BigInt(OWNER_LEG_VERSION) || envelope.uleb(16) !== BigInt(OWNER_OPS_ACTION))
    throw new TypeError("Spot owner envelope identity mismatch");
  const payload2 = new ExactNativeReaderV3(envelope.take(Number(envelope.uleb(64))));
  envelope.finish();
  const ops = readOps(payload2);
  payload2.finish();
  if (leg.classCode !== commandClass(ops)) throw new TypeError("Spot owner leg declares another class than its ops");
  return Object.freeze({ account, agent: SPOT_OWNER_AGENT, nonce, ops });
}
function commandClass(ops) {
  if (ops.some((op) => ["place", "modify", "place-trigger", "place-bracket", "place-twap"].includes(op.kind))) return 3;
  if (ops.every((op) => ["cancel", "cancel-cloid", "cancel-all", "cancel-offbook"].includes(op.kind))) return 2;
  return 1;
}
function prepareSpotOwnerFrameV1(input) {
  const { account, domain, nonce, ops, subAccount } = input;
  const payload2 = encodeOps(ops);
  const envelope = canonicalFrameV2("ACV1", 1, import_buffer15.Buffer.concat([
    unsignedLeb128V1(1n, 16),
    unsignedLeb128V1(BigInt(SPOT_MODULE), 16),
    unsignedLeb128V1(BigInt(OWNER_LEG_VERSION), 16),
    unsignedLeb128V1(BigInt(OWNER_OPS_ACTION), 16),
    unsignedLeb128V1(BigInt(payload2.length), 64),
    payload2
  ]), 65600);
  const batch = canonicalFrameV2("MCB1", 2, import_buffer15.Buffer.concat([
    unsignedBigEndianV1(BigInt(SPOT_MODULE), 2),
    unsignedBigEndianV1(BigInt(OWNER_LEG_VERSION), 2),
    import_buffer15.Buffer.from([1, commandClass(ops)]),
    unsignedBigEndianV1(BigInt(envelope.length), 4),
    envelope
  ]), 2100005);
  const prepared = prepareNativeIntentV2(
    { domain, account, nonce, ...subAccount ? { subAccount } : {} },
    encodeNativeModuleBodyV2(batch, "single", void 0)
  );
  const laneHeader2 = import_buffer15.Buffer.concat([
    import_buffer15.Buffer.from([VERSION_V3]),
    accountBytes(account),
    import_buffer15.Buffer.from([SPOT_OWNER_AGENT]),
    unsignedBigEndianV1(nonce, 8)
  ]);
  return Object.freeze({ ...prepared, laneHeader: laneHeader2.toString("hex") });
}
function assembleSpotOwnerFrameV1(prepared, proof) {
  const signed = assembleSignedNativeIntentV2(prepared, proof);
  const frame = ownerLaneFrameV1(import_buffer15.Buffer.concat([import_buffer15.Buffer.from(prepared.laneHeader, "hex"), import_buffer15.Buffer.from(signed.canonicalFrame, "hex")]));
  return inspectNativeSpotSubmissionV3(frame);
}
function readOps(reader3) {
  const count2 = reader3.uleb(64);
  if (count2 === 0n || count2 > BigInt(MAX_NATIVE_SPOT_OPS_PER_ACTION_V3)) throw new TypeError("Spot action must carry 1\u201332 operations");
  const marketId = () => checkMarket(Number(reader3.uleb(32)));
  const readPlace = () => {
    const m = marketId(), flags = reader3.u8();
    if (flags & 128) throw new TypeError("Noncanonical Spot place flags");
    const price = reader3.uleb(64), size = reader3.uleb(64);
    const cloid = flags & 1 << 4 ? reader3.u128() : void 0;
    const expiryHeight = flags & 1 << 5 ? reader3.uleb(64) : void 0;
    return Object.freeze({
      market: m,
      side: flags & 1 ? "sell" : "buy",
      timeInForce: TIFS[flags >> 1 & 3],
      marketOrder: (flags & 1 << 3) !== 0,
      selfTrade: flags & 1 << 6 ? "cancel-taker" : "cancel-maker",
      price,
      size,
      ...cloid === void 0 ? {} : { cloid },
      ...expiryHeight === void 0 ? {} : { expiryHeight }
    });
  };
  const readOrder = (limit, tif) => {
    if (limit === 0) {
      if (tif !== 0) throw new TypeError("Noncanonical Spot market trigger order");
      return {};
    }
    return { limitPrice: reader3.uleb(64), timeInForce: TIFS[tif] };
  };
  const ops = [];
  for (let index = 0n; index < count2; index++) {
    const tag = reader3.u8();
    if (tag === 1) ops.push(Object.freeze({ kind: "place", ...readPlace() }));
    else if (tag === 2) ops.push(Object.freeze({ kind: "cancel", market: marketId(), oid: reader3.uleb(64) }));
    else if (tag === 3) ops.push(Object.freeze({ kind: "cancel-cloid", market: marketId(), cloid: reader3.u128() }));
    else if (tag === 4) ops.push(Object.freeze({ kind: "cancel-all", market: marketId() }));
    else if (tag === 5) ops.push(Object.freeze({
      kind: "modify",
      market: marketId(),
      oid: reader3.uleb(64),
      price: reader3.uleb(64),
      size: reader3.uleb(64)
    }));
    else if (tag === 6) {
      const to = { 3: "native", 2: "perp", 4: "evm" }[reader3.u8()];
      if (to === void 0) throw new TypeError("Spot transfer leaves for Native, Perp or EVM");
      const asset = reader3.take(32).toString("hex");
      const amount = reader3.uleb(128);
      if (amount === 0n || asset === "00".repeat(32)) throw new TypeError("Spot transfer asset and amount must be nonzero");
      ops.push(Object.freeze({ kind: "transfer", to, asset, amount }));
    } else if (tag === 8) {
      const flag = reader3.u8();
      if (flag === 0) ops.push(Object.freeze({ kind: "schedule-cancel" }));
      else if (flag === 1) ops.push(Object.freeze({ kind: "schedule-cancel", height: reader3.uleb(64) }));
      else throw new TypeError("Invalid Spot schedule-cancel flag");
    } else if (tag === 9) {
      const m = marketId(), flags = reader3.u8();
      const triggerPrice = reader3.uleb(64), size = reader3.uleb(64);
      const order2 = readOrder(flags >> 2 & 1, flags >> 3 & 3);
      const cloid = flags & 1 << 5 ? reader3.u128() : void 0;
      const expiryHeight = flags & 1 << 6 ? reader3.uleb(64) : void 0;
      const ocoWith = flags & 1 << 7 ? reader3.uleb(64) : void 0;
      ops.push(Object.freeze({
        kind: "place-trigger",
        market: m,
        side: flags & 1 ? "sell" : "buy",
        trigger: flags & 2 ? "take" : "stop",
        triggerPrice,
        size,
        ...order2,
        ...cloid === void 0 ? {} : { cloid },
        ...expiryHeight === void 0 ? {} : { expiryHeight },
        ...ocoWith === void 0 ? {} : { ocoWith }
      }));
    } else if (tag === 10) {
      const entry = readPlace(), legs2 = reader3.u8();
      if (legs2 === 0 || legs2 > 3) throw new TypeError("Noncanonical Spot bracket legs");
      const leg = () => {
        const flags = reader3.u8();
        if (flags > 7) throw new TypeError("Noncanonical Spot bracket leg flags");
        const triggerPrice = reader3.uleb(64);
        return Object.freeze({ triggerPrice, ...readOrder(flags & 1, flags >> 1) });
      };
      const takeProfit = legs2 & 1 ? leg() : void 0;
      const stopLoss = legs2 & 2 ? leg() : void 0;
      ops.push(Object.freeze({
        kind: "place-bracket",
        entry,
        ...takeProfit === void 0 ? {} : { takeProfit },
        ...stopLoss === void 0 ? {} : { stopLoss }
      }));
    } else if (tag === 11) {
      const m = marketId(), flags = reader3.u8();
      if (flags & 192 || (flags & 12) === 8) throw new TypeError("Noncanonical Spot place-twap flags");
      const size = reader3.uleb(64), durationSeconds = Number(reader3.uleb(32));
      const triggerPrice = flags & 4 ? reader3.uleb(64) : void 0;
      const limitPrice = flags & 16 ? reader3.uleb(64) : void 0;
      const cloid = flags & 32 ? reader3.u128() : void 0;
      ops.push(Object.freeze({
        kind: "place-twap",
        market: m,
        side: flags & 1 ? "sell" : "buy",
        size,
        durationSeconds,
        randomize: (flags & 2) !== 0,
        ...triggerPrice === void 0 ? {} : { trigger: flags & 8 ? "take" : "stop", triggerPrice },
        ...limitPrice === void 0 ? {} : { limitPrice },
        ...cloid === void 0 ? {} : { cloid }
      }));
    } else if (tag === 12) ops.push(Object.freeze({ kind: "cancel-offbook", id: reader3.uleb(64) }));
    else if (tag === 15) {
      const market3 = marketId(), expectedEnd = reader3.uleb(64), flag = reader3.u8();
      if (flag > 1) throw new TypeError("Invalid relist flag");
      ops.push(flag === 1 ? Object.freeze({ kind: "extend-market", market: market3, expectedEnd, relist: true, maxFee: reader3.uleb(128) }) : Object.freeze({ kind: "extend-market", market: market3, expectedEnd, relist: false }));
    } else if (tag === 14) {
      const to = reader3.account(), asset = reader3.take(32).toString("hex"), amount = reader3.uleb(128);
      if (amount === 0n || asset === "00".repeat(32)) throw new TypeError("Spot account transfer asset and amount must be nonzero");
      ops.push(Object.freeze({ kind: "account-transfer", to, asset, amount }));
    } else throw new TypeError("Unknown Spot operation tag");
  }
  return Object.freeze(ops);
}
function nativeSpotSigningDigestV3(chainDomain, protocolDomain, unsigned) {
  return sha256Bytes(
    import_buffer15.Buffer.from(SIGNING_DOMAIN_V3, "ascii"),
    fixedHexV1(chainDomain, 32, "chainDomain", true),
    fixedHexV1(protocolDomain, 32, "protocolDomain", true),
    unsigned
  );
}
async function signNativeSpotActionV3(input, signer) {
  if (input.action.agent === SPOT_OWNER_AGENT) throw new TypeError("An owner frame is assembled from the owner's intent");
  const unsigned = encodeNativeSpotActionV3(input.action);
  const digest = nativeSpotSigningDigestV3(input.chainDomain, input.protocolDomain, unsigned);
  return signLaneFrameV1(unsigned, digest, signer);
}
function nativeSpotOpenOrdersKeyV3(account, market3) {
  const out = import_buffer15.Buffer.alloc(4 + 20 + 4);
  out.write("OPEN", 0, 4, "ascii");
  accountBytes(account).copy(out, 4);
  out.writeUInt32BE(checkMarket(market3), 24);
  return out;
}
function nativeSpotOpenOrdersPageKeyV1(account, market3, offset, limit) {
  if (!Number.isInteger(offset) || offset < 0 || offset > 4294967295 || !Number.isInteger(limit) || limit < 1 || limit > 200) throw new TypeError("Invalid Spot order page");
  const out = import_buffer15.Buffer.alloc(34);
  nativeSpotOpenOrdersKeyV3(account, market3).copy(out);
  out.write("OPG1", 0, 4, "ascii");
  out.writeUInt32BE(offset, 28);
  out.writeUInt16BE(limit, 32);
  return out;
}
function nativeSpotOffbookPageKeyV1(account, market3, offset, limit) {
  const out = nativeSpotOpenOrdersPageKeyV1(account, market3, offset, limit);
  out.write("OBP1", 0, 4, "ascii");
  return out;
}
function nativeSpotDepthKeyV3(market3, levels) {
  if (!Number.isInteger(levels) || levels < 1 || levels > 64) throw new TypeError("Spot depth levels must be 1..64");
  const out = import_buffer15.Buffer.alloc(5 + 4 + 1);
  out.write("DEPTH", 0, 5, "ascii");
  out.writeUInt32BE(checkMarket(market3), 5);
  out[9] = levels;
  return out;
}
function nativeSpotScheduleCancelKeyV3(account) {
  return import_buffer15.Buffer.concat([import_buffer15.Buffer.from("SCHD", "ascii"), accountBytes(account)]);
}
function nativeSpotQuotaKeyV1(account) {
  return import_buffer15.Buffer.concat([import_buffer15.Buffer.from("QUOT", "ascii"), accountBytes(account)]);
}
function decodeNativeSpotQuotaV1(bytes2) {
  const b = import_buffer15.Buffer.from(bytes2);
  if (b.length !== 40) throw new TypeError("Invalid Spot quota");
  return Object.freeze({
    used: b.readBigUInt64BE(0),
    allowance: b.readBigUInt64BE(8),
    open: b.readUInt32BE(16),
    openLimit: b.readUInt32BE(20),
    volume: b.readBigUInt64BE(24) << 64n | b.readBigUInt64BE(32)
  });
}
function nativeSpotOffbookKeyV3(account, id3) {
  const out = import_buffer15.Buffer.alloc(4 + 20 + (id3 === void 0 ? 0 : 8));
  out.write("OFFB", 0, 4, "ascii");
  accountBytes(account).copy(out, 4);
  if (id3 !== void 0) {
    if (typeof id3 !== "bigint" || id3 < 0n || id3 >= 1n << 64n) throw new TypeError("Spot off-book id must be a u64");
    out.writeBigUInt64BE(id3, 24);
  }
  return out;
}
function nativeSpotFeesKeyV3(account, market3) {
  const key = nativeSpotOpenOrdersKeyV3(account, market3);
  key.write("FEES", 0, 4, "ascii");
  return key;
}
function decodeNativeSpotFeesV3(bytes2) {
  const b = import_buffer15.Buffer.from(bytes2);
  if (b.length !== 46) throw new TypeError("Invalid Spot fee standing");
  const u1282 = (at) => b.readBigUInt64BE(at) << 64n | b.readBigUInt64BE(at + 8);
  return Object.freeze({
    tier: b[0],
    rebateTier: b[1] === 0 ? null : b[1] - 1,
    rebatePpm: b.readUInt32BE(2),
    makerFeePpm: b.readUInt32BE(6),
    takerFeePpm: b.readUInt32BE(10),
    volume: u1282(14),
    makerVolume: u1282(30)
  });
}
function inspectNativeSpotSubmissionV3(input) {
  const action = decodeNativeSpotActionV3(inspectLaneFrameV1(input));
  if (action.agent === SPOT_OWNER_AGENT !== (input.agentKey === void 0))
    throw new TypeError("Only an owner frame goes without an agent's signature");
  return Object.freeze({ ...input });
}

// src/gateway/lanes.ts
var import_buffer21 = __toESM(require_buffer(), 1);

// src/products/account.ts
var import_buffer16 = __toESM(require_buffer(), 1);
var MAX_AGENT_LIFETIME_MS_V1 = 180n * 24n * 3600n * 1000n;
var POSSESSION_PREFIX = import_buffer16.Buffer.from("Hydoria/agent-approval/v2\0", "ascii");
function paddedName(name, what) {
  const bytes2 = import_buffer16.Buffer.from(typeof name === "string" ? name : "", "utf8");
  if (typeof name !== "string" || bytes2.length > 32 || bytes2.includes(0)) throw new TypeError(`${what} name is at most 32 UTF-8 bytes without NUL`);
  return import_buffer16.Buffer.concat([bytes2, import_buffer16.Buffer.alloc(32 - bytes2.length)]);
}
var agentName = (name) => paddedName(name, "Agent");
function unpaddedName(bytes2) {
  const end = bytes2.indexOf(0);
  return bytes2.subarray(0, end < 0 ? 32 : end).toString("utf8");
}
function subAccountIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_SUBACCOUNTS_V1) throw new TypeError(`Sub-account index must be 0..${MAX_SUBACCOUNTS_V1 - 1}`);
  return import_buffer16.Buffer.from([index]);
}
function encodeSetSubAccountV1(index, name) {
  return import_buffer16.Buffer.concat([import_buffer16.Buffer.from("SUB1"), subAccountIndex(index), paddedName(name, "Sub-account")]);
}
function approvalFields(approval) {
  if (!Number.isInteger(approval.slot) || approval.slot < 0 || approval.slot > 254) throw new TypeError("Agent slot must be 0..254");
  if (typeof approval.expiresMs !== "bigint" || approval.expiresMs <= 0n || approval.expiresMs >= 1n << 64n) {
    throw new TypeError("Agent expiry must be a nonzero millisecond time");
  }
  return {
    slot: import_buffer16.Buffer.from([approval.slot]),
    name: agentName(approval.name),
    key: encodeSchemeKeyV1(approval.key, "agent key"),
    expires: unsignedBigEndianV1(approval.expiresMs, 8)
  };
}
function agentPossessionDigestV1(chainDomain, account, approval) {
  const f = approvalFields(approval);
  return keccak256(
    POSSESSION_PREFIX,
    fixedHexV1(chainDomain, 32, "chainDomain", true),
    accountBytes(account),
    f.slot,
    f.name,
    f.key,
    f.expires
  );
}
async function agentPossessionV1(signer, chainDomain, account, approval) {
  if (signer.key.scheme !== approval.key.scheme || signer.key.key !== approval.key.key) throw new TypeError("The signer is not the approved agent key");
  return import_buffer16.Buffer.from(await signer.signMessage(agentPossessionDigestV1(chainDomain, account, approval))).toString("hex");
}
function encodeApproveAgentV1(approval, possession) {
  const f = approvalFields(approval);
  return import_buffer16.Buffer.concat([
    import_buffer16.Buffer.from("AGA1"),
    f.slot,
    f.name,
    f.key,
    f.expires,
    encodeSchemeSignatureV1({ scheme: approval.key.scheme, signature: possession }, "possession")
  ]);
}
function prepareNativeAccountControlV1(header2, control) {
  const owner = accountOwnerV1(header2.account, header2.subAccount);
  if (header2.subAccount !== void 0 && (control.kind === "set_multisig" || control.kind === "set_sub_account")) {
    throw new TypeError("A sub-account is never a multisig and opens no sub-accounts");
  }
  if (header2.signer !== void 0 && header2.signer.toLowerCase() !== owner) {
    throw new TypeError("Only the account's owner signs account controls");
  }
  let kind;
  let payload2;
  switch (control.kind) {
    case "approve_agent": {
      const digest = agentPossessionDigestV1(header2.domain.chainDomain, header2.account, control.approval);
      if (!verifySchemeSignatureV1(control.approval.key, digest, import_buffer16.Buffer.from(control.possession, "hex"))) {
        throw new TypeError("The possession proof is not the agent key's");
      }
      kind = NATIVE_CONTROL_KINDS_V2.approveAgent;
      payload2 = encodeApproveAgentV1(control.approval, control.possession);
      break;
    }
    case "revoke_agent":
      if (!Number.isInteger(control.slot) || control.slot < 0 || control.slot > 254) throw new TypeError("Agent slot must be 0..254");
      kind = NATIVE_CONTROL_KINDS_V2.revokeAgent;
      payload2 = import_buffer16.Buffer.from([65, 71, 82, 49, control.slot]);
      break;
    case "revoke_all_agents":
      kind = NATIVE_CONTROL_KINDS_V2.revokeAllAgents;
      payload2 = import_buffer16.Buffer.alloc(0);
      break;
    case "set_multisig":
      if (typeof control.expectedRevision !== "bigint" || control.expectedRevision < 0n) throw new TypeError("Invalid multisig revision");
      kind = NATIVE_CONTROL_KINDS_V2.setMultisig;
      payload2 = import_buffer16.Buffer.concat([import_buffer16.Buffer.from("MSG1"), unsignedBigEndianV1(control.expectedRevision, 8), encodeMultisigV1(control.multisig)]);
      break;
    case "set_sub_account":
      kind = NATIVE_CONTROL_KINDS_V2.setSubAccount;
      payload2 = encodeSetSubAccountV1(control.index, control.name);
      break;
    default:
      throw new TypeError("Unsupported account control");
  }
  return prepareNativeIntentV2(header2, encodeNativeKernelControlBodyV2({
    kind,
    version: 1,
    payload: payload2,
    ...header2.preconditions === void 0 ? {} : { preconditions: header2.preconditions }
  }));
}
function reader(bytes2, tag) {
  const r = new ExactNativeReaderV3(import_buffer16.Buffer.from(bytes2));
  if (!r.take(tag.length).equals(import_buffer16.Buffer.from(tag, "latin1"))) throw new TypeError(`Invalid ${tag} view`);
  return r;
}
function nativeAccountModeKeyV1(account) {
  return import_buffer16.Buffer.concat([import_buffer16.Buffer.from("ACQ1"), accountBytes(account)]);
}
function decodeNativeAccountModeV1(bytes2) {
  if (bytes2 === null) return Object.freeze({ frozen: false, multisigRevision: 0n, multisig: false, master: null, walletMaySend: true });
  const r = reader(bytes2, "ACQ1");
  const frozen = r.u8(), multisigRevision = r.u64(), sub = r.u8(), masterBytes = r.take(20);
  r.finish();
  const zero2 = masterBytes.every((byte) => byte === 0);
  if (frozen > 1 || sub > 1 || sub === 1 === zero2 || sub === 1 && multisigRevision !== 0n) throw new TypeError("Invalid account mode");
  const master = sub === 1 ? addressFromBytes(masterBytes) : null;
  return Object.freeze({
    frozen: frozen === 1,
    multisigRevision,
    multisig: multisigRevision !== 0n,
    /** A sub-account's master: it signs for it, and fee tiers count its volume. */
    master,
    /** Whether the account's own key may still send an Ethereum transaction for it; a sub-account has none. */
    walletMaySend: frozen === 0 && multisigRevision === 0n && master === null
  });
}
function nativeAccountViewKeyV1(account) {
  return import_buffer16.Buffer.concat([import_buffer16.Buffer.from("ACV1"), accountBytes(account)]);
}
function decodeNativeAccountViewV1(bytes2) {
  const r = reader(bytes2, "ACV1");
  const frozen = r.u8(), agents = r.u8(), multisigRevision = r.u64(), present2 = r.u8();
  if (frozen > 1 || present2 > 1 || present2 === 1 !== (multisigRevision !== 0n)) throw new TypeError("Invalid account view");
  let multisig = null;
  if (present2 === 1) {
    const decoded = decodeMultisigV1(r.bytes, r.offset);
    r.offset = decoded.next;
    multisig = decoded.multisig;
  }
  let sub = null;
  let subAccounts = Object.freeze([]);
  if (r.offset < r.bytes.length) {
    const tag = r.u8();
    if (tag === 1 && multisig === null) {
      const master = r.take(20), index = r.u8(), name = r.take(32);
      if (master.every((byte) => byte === 0) || index >= MAX_SUBACCOUNTS_V1) throw new TypeError("Invalid account view");
      sub = Object.freeze({ master: addressFromBytes(master), index, name: unpaddedName(name) });
    } else if (tag === 2) {
      const bits = r.u32();
      if (bits === 0) throw new TypeError("Invalid account view");
      subAccounts = Object.freeze(Array.from({ length: MAX_SUBACCOUNTS_V1 }, (_, i) => i).filter((i) => bits >>> i & 1));
    } else {
      throw new TypeError("Invalid account view");
    }
  }
  r.finish();
  return Object.freeze({ frozen: frozen === 1, agents, multisigRevision, multisig, sub, subAccounts });
}
function nativeAgentSlotKeyV1(account, slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 254) throw new TypeError("Agent slot must be 0..254");
  return import_buffer16.Buffer.concat([import_buffer16.Buffer.from("SGV1"), accountBytes(account), import_buffer16.Buffer.from([slot])]);
}
function decodeNativeAgentSlotV1(bytes2) {
  const r = reader(bytes2, "SGV1");
  const account = r.account(), slot = r.u8(), frozen = r.u8(), agents = r.u8(), present2 = r.u8();
  if (frozen > 1 || present2 > 1) throw new TypeError("Invalid agent slot view");
  let agent = null;
  if (present2 === 1) {
    const name = r.take(32), key = r.schemeKey();
    const approvedMs = r.u64(), expiresMs = r.u64(), revokedMs = r.u64();
    agent = Object.freeze({ name: unpaddedName(name), key, approvedMs, expiresMs, revokedMs });
  }
  r.finish();
  return Object.freeze({ account, slot, frozen: frozen === 1, agents, agent });
}
function nativeAgentLiveV1(agent, timeMs) {
  return agent.revokedMs === 0n && timeMs < agent.expiresMs;
}
function nativeAgentAuthorizedV1(slot, timeMs, rules) {
  const agent = slot.agent;
  if (slot.frozen || !agent || !nativeAgentLiveV1(agent, timeMs)) return false;
  const scheme = KEY_SCHEMES_V1[agent.key.scheme].byte;
  const { allowed, rekeyOnly } = rules.keys.agent;
  return (allowed.includes(scheme) || rekeyOnly.includes(scheme)) && timeMs < agent.approvedMs + rules.keys.agentLifetimeMs;
}
function nativeSignerNoncesKeyV1(signer) {
  return import_buffer16.Buffer.concat([import_buffer16.Buffer.from("ANW1"), accountBytes(signer, "signer")]);
}
function decodeNativeSignerNoncesV1(bytes2) {
  const r = reader(bytes2, "ANW1");
  const nonces = Array.from({ length: r.u8() }, () => r.u64());
  r.finish();
  return Object.freeze(nonces);
}
function nativeLedgerRevisionKeyV1(account, domain = "native") {
  const tag = { native: 3, spot: 1, perp: 2 }[domain];
  if (!tag) throw new TypeError("Invalid ledger domain");
  return import_buffer16.Buffer.concat([import_buffer16.Buffer.from("LRV1"), import_buffer16.Buffer.from([tag]), accountBytes(account)]);
}
function decodeNativeLedgerRevisionV1(bytes2) {
  if (bytes2.length !== 8) throw new TypeError("Invalid ledger revision");
  return import_buffer16.Buffer.from(bytes2).readBigUInt64BE();
}
var NATIVE_INTENT_RULES_KEY_V2 = import_buffer16.Buffer.from("NIR4");
var MAX_AGENTS_V1 = 64;
function decodeNativeIntentRulesV2(bytes2) {
  const r = reader(bytes2, "NIR4\0");
  const chainDomain = r.take(32).toString("hex"), protocolDomain = r.take(32).toString("hex");
  const revision2 = r.u64(), firstHeight = r.u64(), lastHeight = r.u64(), evmChainId = r.u64(), maximumAgents = r.u8();
  r.finish();
  if (/^0+$/.test(chainDomain) || /^0+$/.test(protocolDomain) || !revision2 || !firstHeight || firstHeight > lastHeight || !evmChainId || !maximumAgents || maximumAgents > MAX_AGENTS_V1) {
    throw new TypeError("Invalid Native intent rules");
  }
  const domain = Object.freeze({ evmChainId, chainDomain });
  return Object.freeze({ chainDomain, protocolDomain, revision: revision2, firstHeight, lastHeight, evmChainId, maximumAgents, domain });
}
function preparePolicyAcceptanceV2(header2, expectedRevision, multisig) {
  if (header2.subAccount || header2.signer !== void 0 && header2.signer !== header2.account)
    throw new TypeError("Only a main account can migrate");
  const policy = keccak256(encodeMultisigV1(multisig));
  const word3 = (v) => import_buffer16.Buffer.concat([import_buffer16.Buffer.alloc(24), unsignedBigEndianV1(v, 8)]);
  const struct = keccak256(
    keccak256(import_buffer16.Buffer.from("AcceptPolicy(address account,uint64 nonce,uint64 revision,bytes32 policy)")),
    import_buffer16.Buffer.alloc(12),
    accountBytes(header2.account, "account"),
    word3(header2.nonce),
    word3(expectedRevision),
    policy
  );
  const digest = keccak256(import_buffer16.Buffer.from([25, 1]), signingDomainSeparatorV1(header2.domain), struct);
  return { signingDigest: digest.toString("hex"), typedData: {
    primaryType: "AcceptPolicy",
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "salt", type: "bytes32" }
      ],
      AcceptPolicy: [
        { name: "account", type: "address" },
        { name: "nonce", type: "uint64" },
        { name: "revision", type: "uint64" },
        { name: "policy", type: "bytes32" }
      ]
    },
    domain: { name: "Hydoria", version: "1", chainId: header2.domain.evmChainId.toString(), salt: "0x" + header2.domain.chainDomain },
    message: { account: header2.account, nonce: header2.nonce.toString(), revision: expectedRevision.toString(), policy: "0x" + policy.toString("hex") }
  } };
}
function prepareAccountMigrationV2(header2, expectedRevision, multisig, acceptances, rules) {
  const { signingDigest } = preparePolicyAcceptanceV2(header2, expectedRevision, multisig);
  const proofs = sortMultisigProofsV1(acceptances);
  for (const proof of proofs) {
    const scheme = KEY_SCHEMES_V1[proof.kind === "wallet" ? "secp256k1" : proof.kind];
    if (!rules.keys.account.allowed.includes(scheme.byte)) throw new TypeError("Target key scheme is disabled");
  }
  verifyMultisigProofsV1(multisig, import_buffer16.Buffer.from(signingDigest, "hex"), proofs);
  return prepareNativeIntentV2(header2, encodeNativeKernelControlBodyV2({
    kind: NATIVE_CONTROL_KINDS_V2.setMultisig,
    version: 2,
    payload: import_buffer16.Buffer.concat([
      import_buffer16.Buffer.from("MSG2"),
      import_buffer16.Buffer.from([proofs.length]),
      unsignedBigEndianV1(expectedRevision, 8),
      encodeMultisigV1(multisig),
      ...proofs.map(encodeKeyProofV1)
    ]),
    ...header2.preconditions === void 0 ? {} : { preconditions: header2.preconditions }
  }));
}

// src/products/perp-lane.ts
var import_buffer19 = __toESM(require_buffer(), 1);

// src/products/perp.ts
var import_buffer17 = __toESM(require_buffer(), 1);
function nonzeroHex(value, name) {
  const bytes2 = fixedHexV1(value, 32, name);
  if (bytes2.every((v) => v === 0)) throw new TypeError(`${name} must be nonzero`);
  return bytes2;
}
function positive(value, bytes2) {
  if (typeof value !== "bigint" || value <= 0n) throw new TypeError("Positive Perp integer required");
  return unsignedBigEndianV1(value, bytes2);
}
function revision(value) {
  return value === void 0 ? import_buffer17.Buffer.from([0]) : import_buffer17.Buffer.concat([import_buffer17.Buffer.from([1]), positive(value, 8)]);
}
function setLeverage(value) {
  return import_buffer17.Buffer.concat([
    import_buffer17.Buffer.from("PPJ5"),
    nonzeroHex(value.market, "market"),
    positive(value.generation, 8),
    nonzeroHex(value.asset, "asset"),
    positive(value.expectedRevision, 8),
    positive(value.leverage, 2)
  ]);
}
function collateral(value) {
  return import_buffer17.Buffer.concat([
    import_buffer17.Buffer.from(value.kind === "deposit" ? "PPK5" : "PPL5"),
    nonzeroHex(value.market, "market"),
    positive(value.generation, 8),
    nonzeroHex(value.asset, "asset"),
    value.kind === "withdraw" ? positive(value.expectedRevision, 8) : unsignedBigEndianV1(value.expectedRevision, 8),
    positive(value.amount, 16)
  ]);
}
function execution(value) {
  switch (value.kind) {
    case "ioc":
      return import_buffer17.Buffer.concat([import_buffer17.Buffer.from([1]), positive(value.protectionPrice, 16)]);
    case "limit":
      if (value.lifetimeHeights > 5184000n) throw new TypeError("Perp condition lifetime exceeds its bound");
      return import_buffer17.Buffer.concat([import_buffer17.Buffer.from([2]), positive(value.price, 16), positive(value.lifetimeHeights, 8)]);
    default:
      throw new TypeError("Invalid Perp condition execution");
  }
}
function condition(value) {
  const trigger = ["take-profit", "stop-loss"].indexOf(value.trigger), side2 = ["buy", "sell"].indexOf(value.side);
  if (trigger < 0 || side2 < 0 || value.maximumFeePpm > 1000000n) throw new TypeError("Invalid Perp condition policy");
  return import_buffer17.Buffer.concat([
    nonzeroHex(value.market, "market"),
    positive(value.generation, 8),
    nonzeroHex(value.scope, "scope"),
    nonzeroHex(value.incarnation, "incarnation"),
    import_buffer17.Buffer.from([trigger + 1, side2]),
    positive(value.threshold, 16),
    revision(value.quantity),
    execution(value.execution),
    unsignedBigEndianV1(value.ordinal, 4),
    unsignedBigEndianV1(value.maximumFeePpm, 4),
    unsignedBigEndianV1(value.maximumFeeAtoms, 16)
  ]);
}
function place(value) {
  const side2 = ["buy", "sell"].indexOf(value.side);
  const kind = ["limit", "protected-market"].indexOf(value.orderType);
  const tif = ["gtc", "ioc", "fok", "alo"].indexOf(value.timeInForce);
  if (side2 < 0 || kind < 0 || tif < 0 || kind === 1 && tif !== 1 || typeof value.reduceOnly !== "boolean" || ![0, 1, 2].includes(value.selfTrade) || value.maximumFeePpm > 1000000n || value.reduceOnly && (value.takeProfit !== void 0 || value.stopLoss !== void 0)) throw new TypeError("Invalid Perp order policy");
  const exits = [value.takeProfit, value.stopLoss];
  if (exits.some((exit) => exit !== void 0 && exit.maximumFeePpm > 1000000n)) throw new TypeError("Invalid Perp exit fee cap");
  const flags = [value.cloid, ...exits].reduce((bits, field, i) => field === void 0 ? bits : bits | 1 << i, 0);
  return import_buffer17.Buffer.concat([
    nonzeroHex(value.market, "market"),
    positive(value.generation, 8),
    nonzeroHex(value.asset, "asset"),
    import_buffer17.Buffer.from([side2]),
    positive(value.quantity, 8),
    positive(value.price, 16),
    import_buffer17.Buffer.from([kind, tif, Number(value.reduceOnly), value.selfTrade]),
    positive(value.orderEpoch, 8),
    positive(value.expiresHeight, 8),
    unsignedBigEndianV1(value.ordinal, 4),
    unsignedBigEndianV1(value.maximumFeePpm, 4),
    unsignedBigEndianV1(value.maximumFeeAtoms, 16),
    import_buffer17.Buffer.from([flags]),
    value.cloid === void 0 ? import_buffer17.Buffer.alloc(0) : unsignedBigEndianV1(value.cloid, 16),
    ...exits.map((exit) => exit === void 0 ? import_buffer17.Buffer.alloc(0) : import_buffer17.Buffer.concat([
      positive(exit.threshold, 16),
      execution(exit.execution),
      unsignedBigEndianV1(exit.maximumFeePpm, 4),
      unsignedBigEndianV1(exit.maximumFeeAtoms, 16)
    ]))
  ]);
}
var PERP_ALL_MARKETS = "ff".repeat(32);
function nativePerpLegV5(value) {
  let code, commandClass2, payload2;
  switch (value.kind) {
    case "place":
      code = 15;
      commandClass2 = 3;
      payload2 = import_buffer17.Buffer.concat([import_buffer17.Buffer.from("PPG6"), place(value.order)]);
      break;
    case "modify":
      code = 18;
      commandClass2 = 3;
      payload2 = import_buffer17.Buffer.concat([
        import_buffer17.Buffer.from("PPI6"),
        nonzeroHex(value.orderId, "orderId"),
        revision(value.expectedRevision),
        place(value.replacement)
      ]);
      break;
    case "cancel":
      code = 16;
      commandClass2 = 2;
      payload2 = import_buffer17.Buffer.concat([
        import_buffer17.Buffer.from("PPH5"),
        nonzeroHex(value.orderId, "orderId"),
        revision(value.expectedRevision)
      ]);
      break;
    case "cancel-all":
      code = 17;
      commandClass2 = 2;
      payload2 = import_buffer17.Buffer.concat([
        import_buffer17.Buffer.from("PPP5"),
        nonzeroHex(value.market, "market"),
        positive(value.generation, 8),
        nonzeroHex(value.asset, "asset")
      ]);
      break;
    case "cancel-cloid":
      code = 30;
      commandClass2 = 2;
      payload2 = import_buffer17.Buffer.concat([
        import_buffer17.Buffer.from("PPQ5"),
        nonzeroHex(value.market, "market"),
        unsignedBigEndianV1(value.cloid, 16)
      ]);
      break;
    case "set-leverage":
      code = 4;
      commandClass2 = 1;
      payload2 = setLeverage(value);
      break;
    case "deposit":
    case "withdraw":
      code = value.kind === "deposit" ? 6 : 7;
      commandClass2 = 1;
      payload2 = collateral(value);
      break;
    case "create-condition":
      code = 26;
      commandClass2 = 1;
      payload2 = import_buffer17.Buffer.concat([import_buffer17.Buffer.from("PPM5"), condition(value.condition)]);
      break;
    case "modify-condition":
      code = 27;
      commandClass2 = 1;
      payload2 = import_buffer17.Buffer.concat([
        import_buffer17.Buffer.from("PPN5"),
        nonzeroHex(value.conditionId, "conditionId"),
        positive(value.expectedRevision, 8),
        condition(value.replacement)
      ]);
      break;
    case "cancel-condition":
      code = 25;
      commandClass2 = 1;
      payload2 = import_buffer17.Buffer.concat([
        import_buffer17.Buffer.from("PPO5"),
        nonzeroHex(value.market, "market"),
        nonzeroHex(value.conditionId, "conditionId"),
        positive(value.expectedRevision, 8)
      ]);
      break;
    case "protection":
      code = 24;
      commandClass2 = 1;
      payload2 = import_buffer17.Buffer.concat([
        import_buffer17.Buffer.from("PPC5"),
        nonzeroHex(value.market, "market"),
        unsignedBigEndianV1(value.expectedRevision, 8),
        revision(value.deadlineHeight)
      ]);
      break;
    default:
      throw new TypeError("Unsupported Perp action");
  }
  return Object.freeze({ code, commandClass: commandClass2, payload: payload2 });
}
var PERP_LEG_SHAPES = /* @__PURE__ */ new Map([
  [15, ["PPG6", 3]],
  [18, ["PPI6", 3]],
  [16, ["PPH5", 2]],
  [17, ["PPP5", 2]],
  [30, ["PPQ5", 2]],
  [4, ["PPJ5", 1]],
  [6, ["PPK5", 1]],
  [7, ["PPL5", 1]],
  [26, ["PPM5", 1]],
  [27, ["PPN5", 1]],
  [25, ["PPO5", 1]],
  [24, ["PPC5", 1]]
]);

// src/products/perp-market.ts
var import_buffer18 = __toESM(require_buffer(), 1);
var PUBLISH_MARKET_SPEC_ACTION = 30;
var PUBLISH_MARKET_POLICY_ACTION = 31;
var CREATE_MARKET_ACTION = 32;
var INITIALIZE_POOL_RISK_ACTION = 33;
var POLICY_KINDS = ["margin", "fees", "funding", "price", "liquidation"];
var PERP_MARKET_POLICY_KINDS = POLICY_KINDS;
var MAX_DISCOVERY_PROBES = 64;
var I128_MAX = (1n << 127n) - 1n;
var u = unsignedBigEndianV1;
var ascii2 = (text) => import_buffer18.Buffer.from(text, "latin1");
function invalid4(what) {
  throw new TypeError(`Invalid Perp market ${what}`);
}
function uint(value, bytes2, what, nonzero2 = false) {
  if (typeof value !== "bigint" || value < 0n || value >= 1n << BigInt(bytes2 * 8) || nonzero2 && value === 0n) invalid4(what);
  return u(value, bytes2);
}
function small(value, bytes2, what, max = 2 ** (bytes2 * 8) - 1, min = 0) {
  if (!Number.isInteger(value) || value < min || value > max) invalid4(what);
  return u(BigInt(value), bytes2);
}
function id2(hex, what) {
  const bytes2 = fixedHexV1(hex, 32, what);
  if (bytes2.every((byte) => byte === 0)) invalid4(what);
  return bytes2;
}
function symbol(text) {
  if (typeof text !== "string" || !/^[A-Z0-9]{1,16}$/.test(text)) invalid4("base symbol");
  return import_buffer18.Buffer.concat([ascii2(text), import_buffer18.Buffer.alloc(16 - text.length)]);
}
function readSymbol(bytes2) {
  const end = bytes2.indexOf(0), text = bytes2.subarray(0, end < 0 ? 16 : end).toString("latin1");
  if (!symbol(text).equals(bytes2)) invalid4("base symbol");
  return text;
}
var hex32 = (reader3) => reader3.take(32).toString("hex");
function encodePerpMarketSpecV1(spec) {
  if (spec.priceScaleAtoms > I128_MAX) invalid4("price scale");
  return import_buffer18.Buffer.concat([
    ascii2("PMSP\0"),
    uint(spec.dexId, 8, "dex"),
    id2(spec.market, "id"),
    uint(spec.revision, 8, "revision", true),
    symbol(spec.baseSymbol),
    id2(spec.settlementAsset, "settlement asset"),
    small(spec.settlementDecimals, 1, "settlement decimals", 38),
    uint(spec.lotSize, 8, "lot size", true),
    uint(spec.minimumOrderLots, 8, "minimum order", true),
    uint(spec.tickSizeAtoms, 16, "tick size", true),
    uint(spec.contractMultiplierAtoms, 16, "contract multiplier", true),
    uint(spec.priceScaleAtoms, 16, "price scale", true),
    uint(spec.oracleGeneration, 8, "oracle generation", true),
    id2(spec.oracleConfig, "oracle config"),
    id2(spec.externalInstrument, "external instrument"),
    accountBytes(spec.feeRecipient, "feeRecipient")
  ]);
}
function decodePerpMarketSpecV1(bytes2) {
  const reader3 = new ExactNativeReaderV3(import_buffer18.Buffer.from(bytes2));
  if (!reader3.take(6).equals(ascii2("PMSP\0"))) invalid4("specification");
  const spec = {
    dexId: reader3.u64(),
    market: hex32(reader3),
    revision: reader3.u64(),
    baseSymbol: readSymbol(reader3.take(16)),
    settlementAsset: hex32(reader3),
    settlementDecimals: reader3.u8(),
    lotSize: reader3.u64(),
    minimumOrderLots: reader3.u64(),
    tickSizeAtoms: reader3.u128(),
    contractMultiplierAtoms: reader3.u128(),
    priceScaleAtoms: reader3.u128(),
    oracleGeneration: reader3.u64(),
    oracleConfig: hex32(reader3),
    externalInstrument: hex32(reader3),
    feeRecipient: reader3.account()
  };
  reader3.finish();
  encodePerpMarketSpecV1(spec);
  return Object.freeze(spec);
}
function reference(r, what) {
  return import_buffer18.Buffer.concat([uint(r.revision, 8, `${what} revision`, true), id2(r.commitment, `${what} commitment`)]);
}
var readReference = (reader3) => ({ revision: reader3.u64(), commitment: hex32(reader3) });
function encodePublisher(p) {
  return import_buffer18.Buffer.concat([
    ascii2("PBA3"),
    fixedHexV1(p.market, 32, "publisher market"),
    uint(p.generation, 8, "publisher generation"),
    fixedHexV1(p.asset, 32, "publisher asset"),
    fixedHexV1(p.publicKey, 32, "publisher key"),
    uint(p.revision, 8, "publisher revision"),
    uint(p.maximumValidityHeights, 8, "publisher validity"),
    import_buffer18.Buffer.from([p.enabled ? 1 : 0])
  ]);
}
function encodePerpMarketPolicyV1(policy) {
  const kind = import_buffer18.Buffer.from([POLICY_KINDS.indexOf(policy.kind) + 1]);
  switch (policy.kind) {
    case "margin": {
      const tiers = policy.tiers;
      if (tiers.length < 1 || tiers.length > 3 || tiers[0].lowerBoundAtoms !== 0n || tiers.some((tier, i) => i > 0 && (tiers[i - 1].lowerBoundAtoms >= tier.lowerBoundAtoms || tiers[i - 1].maximumLeverage < tier.maximumLeverage)))
        invalid4("margin tiers");
      return import_buffer18.Buffer.concat([
        kind,
        import_buffer18.Buffer.from([tiers.length]),
        ...tiers.flatMap((tier) => [uint(tier.lowerBoundAtoms, 16, "margin tier"), small(tier.maximumLeverage, 2, "leverage", 65535, 1)])
      ]);
    }
    case "fees":
      return import_buffer18.Buffer.concat([kind, small(policy.makerPpm, 4, "maker fee", 1e6), small(policy.takerPpm, 4, "taker fee", 1e6)]);
    case "funding": {
      if (policy.sampleRounds <= 0n || policy.epochRounds % policy.sampleRounds !== 0n || !Number.isInteger(policy.interestPpm) || Math.abs(policy.interestPpm) > 1e6)
        invalid4("funding policy");
      const interest = import_buffer18.Buffer.alloc(4);
      interest.writeInt32BE(policy.interestPpm);
      return import_buffer18.Buffer.concat([
        kind,
        uint(policy.sampleRounds, 8, "funding sample", true),
        uint(policy.epochRounds, 8, "funding epoch", true),
        uint(policy.referenceRounds, 8, "funding reference", true),
        small(policy.minimumValidSampleBps, 2, "funding samples", 1e4),
        interest,
        small(policy.clampPpm, 4, "funding clamp", 1e6),
        small(policy.marketPeriodCapPpm, 4, "funding cap", 4e4, 1)
      ]);
    }
    case "price":
      return import_buffer18.Buffer.concat([kind, encodePublisher(policy.publisher)]);
    case "liquidation":
      if (policy.largePositionThresholdAtoms === 0n) invalid4("liquidation threshold");
      return import_buffer18.Buffer.concat([
        kind,
        ascii2("LQP2\0"),
        uint(policy.policyVersion, 8, "liquidation version", true),
        uint(policy.timePolicyVersion, 8, "liquidation time version", true),
        small(policy.bandBps, 2, "liquidation band", 1e4),
        uint(policy.largePositionThresholdAtoms, 16, "liquidation threshold"),
        uint(policy.cooldownRounds, 8, "liquidation cooldown", true),
        small(policy.penaltyBps, 2, "liquidation penalty", 1e4),
        uint(policy.adlTimeoutRounds, 8, "deleveraging timeout", true),
        small(policy.discoveryProbes, 2, "discovery probes", MAX_DISCOVERY_PROBES, 1)
      ]);
  }
}
function readPolicy(reader3, rest) {
  const kind = POLICY_KINDS[reader3.u8() - 1];
  switch (kind) {
    case "margin":
      return { kind, tiers: Array.from({ length: reader3.u8() }, () => ({ lowerBoundAtoms: reader3.u128(), maximumLeverage: reader3.u16() })) };
    case "fees":
      return { kind, makerPpm: reader3.u32(), takerPpm: reader3.u32() };
    case "funding":
      return {
        kind,
        sampleRounds: reader3.u64(),
        epochRounds: reader3.u64(),
        referenceRounds: reader3.u64(),
        minimumValidSampleBps: reader3.u16(),
        interestPpm: reader3.take(4).readInt32BE(),
        clampPpm: reader3.u32(),
        marketPeriodCapPpm: reader3.u32()
      };
    case "price": {
      if (rest !== 1 + 125 || !reader3.take(4).equals(ascii2("PBA3"))) invalid4("price publisher");
      const publisher = {
        market: hex32(reader3),
        generation: reader3.u64(),
        asset: hex32(reader3),
        publicKey: hex32(reader3),
        revision: reader3.u64(),
        maximumValidityHeights: reader3.u64(),
        enabled: reader3.u8()
      };
      if (publisher.enabled > 1) invalid4("price publisher");
      return { kind, publisher: { ...publisher, enabled: publisher.enabled === 1 } };
    }
    case "liquidation":
      if (!reader3.take(6).equals(ascii2("LQP2\0"))) invalid4("liquidation policy");
      return {
        kind,
        policyVersion: reader3.u64(),
        timePolicyVersion: reader3.u64(),
        bandBps: reader3.u16(),
        largePositionThresholdAtoms: reader3.u128(),
        cooldownRounds: reader3.u64(),
        penaltyBps: reader3.u16(),
        adlTimeoutRounds: reader3.u64(),
        discoveryProbes: reader3.u16()
      };
    default:
      return invalid4("policy kind");
  }
}
function encodePerpMarketPolicyPublicationV1(p) {
  if (p.policy.kind === "price" && (p.policy.publisher.market !== p.market || p.policy.publisher.generation !== 1n || p.policy.publisher.revision !== p.revision))
    invalid4("price publisher binding");
  if (p.policy.kind === "liquidation" && (p.policy.policyVersion !== p.revision || p.policy.timePolicyVersion !== p.revision))
    invalid4("liquidation policy version");
  return import_buffer18.Buffer.concat([
    ascii2("PMPI"),
    uint(p.dexId, 8, "dex"),
    id2(p.market, "id"),
    uint(p.revision, 8, "revision", true),
    reference(p.spec, "specification"),
    encodePerpMarketPolicyV1(p.policy)
  ]);
}
function decodePerpMarketPolicyPublicationV1(bytes2) {
  const buffer = import_buffer18.Buffer.from(bytes2), reader3 = new ExactNativeReaderV3(buffer);
  if (buffer.length > 218 || !reader3.take(4).equals(ascii2("PMPI"))) invalid4("policy publication");
  const head = { dexId: reader3.u64(), market: hex32(reader3), revision: reader3.u64(), spec: readReference(reader3) };
  const publication = { ...head, policy: readPolicy(reader3, buffer.length - 92) };
  reader3.finish();
  if (!encodePerpMarketPolicyPublicationV1(publication).equals(buffer)) invalid4("policy publication");
  return Object.freeze(publication);
}
function encodePerpPoolRiskPolicyV1(policy) {
  if (policy.dexId !== 0n) invalid4("pool risk dex");
  return import_buffer18.Buffer.concat([ascii2("PPRI"), uint(policy.dexId, 8, "dex"), id2(policy.asset, "pool risk asset"), uint(policy.maximumAccountGrossExposureAtoms, 16, "exposure", true)]);
}
function decodePerpPoolRiskPolicyV1(bytes2) {
  const reader3 = new ExactNativeReaderV3(import_buffer18.Buffer.from(bytes2));
  if (!reader3.take(4).equals(ascii2("PPRI"))) invalid4("pool risk");
  const policy = { dexId: reader3.u64(), asset: hex32(reader3), maximumAccountGrossExposureAtoms: reader3.u128() };
  reader3.finish();
  encodePerpPoolRiskPolicyV1(policy);
  return Object.freeze(policy);
}
var REFERENCES = ["spec", "margin", "fees", "funding", "price", "liquidation"];
function encodePerpCreateMarketV5(create) {
  return import_buffer18.Buffer.concat([
    ascii2("PMC5"),
    uint(create.dexId, 8, "dex"),
    id2(create.market, "id"),
    symbol(create.baseSymbol),
    id2(create.settlementAsset, "settlement asset"),
    uint(create.lotSize, 8, "lot size", true),
    uint(create.tickSizeAtoms, 16, "tick size", true),
    uint(create.minimumOrderLots, 8, "minimum order", true),
    uint(create.oiCapAtoms, 16, "open interest cap", true),
    ...REFERENCES.map((name) => reference(create[name], name))
  ]);
}
function decodePerpCreateMarketV5(bytes2) {
  const reader3 = new ExactNativeReaderV3(import_buffer18.Buffer.from(bytes2));
  if (!reader3.take(4).equals(ascii2("PMC5"))) invalid4("creation");
  const head = {
    dexId: reader3.u64(),
    market: hex32(reader3),
    baseSymbol: readSymbol(reader3.take(16)),
    settlementAsset: hex32(reader3),
    lotSize: reader3.u64(),
    tickSizeAtoms: reader3.u128(),
    minimumOrderLots: reader3.u64(),
    oiCapAtoms: reader3.u128()
  };
  const create = {
    ...head,
    spec: readReference(reader3),
    margin: readReference(reader3),
    fees: readReference(reader3),
    funding: readReference(reader3),
    price: readReference(reader3),
    liquidation: readReference(reader3)
  };
  reader3.finish();
  encodePerpCreateMarketV5(create);
  return Object.freeze(create);
}
var effective = (executedHeight) => uint(executedHeight + 1n, 8, "height", true);
function perpMarketSpecReferenceV1(spec, executedHeight) {
  const stored = import_buffer18.Buffer.concat([ascii2("PSV1"), effective(executedHeight), encodePerpMarketSpecV1(spec)]);
  return Object.freeze({ revision: spec.revision, commitment: sha256Bytes(ascii2("G6/perp-market-spec/v1\0"), stored).toString("hex") });
}
function perpMarketPolicyReferenceV1(publication, executedHeight) {
  const stored = import_buffer18.Buffer.concat([ascii2("PMP4"), effective(executedHeight), encodePerpMarketPolicyPublicationV1(publication)]);
  return Object.freeze({ revision: publication.revision, commitment: sha256Bytes(ascii2("G6/perp-market-policy/v1\0"), stored).toString("hex") });
}
function perpOfficialMarketIdsV1(chainDomain, baseSymbol) {
  const chain = fixedHexV1(chainDomain, 32, "chainDomain"), name = symbol(baseSymbol);
  const tag = (label, part) => sha256Bytes(ascii2("hydoria/perp-genesis/v1\0"), ascii2(label), chain, part);
  const market3 = tag("market", name);
  return Object.freeze({
    market: market3.toString("hex"),
    oracleConfig: tag("oracle", name).toString("hex"),
    externalInstrument: tag("instrument", name).toString("hex"),
    publisherKey: tag("publisher", market3).toString("hex")
  });
}

// src/products/perp-lane.ts
var VERSION_V2 = 2;
var PERP_POLICY_AGENT = 255;
var POLICY_LEG_VERSION = 2;
var HEADER_BYTES = 30;
var AGENT_AT = 21;
var NO_ACCOUNT = `0x${"00".repeat(20)}`;
var BINDING_BYTES = 16;
var KIND_BUSINESS = 1;
var KIND_TRANSFER = 2;
var KIND_ADMIN = 3;
var KIND_BUILT = 4;
var SET_MARKET_ORACLE_ACTION = 36;
var SET_DEX_POLICY_ACTION = 39;
var CREATE_DEX_ACTION = 40;
var LIST_MARKET_ACTION = 41;
var SET_DEX_FEE_SHARE_ACTION = 42;
var HALT_MARKET_ACTION = 43;
var RENEW_MARKET_ACTION = 81;
var SET_BOOK_GRANT_ACTION = 82;
var SET_DEX_TAKEOVER_ACTION = 79;
var REQUEST_VAULT_WITHDRAWAL_ACTION = 80;
var DEFAULT_TAKEOVER_MAX_LOSS_BPS = 1e3;
var MARKET_FEE_NOTICE_HEIGHTS = 360000n;
var MARKET_FEE_MIN_INTERVAL_HEIGHTS = 2520000n;
var MAX_MARKET_FEE_PPM = 1e4;
var UNSTAKE_ACTION = 44;
var ADD_STAKE_ACTION = 72;
var LIST_OFFICIAL_MARKET_ACTION = 73;
var GRANT_DEX_NAME_ACTION = 77;
var WITHDRAW_CHANGE_ACTION = 74;
var PERP_NOTICE_HEIGHTS = 360000n;
var SET_AGENT_PERMISSIONS_ACTION = 45;
var DONATE_INSURANCE_ACTION = 62;
var MAX_VAULT_ASSETS = 4;
var AGENT_TRADE = 1;
var AGENT_CANCEL = 2;
var MAX_AGENT_MARKETS = 8;
var SET_ASSET_CONFIG_ACTION = 64;
var SET_CROSS_ELIGIBLE_ACTION = 65;
var SET_MARKET_MARGIN_ACTION = 66;
var TRANSFER_POOL_CASH_ACTION = 67;
var SET_SHARED_CROSS_ACTION = 68;
var SET_CROSS_THRESHOLDS_ACTION = 69;
var SHARED_POOL_DEX = 0xffffffffffffffffn;
var MIN_SHARED_DEXES = 2;
var MAX_SHARED_DEXES = 8;
var PLACE_TWAP_ACTION = 46;
var CANCEL_TWAP_ACTION = 47;
var MAX_TWAP_SLICES = 2880;
var MAX_TWAP_HEIGHTS = 360000n;
var SET_FEE_SCHEDULE_ACTION = 48;
var MAX_REBATE_TIERS = 4;
var APPROVE_BUILDER_ACTION = 49;
var SET_REFERRER_ACTION = 50;
var SET_ORACLE_FEED_ACTION = 56;
var SET_VALIDATOR_ORACLE_POLICY_ACTION = 57;
var SET_DEX_ORACLE_ACTION = 58;
var SET_DEX_ORACLE_UPDATER_ACTION = 59;
var PAUSE_MARKET_ACTION = 60;
var SET_OI_POLICY_ACTION = 63;
var SET_LEVERAGE_LIMIT_ACTION = 70;
var SET_MARGIN_TABLE_ACTION = 71;
var SET_RISK_PARAMS_ACTION = 75;
var MARGIN_TRANSITION_ACTION = 76;
var MARGIN_TRANSITION_NOTICE_HEIGHTS = 1080000n;
var DEX_ORACLE_INTERVAL_MS = 2500;
var MAX_DEX_MARK_PRICES = 2;
var MAX_DEX_ORACLE_MARKETS = 64;
var MIN_FEED_EXPO = -18;
var MAX_FEED_BAND_BPS = 5e3;
var MAX_QUOTE_WINDOW_MS = 6e4;
var MAX_STALE_MS = 6e5;
var MAX_BUILDER_FEE_PPM = 1e3;
var MAX_FEE_TIERS = 8;
var MAX_REFERRAL_BPS = 5e3;
var ALL_MARKETS_HEX = "ff".repeat(32);
var MAX_TEMPLATES = 8;
var MAX_FEE_SHARE_BPS = 3e4;
var SIGNING_DOMAIN_V1 = "HYDORIA/PERP/COMPACT/V1\0";
var DESTINATIONS = { spot: 1, native: 3, evm: 4 };
var DESTINATION_OF = { 1: "spot", 3: "native", 4: "evm" };
function decodePerpCollateralLegV5(leg) {
  if (leg.code !== 6 && leg.code !== 7) return null;
  if (!/^(?:[0-9a-f]{2})+$/.test(leg.payload)) throw new TypeError("Invalid collateral payload");
  const r = new ExactNativeReaderV3(import_buffer19.Buffer.from(leg.payload, "hex"));
  if (r.take(4).toString() !== (leg.code === 6 ? "PPK5" : "PPL5")) throw new TypeError("Invalid collateral tag");
  const value = { kind: leg.code === 6 ? "deposit" : "withdraw", market: r.take(32).toString("hex"), generation: r.u64(), asset: r.take(32).toString("hex"), expectedRevision: r.u64(), amount: r.u128() };
  r.finish();
  return Object.freeze(value);
}
var ORACLE_KINDS = ["spot", "validator", "dex", "book"];
function readPerpAssetRiskV1(reader3) {
  const risk = reader3.u8();
  if (risk > 1) throw new TypeError("Unknown asset risk");
  return risk === 0 ? "reserve" : "cross";
}
function riskByte(risk, name) {
  if (risk === "reserve") return 0;
  if (risk === "cross") return 1;
  throw new TypeError(`${name} must be "reserve" or "cross"`);
}
function encodeReferenceSources(sources) {
  if (typeof sources.spot !== "boolean") throw new TypeError("sources.spot must be a boolean");
  const parts = [import_buffer19.Buffer.from([(sources.official === void 0 ? 0 : 1) | (sources.feed === void 0 ? 0 : 2) | (sources.spot ? 4 : 0)])];
  if (sources.official === void 0 && sources.feed === void 0 && !sources.spot) throw new TypeError("A market declares a reference source");
  if (sources.official !== void 0) {
    const official = fixedHexV1(sources.official, 32, "sources.official");
    if (official.every((byte) => byte === 0)) throw new TypeError("sources.official must be nonzero");
    parts.push(official);
  }
  if (sources.feed !== void 0) {
    const { feed, feedScale } = sources.feed;
    if (!Number.isInteger(feed) || feed < 0 || feed > 4294967295) throw new TypeError("sources.feed.feed must be a u32");
    if (requireU128(feedScale, "sources.feed.feedScale") === 0n) throw new TypeError("sources.feed.feedScale must be positive");
    parts.push(unsignedBigEndianV1(BigInt(feed), 4), unsignedBigEndianV1(feedScale, 16));
  }
  return import_buffer19.Buffer.concat(parts);
}
function readReferenceSources(reader3) {
  const flags = reader3.u8();
  if (flags > 7) throw new TypeError("Unknown reference sources");
  const official = flags & 1 ? reader3.take(32).toString("hex") : void 0;
  const feed = flags & 2 ? Object.freeze({ feed: reader3.u32(), feedScale: reader3.u128() }) : void 0;
  if (official === "00".repeat(32) || feed?.feedScale === 0n) throw new TypeError("Invalid reference sources");
  return Object.freeze({ ...official === void 0 ? {} : { official }, ...feed === void 0 ? {} : { feed }, spot: (flags & 4) !== 0 });
}
var THRESHOLD_FIELDS = [
  ["toleranceBps", 2],
  ["feedConfBps", 2],
  ["spotSpreadBps", 2],
  ["outageBlocks", 8],
  ["dayMoveBps", 2],
  ["windowDays", 2],
  ["events", 1],
  ["collateralBps", 2],
  ["maxBandBps", 2],
  ["maxStepBps", 2],
  ["dexShareBps", 2],
  ["minImpactMicros", 16]
];
function checkThresholds(t) {
  const bps = [t.toleranceBps, t.feedConfBps, t.spotSpreadBps, t.dayMoveBps, t.collateralBps, t.maxBandBps, t.maxStepBps, t.dexShareBps];
  if (bps.some((v) => !Number.isInteger(v) || v < 1 || v > 1e4)) throw new TypeError("Threshold basis points must be 1..=10000");
  if (requireU64(t.outageBlocks, "outageBlocks") === 0n) throw new TypeError("outageBlocks must be positive");
  if (!Number.isInteger(t.windowDays) || t.windowDays < 1 || t.windowDays > 65535) throw new TypeError("windowDays must be 1..=65535");
  if (!Number.isInteger(t.events) || t.events < 1 || t.events > 3) throw new TypeError("events must be 1..=3");
  if (requireU128(t.minImpactMicros, "minImpactMicros") === 0n) throw new TypeError("minImpactMicros must be positive");
}
function encodeThresholds(t) {
  checkThresholds(t);
  return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("XCT2"), ...THRESHOLD_FIELDS.map(([field, width]) => {
    const value = t[field];
    return width === 1 ? import_buffer19.Buffer.from([value]) : unsignedBigEndianV1(BigInt(value), width);
  })]);
}
function readThresholds(reader3) {
  const out = {};
  for (const [field, width] of THRESHOLD_FIELDS) out[field] = width === 1 ? reader3.u8() : width === 2 ? reader3.u16() : width === 8 ? reader3.u64() : reader3.u128();
  const thresholds = Object.freeze(out);
  checkThresholds(thresholds);
  return thresholds;
}
function encodePerpPoolV1(pool) {
  const asset = fixedHexV1(pool.asset, 32, "pool.asset");
  if (asset.every((byte) => byte === 0)) throw new TypeError("Pool asset must be nonzero");
  switch (pool.kind) {
    case "isolated": {
      const market3 = fixedHexV1(pool.market, 32, "pool.market");
      if (market3.every((byte) => byte === 0) || pool.market.toLowerCase() === ALL_MARKETS_HEX) throw new TypeError("Pool market must name a market");
      if (requireU64(pool.generation, "pool.generation") === 0n) throw new TypeError("Pool generation must be nonzero");
      return import_buffer19.Buffer.concat([
        asset,
        import_buffer19.Buffer.from([0]),
        unsignedBigEndianV1(requireU64(pool.dexId, "pool.dexId"), 8),
        market3,
        unsignedBigEndianV1(pool.generation, 8)
      ]);
    }
    case "domain":
      return import_buffer19.Buffer.concat([asset, import_buffer19.Buffer.from([1]), unsignedBigEndianV1(requireU64(pool.dexId, "pool.dexId"), 8)]);
    case "shared":
      return import_buffer19.Buffer.concat([asset, import_buffer19.Buffer.from([2])]);
    default:
      throw new TypeError("Unknown pool kind");
  }
}
function readPool(reader3) {
  const asset = reader3.take(32).toString("hex");
  const kind = reader3.u8();
  const pool = kind === 0 ? Object.freeze({ asset, kind: "isolated", dexId: reader3.u64(), market: reader3.take(32).toString("hex"), generation: reader3.u64() }) : kind === 1 ? Object.freeze({ asset, kind: "domain", dexId: reader3.u64() }) : kind === 2 ? Object.freeze({ asset, kind: "shared" }) : (() => {
    throw new TypeError("Unknown pool kind");
  })();
  encodePerpPoolV1(pool);
  return pool;
}
function readPerpAgentScopeV4(reader3) {
  const present2 = reader3.u8();
  if (present2 > 1) throw new TypeError("Invalid agent scope presence");
  if (present2 === 0) return null;
  const approval = reader3.u64(), pool = readPool(reader3), configRevision = reader3.u64();
  const classes = reader3.u8(), validUntil = reader3.u64();
  const markets = Object.freeze(Array.from(
    { length: reader3.u8() },
    () => Object.freeze({ market: reader3.take(32).toString("hex"), generation: reader3.u64() })
  ));
  const scope = Object.freeze({ approval, pool, configRevision, classes, validUntil, markets });
  scopeBytes(scope);
  return scope;
}
function readPerpAssetModeV1(reader3) {
  const mode = reader3.u8();
  if (mode === 0) return Object.freeze({ kind: "domain" });
  if (mode !== 1) throw new TypeError("Unknown asset mode");
  const dexIds = Object.freeze(Array.from({ length: reader3.u8() }, () => reader3.u64()));
  if (dexIds.length < MIN_SHARED_DEXES || dexIds.length > MAX_SHARED_DEXES || dexIds.some((dex, index) => index > 0 && dexIds[index - 1] >= dex))
    throw new TypeError(`A shared group lists ${MIN_SHARED_DEXES}..=${MAX_SHARED_DEXES} ascending dexes`);
  return Object.freeze({ kind: "shared", dexIds });
}
function encodeAssetConfig(action) {
  const asset = fixedHexV1(action.asset, 32, "asset");
  if (asset.every((byte) => byte === 0)) throw new TypeError("Configured asset must be nonzero");
  const head = [import_buffer19.Buffer.from("ACF1"), asset, unsignedBigEndianV1(requireU64(action.expectedRevision, "expectedRevision"), 8)];
  const risk = import_buffer19.Buffer.from([riskByte(action.risk, "risk")]);
  if (action.mode.kind === "domain") return import_buffer19.Buffer.concat([...head, import_buffer19.Buffer.from([0]), risk]);
  if (action.mode.kind !== "shared") throw new TypeError("Unknown asset mode");
  const dexIds = action.mode.dexIds.map((dex, index) => requireU64(dex, `mode.dexIds[${index}]`));
  if (dexIds.length < MIN_SHARED_DEXES || dexIds.length > MAX_SHARED_DEXES || dexIds.some((dex, index) => index > 0 && dexIds[index - 1] >= dex))
    throw new TypeError(`A shared group lists ${MIN_SHARED_DEXES}..=${MAX_SHARED_DEXES} ascending dexes`);
  if (dexIds.includes(SHARED_POOL_DEX)) throw new TypeError("No shared group lists the reserved dex");
  return import_buffer19.Buffer.concat([...head, import_buffer19.Buffer.from([1, dexIds.length]), ...dexIds.map((dex) => unsignedBigEndianV1(dex, 8)), risk]);
}
function encodeAgentScope(action) {
  if (!Number.isInteger(action.slot) || action.slot < 0 || action.slot >= PERP_POLICY_AGENT) throw new TypeError("Agent slot must be 0..=254");
  const head = import_buffer19.Buffer.concat([import_buffer19.Buffer.from("APM4"), import_buffer19.Buffer.from([action.slot])]);
  if (action.scope === null) return import_buffer19.Buffer.concat([head, import_buffer19.Buffer.from([0])]);
  return import_buffer19.Buffer.concat([head, import_buffer19.Buffer.from([1]), scopeBytes(action.scope)]);
}
function scopeBytes(scope) {
  if (!Number.isInteger(scope.classes) || scope.classes < 1 || scope.classes > (AGENT_TRADE | AGENT_CANCEL))
    throw new TypeError("Agent classes must be nonzero AGENT_* bits");
  if (scope.markets.length === 0 || scope.markets.length > MAX_AGENT_MARKETS)
    throw new TypeError(`An agent scope lists 1..=${MAX_AGENT_MARKETS} markets`);
  const pool = encodePerpPoolV1(scope.pool);
  const isolated = scope.pool.kind === "isolated" ? scope.pool : null;
  const markets = scope.markets.map((entry, index) => {
    const market3 = fixedHexV1(entry.market, 32, `markets[${index}].market`);
    const generation = requireU64(entry.generation, `markets[${index}].generation`);
    if (isolated && (entry.market.toLowerCase() !== isolated.market.toLowerCase() || generation !== isolated.generation))
      throw new TypeError("Agent markets lie in the scope's pool");
    return import_buffer19.Buffer.concat([market3, unsignedBigEndianV1(entry.generation, 8)]);
  });
  if (markets.some((market3, index) => index > 0 && import_buffer19.Buffer.compare(markets[index - 1], market3) >= 0))
    throw new TypeError("Agent markets must ascend without repeats");
  const [approval, configRevision, validUntil] = [scope.approval, scope.configRevision, scope.validUntil].map((value, index) => requireU64(value, ["approval", "configRevision", "validUntil"][index]));
  if (approval === 0n || validUntil === 0n) throw new TypeError("An agent scope names its approval and lapse height");
  return import_buffer19.Buffer.concat([
    unsignedBigEndianV1(approval, 8),
    pool,
    unsignedBigEndianV1(configRevision, 8),
    import_buffer19.Buffer.from([scope.classes]),
    unsignedBigEndianV1(validUntil, 8),
    import_buffer19.Buffer.from([markets.length]),
    ...markets
  ]);
}
function encodeTwap(twap) {
  const market3 = fixedHexV1(twap.market, 32, "twap.market");
  if (market3.every((byte) => byte === 0) || twap.market.toLowerCase() === ALL_MARKETS_HEX)
    throw new TypeError("TWAP market must name a market");
  if (!Number.isInteger(twap.slices) || twap.slices < 1 || twap.slices > MAX_TWAP_SLICES)
    throw new TypeError(`TWAP slices must be 1..=${MAX_TWAP_SLICES}`);
  const generation = requireU64(twap.generation, "twap.generation");
  const totalLots = requireU64(twap.totalLots, "twap.totalLots");
  const interval = requireU64(twap.interval, "twap.interval");
  if (generation === 0n || totalLots < BigInt(twap.slices) || interval === 0n || BigInt(twap.slices) * interval > MAX_TWAP_HEIGHTS)
    throw new TypeError("TWAP needs a generation, a lot per slice and at most 360000 heights");
  if (!Number.isInteger(twap.maximumFeePpm) || twap.maximumFeePpm < 0 || twap.maximumFeePpm > 4294967295)
    throw new TypeError("twap.maximumFeePpm must be a u32");
  if (twap.maximumFeeAtoms < 0n || twap.maximumFeeAtoms >= 1n << 128n) throw new TypeError("twap.maximumFeeAtoms must be a u128");
  return import_buffer19.Buffer.concat([
    import_buffer19.Buffer.from("TWP2"),
    market3,
    unsignedBigEndianV1(generation, 8),
    fixedHexV1(twap.asset, 32, "twap.asset"),
    import_buffer19.Buffer.from([twap.side === "buy" ? 0 : 1, twap.reduceOnly ? 1 : 0, twap.randomize ? 1 : 0]),
    unsignedBigEndianV1(totalLots, 8),
    unsignedBigEndianV1(BigInt(twap.slices), 2),
    unsignedBigEndianV1(interval, 8),
    unsignedBigEndianV1(BigInt(requireBps(twap.slippageBps, "twap.slippageBps", 1e3)), 2),
    unsignedBigEndianV1(BigInt(twap.maximumFeePpm), 4),
    unsignedBigEndianV1(twap.maximumFeeAtoms, 16)
  ]);
}
function laneHeader(account, agent, nonce) {
  if (!Number.isInteger(agent) || agent < 0 || agent > 255) throw new TypeError("Perp agent slot must be a u8");
  if (typeof nonce !== "bigint" || nonce < 0n || nonce >= 1n << 64n) throw new TypeError("Perp nonce must be a u64");
  return import_buffer19.Buffer.concat([import_buffer19.Buffer.from([VERSION_V2]), accountBytes(account), import_buffer19.Buffer.from([agent]), unsignedBigEndianV1(nonce, 8)]);
}
function header(account, agent, nonce, binding) {
  if (agent === PERP_POLICY_AGENT) throw new TypeError("Master frames carry the owner's signed intent; use preparePerpLanePolicyV2");
  if (binding === void 0) throw new TypeError("An agent frame names its approval and scope revision");
  return import_buffer19.Buffer.concat([
    laneHeader(account, agent, nonce),
    unsignedBigEndianV1(requireU64(binding.approval, "approval"), 8),
    unsignedBigEndianV1(requireU64(binding.scopeRevision, "scopeRevision"), 8)
  ]);
}
function readHeader(reader3) {
  if (reader3.u8() !== VERSION_V2) throw new TypeError("Expected a Perp lane action");
  const account = reader3.account();
  const agent = reader3.u8(), nonce = reader3.u64();
  if (agent === PERP_POLICY_AGENT) throw new TypeError("Expected an agent frame");
  const binding = Object.freeze({ approval: reader3.u64(), scopeRevision: reader3.u64() });
  return Object.freeze({ account, agent, nonce, binding });
}
function encodeBuilder(builder) {
  if (!Number.isInteger(builder.feePpm) || builder.feePpm < 1 || builder.feePpm > MAX_BUILDER_FEE_PPM)
    throw new TypeError(`Builder fee must be 1..=${MAX_BUILDER_FEE_PPM} ppm`);
  return import_buffer19.Buffer.concat([accountBytes(builder.account, "builder"), unsignedBigEndianV1(BigInt(builder.feePpm), 2)]);
}
var MASTER_LEGS = /* @__PURE__ */ new Set([4, 6, 7]);
function businessBody(action) {
  validateNativeExecutionCountV1(action.execution, action.actions.length);
  const legs2 = action.actions.map((item) => {
    const { code, payload: payload2 } = nativePerpLegV5(item);
    if (action.agent !== PERP_POLICY_AGENT && MASTER_LEGS.has(code)) throw new TypeError("Only the master sets leverage or moves margin");
    return import_buffer19.Buffer.concat([unsignedBigEndianV1(BigInt(code), 2), unsignedBigEndianV1(BigInt(payload2.length), 2), payload2]);
  });
  const kind = action.builder ? import_buffer19.Buffer.concat([import_buffer19.Buffer.from([KIND_BUILT]), encodeBuilder(action.builder)]) : import_buffer19.Buffer.from([KIND_BUSINESS]);
  return import_buffer19.Buffer.concat([kind, import_buffer19.Buffer.from([nativeExecutionTagV1(action.execution), action.actions.length]), ...legs2]);
}
function transferBody(action) {
  if (action.agent !== PERP_POLICY_AGENT) throw new TypeError("Only the master transfers out of Perp");
  if (typeof action.amount !== "bigint" || action.amount <= 0n || action.amount >= 1n << 128n)
    throw new TypeError("Perp transfer amount must be a positive u128");
  const to = Object.hasOwn(DESTINATIONS, action.to) ? DESTINATIONS[action.to] : void 0;
  if (to === void 0) throw new TypeError("HYDO leaves Perp for Native, Spot or EVM");
  const asset = fixedHexV1(action.asset, 32, "asset");
  if (asset.every((byte) => byte === 0)) throw new TypeError("Perp transfer asset must be nonzero");
  return import_buffer19.Buffer.concat([import_buffer19.Buffer.from([KIND_TRANSFER, to]), asset, unsignedBigEndianV1(action.amount, 16)]);
}
var AGENT_ADMIN = /* @__PURE__ */ new Set([PLACE_TWAP_ACTION, CANCEL_TWAP_ACTION]);
function adminBody(action) {
  if (action.agent !== PERP_POLICY_AGENT && !AGENT_ADMIN.has(adminCode(action))) throw new TypeError("Only the master signs Perp admin actions other than TWAPs");
  const payload2 = adminPayload(action);
  return import_buffer19.Buffer.concat([
    import_buffer19.Buffer.from([KIND_ADMIN]),
    unsignedBigEndianV1(BigInt(adminCode(action)), 2),
    unsignedBigEndianV1(BigInt(payload2.length), 2),
    payload2
  ]);
}
function readBusiness(reader3, kind) {
  if (kind !== KIND_BUSINESS && kind !== KIND_BUILT) throw new TypeError("Expected a Perp lane business action");
  let builder;
  if (kind === KIND_BUILT) {
    builder = Object.freeze({ account: reader3.account(), feePpm: reader3.u16() });
    encodeBuilder(builder);
  }
  const execution2 = decodeNativeExecutionKindV1(reader3.u8()), count2 = reader3.u8();
  validateNativeExecutionCountV1(execution2, count2);
  const legs2 = [];
  for (let index = 0; index < count2; index++) {
    const code = reader3.u16(), payload2 = reader3.take(reader3.u16());
    const shape = PERP_LEG_SHAPES.get(code);
    if (!shape || payload2.subarray(0, 4).toString("ascii") !== shape[0]) throw new TypeError("Unsupported Perp action shape");
    legs2.push(Object.freeze({ code, payload: payload2.toString("hex") }));
  }
  reader3.finish();
  return Object.freeze({ execution: execution2, legs: Object.freeze(legs2), ...builder ? { builder } : {} });
}
function readTransfer(reader3) {
  if (reader3.u8() !== KIND_TRANSFER) throw new TypeError("Expected a Perp lane transfer");
  const to = DESTINATION_OF[reader3.u8()];
  if (to === void 0) throw new TypeError("HYDO leaves Perp for Native, Spot or EVM");
  const asset = reader3.take(32).toString("hex");
  const amount = reader3.u128();
  reader3.finish();
  if (amount === 0n || asset === "00".repeat(32)) throw new TypeError("Perp domain transfer needs an asset and a positive amount");
  return Object.freeze({ to, asset, amount });
}
function readAdmin(reader3, header2) {
  if (reader3.u8() !== KIND_ADMIN) throw new TypeError("Expected a Perp lane admin action");
  const code = reader3.u16(), payload2 = reader3.take(reader3.u16());
  reader3.finish();
  if (header2.agent !== PERP_POLICY_AGENT && !AGENT_ADMIN.has(code)) throw new TypeError("Only the master signs Perp admin actions other than TWAPs");
  return decodeAdminPayload(code, payload2, header2);
}
function encodePerpLaneBodyV2(action) {
  return "actions" in action ? businessBody(action) : "to" in action ? transferBody(action) : adminBody(action);
}
function decodePerpLaneAdminBodyV2(header2, body) {
  return readAdmin(new ExactNativeReaderV3(import_buffer19.Buffer.from(body)), header2);
}
function encodePerpLaneBusinessV1(action) {
  return import_buffer19.Buffer.concat([header(action.account, action.agent, action.nonce, action.binding), businessBody(action)]);
}
function decodePerpLaneBusinessV1(bytes2) {
  const reader3 = new ExactNativeReaderV3(import_buffer19.Buffer.from(bytes2));
  const head = readHeader(reader3);
  const body = readBusiness(reader3, reader3.u8());
  if (body.legs.some((leg) => MASTER_LEGS.has(leg.code))) throw new TypeError("Only the master sets leverage or moves margin");
  return Object.freeze({ ...head, ...body });
}
function encodePerpLaneAdminV1(action) {
  return import_buffer19.Buffer.concat([header(action.account, action.agent, action.nonce, action.binding), adminBody(action)]);
}
function decodePerpLaneAdminV1(bytes2) {
  const reader3 = new ExactNativeReaderV3(import_buffer19.Buffer.from(bytes2));
  return readAdmin(reader3, readHeader(reader3));
}
function nativePerpLaneSigningDigestV1(chainDomain, protocolDomain, unsigned) {
  return sha256Bytes(
    import_buffer19.Buffer.from(SIGNING_DOMAIN_V1, "ascii"),
    fixedHexV1(chainDomain, 32, "chainDomain", true),
    fixedHexV1(protocolDomain, 32, "protocolDomain", true),
    unsigned
  );
}
async function signUnsigned(chainDomain, protocolDomain, unsigned, signer) {
  if (unsigned[AGENT_AT] === PERP_POLICY_AGENT) throw new TypeError("A master frame is assembled from the owner's intent");
  return signLaneFrameV1(unsigned, nativePerpLaneSigningDigestV1(chainDomain, protocolDomain, unsigned), signer);
}
async function signPerpLaneUnsignedV1(chainDomain, protocolDomain, unsigned, signer) {
  return inspectPerpLaneSubmissionV1(await signUnsigned(chainDomain, protocolDomain, import_buffer19.Buffer.from(unsigned), signer));
}
async function signPerpLaneBusinessV1(input, signer) {
  return signUnsigned(input.chainDomain, input.protocolDomain, encodePerpLaneBusinessV1(input.action), signer);
}
async function signPerpLaneAdminV1(input, signer) {
  return signUnsigned(input.chainDomain, input.protocolDomain, encodePerpLaneAdminV1(input.action), signer);
}
function masterBody(action) {
  if (action.agent !== PERP_POLICY_AGENT || "binding" in action && action.binding !== void 0) throw new TypeError("A master frame has agent PERP_POLICY_AGENT and no binding");
  if ("actions" in action) {
    const codes = action.actions.map((item) => nativePerpLegV5(item).code);
    const commandClass2 = codes.some((code2) => [15, 18, 26, 27].includes(code2)) ? 3 : codes.every((code2) => [16, 17, 30, 25].includes(code2)) ? 2 : 1;
    return { body: businessBody(action), commandClass: commandClass2 };
  }
  if ("to" in action) return { body: transferBody(action), commandClass: 1 };
  const code = adminCode(action);
  return { body: adminBody(action), commandClass: code === PLACE_TWAP_ACTION ? 3 : code === CANCEL_TWAP_ACTION ? 2 : 1 };
}
function preparePerpLanePolicyV2(input) {
  const { action, domain, subAccount } = input;
  const { body, commandClass: commandClass2 } = masterBody(action);
  const envelope = canonicalFrameV2("ACV1", 1, import_buffer19.Buffer.concat([
    unsignedLeb128V1(1n, 16),
    unsignedLeb128V1(200n, 16),
    unsignedLeb128V1(BigInt(POLICY_LEG_VERSION), 16),
    unsignedLeb128V1(BigInt(body[0]), 16),
    unsignedLeb128V1(BigInt(body.length - 1), 64),
    body.subarray(1)
  ]), 65600);
  const batch = canonicalFrameV2("MCB1", 2, import_buffer19.Buffer.concat([
    unsignedBigEndianV1(200n, 2),
    unsignedBigEndianV1(BigInt(POLICY_LEG_VERSION), 2),
    import_buffer19.Buffer.from([1, commandClass2]),
    unsignedBigEndianV1(BigInt(envelope.length), 4),
    envelope
  ]), 2100005);
  const prepared = prepareNativeIntentV2(
    { domain, account: action.account, nonce: action.nonce, ...subAccount ? { subAccount } : {} },
    encodeNativeModuleBodyV2(batch, "single", void 0)
  );
  return Object.freeze({ ...prepared, laneHeader: laneHeader(action.account, PERP_POLICY_AGENT, action.nonce).toString("hex") });
}
function assemblePerpLanePolicyV2(prepared, proof) {
  const head = import_buffer19.Buffer.from(prepared.laneHeader, "hex");
  const signed = assembleSignedNativeIntentV2(prepared, proof);
  return inspectPerpLaneSubmissionV1(ownerLaneFrameV1(import_buffer19.Buffer.concat([head, import_buffer19.Buffer.from(signed.canonicalFrame, "hex")])));
}
function masterLane(unsigned) {
  const reader3 = new ExactNativeReaderV3(unsigned.subarray(0, HEADER_BYTES));
  if (reader3.u8() !== VERSION_V2) throw new TypeError("Expected a Perp lane action");
  const account = reader3.account();
  reader3.u8();
  const nonce = reader3.u64();
  reader3.finish();
  const request = inspectSignedNativeIntentV2(unsigned.subarray(HEADER_BYTES).toString("hex"), MAX_LANE_ACTION_BYTES_V1);
  const body = request.body;
  if (request.account !== account || request.nonce !== nonce || body.kind !== "module" || body.moduleId !== 200 || body.moduleVersion !== POLICY_LEG_VERSION || body.payment !== void 0 || body.legs.length !== 1)
    throw new TypeError("Expected a Perp master intent");
  const envelope = new ExactNativeReaderV3(exactFramePayloadV3(import_buffer19.Buffer.from(body.legs[0].canonicalAction, "hex"), "ACV1", 1, 65600));
  if (envelope.uleb(16) !== 1n || envelope.uleb(16) !== 200n || envelope.uleb(16) !== BigInt(POLICY_LEG_VERSION))
    throw new TypeError("Perp envelope identity mismatch");
  const kind = Number(envelope.uleb(16));
  const payload2 = envelope.take(Number(envelope.uleb(64)));
  envelope.finish();
  return { account, nonce, body: import_buffer19.Buffer.concat([import_buffer19.Buffer.from([kind]), payload2]) };
}
function decodePerpLaneFrameV2(unsigned) {
  const bytes2 = import_buffer19.Buffer.from(unsigned);
  if (bytes2[AGENT_AT] !== PERP_POLICY_AGENT) {
    const kind = bytes2[HEADER_BYTES + BINDING_BYTES];
    if (kind === KIND_BUSINESS || kind === KIND_BUILT) return decodePerpLaneBusinessV1(bytes2);
    if (kind === KIND_ADMIN) return decodePerpLaneAdminV1(bytes2);
    throw new TypeError("Agents sign only business actions and TWAPs");
  }
  const { account, nonce, body } = masterLane(bytes2);
  const header2 = { account, agent: PERP_POLICY_AGENT, nonce };
  const lane = new ExactNativeReaderV3(body);
  if (body[0] === KIND_BUSINESS || body[0] === KIND_BUILT) return Object.freeze({ ...header2, ...readBusiness(lane, lane.u8()) });
  if (body[0] === KIND_ADMIN) return readAdmin(lane, header2);
  return Object.freeze({ ...header2, ...readTransfer(lane) });
}
function inspectPerpLaneSubmissionV1(input) {
  const unsigned = inspectLaneFrameV1(input);
  if (unsigned.length <= HEADER_BYTES) throw new TypeError("Invalid Perp lane action size");
  if (unsigned[AGENT_AT] === PERP_POLICY_AGENT !== (input.agentKey === void 0))
    throw new TypeError("Only a master frame goes without an agent's signature");
  if (unsigned[AGENT_AT] === PERP_POLICY_AGENT) decodePerpLaneFrameV2(unsigned);
  else {
    const kind = unsigned[HEADER_BYTES + BINDING_BYTES];
    if (kind === KIND_BUSINESS || kind === KIND_BUILT) decodePerpLaneBusinessV1(unsigned);
    else if (kind === KIND_ADMIN) decodePerpLaneAdminV1(unsigned);
    else throw new TypeError("Agents sign only business actions and TWAPs");
  }
  return Object.freeze({ ...input });
}
function perpDexLatestListingKeyV1(dexId, baseSymbol) {
  return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("PLG1"), import_buffer19.Buffer.from(perpDexMarketIdV1(dexId, baseSymbol), "hex")]);
}
function perpDexMarketIdV1(dexId, baseSymbol, previous) {
  if (previous) return sha256Bytes(import_buffer19.Buffer.from("PLG1"), fixedHexV1(previous, 32, "previous")).toString("hex");
  return sha256Bytes(
    import_buffer19.Buffer.from("hydoria/perp-dex-market/v1\0", "utf8"),
    unsignedBigEndianV1(requireU64(dexId, "dexId"), 8),
    symbol16(baseSymbol)
  ).toString("hex");
}
function requireU64(value, name) {
  if (typeof value !== "bigint" || value < 0n || value >= 1n << 64n) throw new TypeError(`${name} must be a u64`);
  return value;
}
function requireU128(value, name) {
  if (typeof value !== "bigint" || value <= 0n || value >= 1n << 128n) throw new TypeError(`${name} must be a positive u128`);
  return value;
}
function requireBps(value, name, max = 1e4) {
  if (!Number.isInteger(value) || value < 1 || value > max) throw new TypeError(`${name} must be 1..=${max}`);
  return value;
}
var MAX_PERP_DEX_NAME = 8;
function isPerpDexNameV1(value) {
  return typeof value === "string" && /^[a-z][a-z0-9]{2,4}$/.test(value);
}
function normalizePerpDexNameV1(value) {
  return value.trim().toLowerCase();
}
var OFFICIAL_DEX_NAMES = /* @__PURE__ */ new Set([
  "admin",
  "api",
  "app",
  "btc",
  "core",
  "dex",
  "eth",
  "evm",
  "help",
  "hydo",
  "hydor",
  "info",
  "labs",
  "news",
  "perp",
  "spot",
  "staff",
  "team",
  "test",
  "usdc",
  "usdt",
  "wusd",
  "www"
]);
function isReservedPerpDexNameV1(name) {
  return OFFICIAL_DEX_NAMES.has(name) || name.length > 0 && [...name].every((c) => c === name[0]);
}
function dexName8(value) {
  if (!isPerpDexNameV1(value)) throw new TypeError("Perp dex name is 3..=5 lowercase letters and digits, starting with a letter");
  return import_buffer19.Buffer.concat([import_buffer19.Buffer.from(value, "ascii"), import_buffer19.Buffer.alloc(MAX_PERP_DEX_NAME - value.length)]);
}
function decodePerpDexNameV1(bytes2) {
  const padded = import_buffer19.Buffer.from(bytes2);
  if (padded.length !== MAX_PERP_DEX_NAME) throw new TypeError("Perp dex name is 8 bytes");
  const end = padded.indexOf(0);
  const name = padded.subarray(0, end === -1 ? MAX_PERP_DEX_NAME : end).toString("latin1");
  if (!isPerpDexNameV1(name) || !dexName8(name).equals(padded)) throw new TypeError("Invalid perp dex name");
  return name;
}
function parsePerpMarketNameV1(value) {
  const at = value.indexOf(":");
  const dex = at === -1 ? null : value.slice(0, at).toLowerCase();
  const symbol2 = at === -1 ? value : value.slice(at + 1);
  if (dex !== null && !isPerpDexNameV1(dex)) throw new TypeError("Invalid perp dex name");
  symbol16(symbol2);
  if (symbol2.includes(":")) throw new TypeError("Perp market symbol must not contain ':'");
  return Object.freeze({ dex, symbol: symbol2 });
}
function formatPerpMarketNameV1(dex, symbol2) {
  const name = dex === null ? symbol2 : `${dex}:${symbol2}`;
  parsePerpMarketNameV1(name);
  return name;
}
function symbol16(value) {
  const bytes2 = import_buffer19.Buffer.from(value, "utf8");
  if (bytes2.includes(0) || bytes2.length === 0 || bytes2.length > 16) throw new TypeError("Perp dex symbol must be 1..=16 UTF-8 bytes");
  return import_buffer19.Buffer.concat([bytes2, import_buffer19.Buffer.alloc(16 - bytes2.length)]);
}
function adminCode(action) {
  switch (action.kind) {
    case "set-dex-policy":
      return SET_DEX_POLICY_ACTION;
    case "create-dex":
      return CREATE_DEX_ACTION;
    case "grant-dex-name":
      return GRANT_DEX_NAME_ACTION;
    case "list-market":
      return LIST_MARKET_ACTION;
    case "set-dex-fee-share":
      return SET_DEX_FEE_SHARE_ACTION;
    case "halt-market":
      return HALT_MARKET_ACTION;
    case "renew-market":
      return RENEW_MARKET_ACTION;
    case "set-book-grant":
      return SET_BOOK_GRANT_ACTION;
    case "set-dex-takeover":
      return SET_DEX_TAKEOVER_ACTION;
    case "request-vault-withdrawal":
      return REQUEST_VAULT_WITHDRAWAL_ACTION;
    case "unstake":
      return UNSTAKE_ACTION;
    case "add-dex-stake":
      return ADD_STAKE_ACTION;
    case "list-official-market":
      return LIST_OFFICIAL_MARKET_ACTION;
    case "withdraw-change":
      return WITHDRAW_CHANGE_ACTION;
    case "donate-insurance":
      return DONATE_INSURANCE_ACTION;
    case "set-agent-permissions":
      return SET_AGENT_PERMISSIONS_ACTION;
    case "set-asset-config":
      return SET_ASSET_CONFIG_ACTION;
    case "set-cross-eligible":
      return SET_CROSS_ELIGIBLE_ACTION;
    case "set-market-margin":
      return SET_MARKET_MARGIN_ACTION;
    case "transfer-pool-cash":
      return TRANSFER_POOL_CASH_ACTION;
    case "set-shared-cross":
      return SET_SHARED_CROSS_ACTION;
    case "set-cross-thresholds":
      return SET_CROSS_THRESHOLDS_ACTION;
    case "place-twap":
      return PLACE_TWAP_ACTION;
    case "cancel-twap":
      return CANCEL_TWAP_ACTION;
    case "set-fee-schedule":
      return SET_FEE_SCHEDULE_ACTION;
    case "approve-builder":
      return APPROVE_BUILDER_ACTION;
    case "set-referrer":
      return SET_REFERRER_ACTION;
    case "set-market-oracle":
      return SET_MARKET_ORACLE_ACTION;
    case "set-oracle-feed":
      return SET_ORACLE_FEED_ACTION;
    case "set-validator-oracle-policy":
      return SET_VALIDATOR_ORACLE_POLICY_ACTION;
    case "set-dex-oracle":
      return SET_DEX_ORACLE_ACTION;
    case "set-dex-oracle-updater":
      return SET_DEX_ORACLE_UPDATER_ACTION;
    case "pause-market":
      return PAUSE_MARKET_ACTION;
    case "set-oi-coefficients":
      return SET_OI_POLICY_ACTION;
    case "set-oi-floor":
      return SET_OI_POLICY_ACTION;
    case "set-leverage-limit":
      return SET_LEVERAGE_LIMIT_ACTION;
    case "set-margin-table":
      return SET_MARGIN_TABLE_ACTION;
    case "set-risk-params":
      return SET_RISK_PARAMS_ACTION;
    case "begin-margin-transition":
      return MARGIN_TRANSITION_ACTION;
    case "publish-market-spec":
      return PUBLISH_MARKET_SPEC_ACTION;
    case "publish-market-policy":
      return PUBLISH_MARKET_POLICY_ACTION;
    case "initialize-pool-risk":
      return INITIALIZE_POOL_RISK_ACTION;
    case "create-market":
      return CREATE_MARKET_ACTION;
  }
}
function requireUint(value, name, bits) {
  if (!Number.isInteger(value) || value < 0 || value >= 2 ** bits) throw new TypeError(`${name} must be a u${bits}`);
  return value;
}
function encodeFeed(feed) {
  const id3 = fixedHexV1(feed.id, 32, "feed.id");
  if (id3.every((byte) => byte === 0)) throw new TypeError("feed.id must be nonzero");
  if (!Number.isInteger(feed.expo) || feed.expo < MIN_FEED_EXPO || feed.expo > 0)
    throw new TypeError(`feed.expo must be ${MIN_FEED_EXPO}..=0`);
  const expo = import_buffer19.Buffer.alloc(1);
  expo.writeInt8(feed.expo);
  const limit = requireUint(feed.maxMoveBpsPerMin ?? 0, "feed.maxMoveBpsPerMin", 16);
  if (limit > 1e4) throw new TypeError("feed.maxMoveBpsPerMin must be at most 10000");
  const band = requireUint(feed.bandBps, "feed.bandBps", 16);
  if (band < 1 || band > MAX_FEED_BAND_BPS) throw new TypeError(`feed.bandBps must be 1..=${MAX_FEED_BAND_BPS}`);
  const tail = import_buffer19.Buffer.alloc(4);
  tail.writeUInt16BE(limit);
  tail.writeUInt16BE(band, 2);
  return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("OFD4"), unsignedBigEndianV1(BigInt(requireUint(feed.feed, "feed.feed", 32)), 4), id3, expo, tail]);
}
function encodeValidatorPolicy(policy) {
  const within = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  if (!within(policy.thresholdBps, 5e3, 1e4) || !within(policy.maxAgeMs, 1e3, MAX_QUOTE_WINDOW_MS) || !within(policy.maxLeadMs, 0, MAX_QUOTE_WINDOW_MS) || !within(policy.minIntervalMs, 0, policy.maxAgeMs) || !within(policy.maxConfBps, 1, 1e4) || !within(policy.maxDeviationBps, 1, 9999) || !within(policy.slashDeviationBps, policy.maxDeviationBps + 1, 1e4) || !within(policy.staleMs, policy.maxAgeMs, MAX_STALE_MS) || !within(policy.validMs, Math.max(policy.minIntervalMs, 1), MAX_STALE_MS) || !within(policy.graceMs, 0, MAX_STALE_MS))
    throw new TypeError("Invalid validator oracle policy");
  return import_buffer19.Buffer.concat([
    import_buffer19.Buffer.from("PVP2"),
    unsignedBigEndianV1(BigInt(policy.thresholdBps), 2),
    unsignedBigEndianV1(BigInt(policy.maxAgeMs), 4),
    unsignedBigEndianV1(BigInt(policy.maxLeadMs), 4),
    unsignedBigEndianV1(BigInt(policy.minIntervalMs), 4),
    unsignedBigEndianV1(BigInt(policy.maxConfBps), 2),
    unsignedBigEndianV1(BigInt(policy.maxDeviationBps), 2),
    unsignedBigEndianV1(BigInt(policy.slashDeviationBps), 2),
    unsignedBigEndianV1(BigInt(policy.staleMs), 4),
    unsignedBigEndianV1(BigInt(policy.validMs), 4),
    unsignedBigEndianV1(BigInt(policy.graceMs), 4)
  ]);
}
function encodeDexOracle(dexId, prices) {
  if (requireU64(dexId, "dexId") === 0n) throw new TypeError("User dex id must be nonzero");
  if (prices.length === 0 || prices.length > MAX_DEX_ORACLE_MARKETS)
    throw new TypeError(`A dex oracle update prices 1..=${MAX_DEX_ORACLE_MARKETS} markets`);
  const markets = prices.map((price) => fixedHexV1(price.market, 32, "market"));
  if (markets.some((market3, i) => i > 0 && import_buffer19.Buffer.compare(markets[i - 1], market3) >= 0))
    throw new TypeError("Dex oracle markets must ascend without repeats");
  return import_buffer19.Buffer.concat([
    import_buffer19.Buffer.from("DOR1"),
    unsignedBigEndianV1(dexId, 8),
    import_buffer19.Buffer.from([prices.length]),
    ...prices.map((price, i) => {
      if (price.markPx.length > MAX_DEX_MARK_PRICES) throw new TypeError(`At most ${MAX_DEX_MARK_PRICES} mark prices`);
      return import_buffer19.Buffer.concat([
        markets[i],
        unsignedBigEndianV1(requireU128(price.oraclePx, "oraclePx"), 16),
        import_buffer19.Buffer.from([price.markPx.length]),
        ...price.markPx.map((mark) => unsignedBigEndianV1(requireU128(mark, "markPx"), 16)),
        unsignedBigEndianV1(requireU128(price.externalPx, "externalPx"), 16)
      ]);
    })
  ]);
}
function encodeSchedule(schedule) {
  const tiers = schedule.tiers;
  if (tiers.length === 0 || tiers.length > MAX_FEE_TIERS) throw new TypeError(`Fee schedule needs 1..=${MAX_FEE_TIERS} tiers`);
  tiers.forEach((tier, index) => {
    for (const rate of [tier.takerPpm, tier.makerPpm])
      if (!Number.isInteger(rate) || rate < 0 || rate > 1e6) throw new TypeError("Fee tier rates are 0..=1000000 ppm");
    if (typeof tier.minVolumeAtoms !== "bigint" || tier.minVolumeAtoms < 0n || tier.minVolumeAtoms >= 1n << 128n)
      throw new TypeError("Fee tier volume must be a u128");
    const previous = tiers[index - 1];
    if (previous ? tier.minVolumeAtoms <= previous.minVolumeAtoms || tier.takerPpm > previous.takerPpm || tier.makerPpm > previous.makerPpm : tier.minVolumeAtoms !== 0n)
      throw new TypeError("Fee tiers start at zero volume, rise in volume and never raise a rate");
  });
  for (const bps of [schedule.referrerBps, schedule.refereeBps])
    if (!Number.isInteger(bps) || bps < 0 || bps > MAX_REFERRAL_BPS) throw new TypeError(`Referral shares are 0..=${MAX_REFERRAL_BPS} bps`);
  const rebates = schedule.rebates;
  if (!Array.isArray(rebates) || rebates.length > MAX_REBATE_TIERS) throw new TypeError(`Fee schedule takes 0..=${MAX_REBATE_TIERS} rebate tiers`);
  rebates.forEach((rebate, index) => {
    if (!Number.isInteger(rebate.minShareBps) || rebate.minShareBps < 1 || rebate.minShareBps > 1e4)
      throw new TypeError("Rebate shares are 1..=10000 bps");
    if (!Number.isInteger(rebate.rebatePpm) || rebate.rebatePpm < 1 || rebate.rebatePpm >= 2 ** 32)
      throw new TypeError("Rebates are a positive u32 ppm");
    const previous = rebates[index - 1];
    if (previous && (rebate.minShareBps <= previous.minShareBps || rebate.rebatePpm < previous.rebatePpm))
      throw new TypeError("Rebate tiers rise in share and never lower the rebate");
  });
  const top = rebates[rebates.length - 1];
  const lowest = tiers[tiers.length - 1]?.takerPpm ?? 0;
  if (top && lowest * (1e4 - schedule.referrerBps - schedule.refereeBps) < top.rebatePpm * 1e4)
    throw new TypeError("The top rebate exceeds what the lowest taker rate keeps after referral shares");
  return import_buffer19.Buffer.concat([
    import_buffer19.Buffer.from("PFS2"),
    import_buffer19.Buffer.from([tiers.length]),
    ...tiers.map((tier) => import_buffer19.Buffer.concat([
      unsignedBigEndianV1(tier.minVolumeAtoms, 16),
      unsignedBigEndianV1(BigInt(tier.takerPpm), 4),
      unsignedBigEndianV1(BigInt(tier.makerPpm), 4)
    ])),
    unsignedBigEndianV1(BigInt(schedule.referrerBps), 2),
    unsignedBigEndianV1(BigInt(schedule.refereeBps), 2),
    import_buffer19.Buffer.from([rebates.length]),
    ...rebates.map((rebate) => import_buffer19.Buffer.concat([
      unsignedBigEndianV1(BigInt(rebate.minShareBps), 2),
      unsignedBigEndianV1(BigInt(rebate.rebatePpm), 4)
    ]))
  ]);
}
function encodeOracle(source) {
  if (!Number.isInteger(source.spotMarket) || source.spotMarket < 0 || source.spotMarket > 4294967295)
    throw new TypeError("oracle.spotMarket must be a u32");
  if (!Number.isInteger(source.windowMs) || source.windowMs < 1e3 || source.windowMs > 36e5)
    throw new TypeError("oracle.windowMs must be 1000..=3600000");
  const market3 = fixedHexV1(source.market, 32, "oracle.market");
  const kind = ORACLE_KINDS.indexOf(source.kind);
  if (kind < 0) throw new TypeError("oracle.kind must be spot, validator, dex or book");
  requireUint(source.feed, "oracle.feed", 32);
  requireUint(source.backupStepBps, "oracle.backupStepBps", 16);
  for (const [value, name] of [[source.scale, "scale"], [source.spotImpactQuoteAtoms, "spotImpactQuoteAtoms"], [source.feedScale, "feedScale"]])
    if (typeof value !== "bigint" || value < 0n || value >= 1n << 128n) throw new TypeError(`oracle.${name} must be a u128`);
  const plain = source.kind === "spot" || source.kind === "book";
  if (source.kind === "spot" || source.backupStepBps > 0) {
    if (source.scale <= 0n || source.spotImpactQuoteAtoms <= 0n) throw new TypeError("A Spot-reading oracle needs scale and impact");
  } else if (source.spotMarket !== 0 || source.spotImpactQuoteAtoms !== 0n || source.scale === 0n === (source.kind === "book")) {
    throw new TypeError("An oracle that never reads Spot zeroes its Spot fields; a book oracle's scale is its opening price");
  }
  const unfed = source.feed === 0 && source.feedScale === 0n;
  if (source.kind === "validator" ? source.feedScale <= 0n : source.kind === "dex" ? !unfed && source.feedScale <= 0n : !unfed)
    throw new TypeError("A validator oracle names a feed and its scale, a dex oracle may, a Spot or book oracle does not");
  if (plain ? source.backupStepBps !== 0 : source.backupStepBps > source.stepBps)
    throw new TypeError("A Spot or book oracle has no backup, and a backup moves no faster than stepBps");
  return import_buffer19.Buffer.concat([
    import_buffer19.Buffer.from("POS6"),
    market3,
    import_buffer19.Buffer.from([kind]),
    unsignedBigEndianV1(BigInt(source.spotMarket), 4),
    unsignedBigEndianV1(source.scale, 16),
    unsignedBigEndianV1(source.spotImpactQuoteAtoms, 16),
    unsignedBigEndianV1(BigInt(source.feed), 4),
    unsignedBigEndianV1(source.feedScale, 16),
    unsignedBigEndianV1(BigInt(source.backupStepBps), 2),
    unsignedBigEndianV1(requireU128(source.perpImpactAtoms, "perpImpactAtoms"), 16),
    unsignedBigEndianV1(BigInt(source.windowMs), 4),
    unsignedBigEndianV1(BigInt(requireBps(source.bandBps, "bandBps")), 2),
    unsignedBigEndianV1(BigInt(requireBps(source.stepBps, "stepBps")), 2)
  ]);
}
function encodePolicy(policy) {
  if (policy.templates.length === 0 || policy.templates.length > MAX_TEMPLATES)
    throw new TypeError("Perp dex policy needs 1..=8 templates");
  const templates = policy.templates.map((id3) => fixedHexV1(id3, 32, "template"));
  if (templates.some((id3) => id3.every((byte) => byte === 0))) throw new TypeError("Perp dex template must be nonzero");
  for (let i = 1; i < templates.length; i++) {
    const previous = templates[i - 1], next = templates[i];
    if (!previous || !next || next.compare(previous) <= 0) throw new TypeError("Perp dex templates must be strictly ascending");
  }
  if (policy.maxFeeShareBps < 0 || policy.maxFeeShareBps > MAX_FEE_SHARE_BPS)
    throw new TypeError("Perp dex surcharge cap is 0..=30000 bps");
  if (policy.listingFeeCapAtoms < policy.listingFeeBaseAtoms) throw new TypeError("Perp dex listing fee cap is below its base");
  if (policy.unstakeDelay === 0n) throw new TypeError("unstakeDelay must be a positive u64");
  if (!Number.isInteger(policy.depthBandBps) || policy.depthBandBps < 1 || policy.depthBandBps > 1e4)
    throw new TypeError("Perp dex depth band is 1..=10000 bps");
  const ranges = [policy.makerFeePpm, policy.takerFeePpm].map((range, i) => range.map((v) => requireUint(v, i ? "takerFeePpm" : "makerFeePpm", 32)));
  if (ranges.some(([least, most]) => least > most || most > MAX_MARKET_FEE_PPM) || ranges[0][0] > ranges[1][1])
    throw new RangeError("Perp dex fee ranges must be least <= most <= 10000 ppm, maker floor <= taker ceiling");
  if (policy.vaultMinimums.length > MAX_VAULT_ASSETS) throw new TypeError("Perp dex policy sets at most 4 vault minimums");
  const minimums = policy.vaultMinimums.map(({ asset, minimumAtoms }) => {
    const bytes2 = fixedHexV1(asset, 32, "vault asset");
    if (bytes2.every((byte) => byte === 0)) throw new TypeError("Perp dex vault asset must be nonzero");
    if (typeof minimumAtoms !== "bigint" || minimumAtoms < 0n || minimumAtoms >= 1n << 128n) throw new TypeError("minimumAtoms must be a u128");
    return import_buffer19.Buffer.concat([bytes2, unsignedBigEndianV1(minimumAtoms, 16)]);
  });
  for (let i = 1; i < minimums.length; i++) {
    const previous = minimums[i - 1], next = minimums[i];
    if (!previous || !next || next.subarray(0, 32).compare(previous.subarray(0, 32)) <= 0)
      throw new TypeError("Perp dex vault assets must be strictly ascending");
  }
  return import_buffer19.Buffer.concat([
    import_buffer19.Buffer.from("PDP3"),
    unsignedBigEndianV1(requireU128(policy.stakeAtoms, "stakeAtoms"), 16),
    unsignedBigEndianV1(requireU128(policy.listingFeeBaseAtoms, "listingFeeBaseAtoms"), 16),
    unsignedBigEndianV1(requireU128(policy.listingFeeCapAtoms, "listingFeeCapAtoms"), 16),
    unsignedBigEndianV1(requireU128(policy.maxOiCapAtoms, "maxOiCapAtoms"), 16),
    unsignedBigEndianV1(BigInt(policy.maxFeeShareBps), 2),
    unsignedBigEndianV1(requireU64(policy.unstakeDelay, "unstakeDelay"), 8),
    unsignedBigEndianV1(requireU128(policy.spotDepthAtoms, "spotDepthAtoms"), 16),
    unsignedBigEndianV1(BigInt(policy.depthBandBps), 2),
    ...ranges.flat().map((v) => unsignedBigEndianV1(BigInt(v), 4)),
    import_buffer19.Buffer.from([templates.length]),
    ...templates,
    import_buffer19.Buffer.from([minimums.length]),
    ...minimums
  ]);
}
function adminPayload(action) {
  switch (action.kind) {
    case "publish-market-spec":
      return encodePerpMarketSpecV1(action.spec);
    case "publish-market-policy":
      return encodePerpMarketPolicyPublicationV1(action.publication);
    case "initialize-pool-risk":
      return encodePerpPoolRiskPolicyV1(action.policy);
    case "create-market":
      return encodePerpCreateMarketV5(action.definition);
    case "set-dex-policy":
      return encodePolicy(action.policy);
    case "create-dex":
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("CDX3"), dexName8(action.name), unsignedBigEndianV1(requireU128(action.maxStakeAtoms, "maxStakeAtoms"), 16)]);
    case "grant-dex-name":
      if (!isReservedPerpDexNameV1(action.name)) throw new TypeError("Only a reserved dex name is granted");
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("GDN1"), dexName8(action.name), addressBytes(action.grantee, "grantee")]);
    case "list-market": {
      const dexId = requireU64(action.dexId, "dexId");
      if (dexId === 0n) throw new TypeError("User dex id must be nonzero");
      const symbol2 = symbol16(action.baseSymbol);
      if (action.oracle.market === action.template) throw new TypeError("A user market cannot be its template");
      fixedHexV1(action.oracle.market, 32, "oracle.market", true);
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("LMK2"),
        unsignedBigEndianV1(dexId, 8),
        symbol2,
        fixedHexV1(action.template, 32, "template"),
        unsignedBigEndianV1(requireU128(action.oiCapAtoms, "oiCapAtoms"), 16),
        unsignedBigEndianV1(requireU128(action.maxListingFeeMicros, "maxListingFeeMicros"), 16),
        encodeOracle(action.oracle)
      ]);
    }
    case "set-dex-fee-share":
      if (action.dexId === 0n) throw new TypeError("User dex id must be nonzero");
      if (!Number.isInteger(action.feeShareBps) || action.feeShareBps < 0 || action.feeShareBps > MAX_FEE_SHARE_BPS)
        throw new TypeError("Creator surcharge is 0..=30000 bps");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("DFS2"),
        unsignedBigEndianV1(requireU64(action.dexId, "dexId"), 8),
        unsignedBigEndianV1(BigInt(action.feeShareBps), 2)
      ]);
    case "halt-market":
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("HMK1"), fixedHexV1(action.market, 32, "market")]);
    case "renew-market":
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("PRN1"), fixedHexV1(action.market, 32, "market"), unsignedBigEndianV1(requireU64(action.expectedEnd, "expectedEnd"), 8)]);
    case "set-book-grant":
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("PBG1"), unsignedBigEndianV1(requireU64(action.dexId, "dexId"), 8), import_buffer19.Buffer.from([action.enabled ? 1 : 0])]);
    case "set-dex-takeover": {
      const loss = requireUint(action.maxLossBps, "maxLossBps", 16);
      if (loss > 1e4) throw new RangeError("maxLossBps is at most 10000");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("SHT1"),
        unsignedBigEndianV1(requireU64(action.dexId, "dexId"), 8),
        import_buffer19.Buffer.from([action.off ? 1 : 0]),
        unsignedBigEndianV1(BigInt(loss), 2)
      ]);
    }
    case "request-vault-withdrawal":
      if (action.dexId === 0n) throw new TypeError("User dex id must be nonzero");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("RVW1"),
        unsignedBigEndianV1(requireU64(action.dexId, "dexId"), 8),
        fixedHexV1(action.asset, 32, "asset"),
        // Zero withdraws a pending request.
        unsignedBigEndianV1(action.amount === 0n ? 0n : requireU128(action.amount, "amount"), 16)
      ]);
    case "unstake":
      if (action.dexId === 0n) throw new TypeError("User dex id must be nonzero");
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("USK1"), unsignedBigEndianV1(requireU64(action.dexId, "dexId"), 8)]);
    case "withdraw-change":
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("WCH1"), unsignedBigEndianV1(requireU64(action.height, "height"), 8), fixedHexV1(action.change, 32, "change")]);
    case "list-official-market": {
      const sizes = [action.lotSize, action.minimumOrderLots, action.tickSizeAtoms, action.contractMultiplierAtoms, action.priceScaleAtoms, action.oiCapAtoms];
      if (sizes.some((v) => v === 0n)) throw new TypeError("Official listing sizes, scales and cap must be nonzero");
      if (!/^[A-Z0-9]{1,16}$/.test(action.baseSymbol)) throw new TypeError("Official base symbol takes 1\u201316 uppercase letters or digits");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("LOM1"),
        fixedHexV1(action.template, 32, "template"),
        symbol16(action.baseSymbol),
        unsignedBigEndianV1(requireU64(action.lotSize, "lotSize"), 8),
        unsignedBigEndianV1(requireU64(action.minimumOrderLots, "minimumOrderLots"), 8),
        ...[action.tickSizeAtoms, action.contractMultiplierAtoms, action.priceScaleAtoms, action.oiCapAtoms].map((v) => unsignedBigEndianV1(requireU128(v, "official listing amount"), 16)),
        encodeOracle(action.oracle)
      ]);
    }
    case "add-dex-stake":
      if (action.dexId === 0n || action.amount === 0n) throw new TypeError("Dex id and stake amount must be nonzero");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("ASK1"),
        unsignedBigEndianV1(requireU64(action.dexId, "dexId"), 8),
        unsignedBigEndianV1(requireU128(action.amount, "amount"), 16)
      ]);
    case "donate-insurance": {
      const asset = fixedHexV1(action.asset, 32, "asset");
      if (asset.every((byte) => byte === 0)) throw new TypeError("Donation asset must be nonzero");
      if (requireU128(action.amount, "amount") === 0n) throw new TypeError("Donation amount must be positive");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("DIN1"),
        unsignedBigEndianV1(requireU64(action.dexId, "dexId"), 8),
        asset,
        unsignedBigEndianV1(action.amount, 16)
      ]);
    }
    case "set-agent-permissions":
      return encodeAgentScope(action);
    case "set-asset-config":
      return encodeAssetConfig(action);
    case "set-cross-eligible":
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("MXE2"),
        fixedHexV1(action.market, 32, "market"),
        unsignedBigEndianV1(requireU64(action.generation, "generation"), 8),
        import_buffer19.Buffer.from([riskByte(action.tier, "tier") + 1]),
        encodeReferenceSources(action.sources)
      ]);
    case "set-market-margin":
      if (typeof action.cross !== "boolean") throw new TypeError("Flag must be a boolean");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("MXM1"),
        fixedHexV1(action.market, 32, "market"),
        unsignedBigEndianV1(requireU64(action.generation, "generation"), 8),
        import_buffer19.Buffer.from([action.cross ? 1 : 0])
      ]);
    case "set-shared-cross":
      if (typeof action.enabled !== "boolean") throw new TypeError("enabled must be a boolean");
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("XGC1"), import_buffer19.Buffer.from([action.enabled ? 1 : 0])]);
    case "set-cross-thresholds":
      return encodeThresholds(action.thresholds);
    case "transfer-pool-cash": {
      const asset = fixedHexV1(action.asset, 32, "asset");
      if (asset.every((byte) => byte === 0)) throw new TypeError("Pool asset must be nonzero");
      if (typeof action.into !== "boolean") throw new TypeError("into must be a boolean");
      if (requireU128(action.amount, "amount") === 0n) throw new TypeError("Pool transfer amount must be positive");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("PCT1"),
        asset,
        unsignedBigEndianV1(requireU64(action.dexId, "dexId"), 8),
        import_buffer19.Buffer.from([action.into ? 1 : 0]),
        unsignedBigEndianV1(action.amount, 16)
      ]);
    }
    case "place-twap":
      return encodeTwap(action.twap);
    case "cancel-twap":
      if (requireU64(action.twap, "twap") === 0n) throw new TypeError("TWAP id must be nonzero");
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("TWC1"), unsignedBigEndianV1(action.twap, 8)]);
    case "set-fee-schedule":
      return encodeSchedule(action.schedule);
    case "approve-builder":
      if (!Number.isInteger(action.maxFeePpm) || action.maxFeePpm < 0 || action.maxFeePpm > MAX_BUILDER_FEE_PPM)
        throw new TypeError(`Builder approval is 0..=${MAX_BUILDER_FEE_PPM} ppm`);
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("ABF1"), accountBytes(action.builder, "builder"), unsignedBigEndianV1(BigInt(action.maxFeePpm), 2)]);
    case "set-referrer":
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("SRF1"), accountBytes(action.referrer, "referrer")]);
    case "set-market-oracle":
      return encodeOracle(action.oracle);
    case "set-oracle-feed":
      return encodeFeed(action.feed);
    case "set-validator-oracle-policy":
      return encodeValidatorPolicy(action.policy);
    case "set-dex-oracle":
      return encodeDexOracle(action.dexId, action.prices);
    case "set-dex-oracle-updater":
      if (requireU64(action.dexId, "dexId") === 0n) throw new TypeError("User dex id must be nonzero");
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("DOU1"), unsignedBigEndianV1(action.dexId, 8), accountBytes(action.updater, "updater")]);
    case "pause-market":
      if (typeof action.paused !== "boolean") throw new TypeError("paused must be a boolean");
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("PMP1"), fixedHexV1(action.market, 32, "market"), import_buffer19.Buffer.from([action.paused ? 1 : 0])]);
    case "set-oi-coefficients":
      return import_buffer19.Buffer.concat([import_buffer19.Buffer.from("OIC1"), ...[
        action.officialVolumePct,
        action.officialOiPct,
        action.userVolumePct,
        action.userOiPct
      ].map((pct, i) => unsignedBigEndianV1(BigInt(requireUint(pct, `coefficient ${i}`, 16)), 2))]);
    case "set-oi-floor": {
      const floor = requireU128(action.floorAtoms, "floorAtoms"), ceiling = action.ceilingAtoms;
      if (typeof ceiling !== "bigint" || ceiling < 0n || ceiling >= 1n << 128n) throw new TypeError("ceilingAtoms must be a u128");
      if (ceiling !== 0n && ceiling < floor) throw new TypeError("ceilingAtoms must be 0 or at least floorAtoms");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("OIF1"),
        fixedHexV1(action.market, 32, "market"),
        unsignedBigEndianV1(floor, 16),
        unsignedBigEndianV1(ceiling, 16)
      ]);
    }
    case "set-leverage-limit":
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("MLL1"),
        fixedHexV1(action.market, 32, "market"),
        unsignedBigEndianV1(BigInt(requireUint(action.limit, "limit", 16)), 2)
      ]);
    case "set-margin-table": {
      const revision2 = requireU64(action.revision, "revision");
      const commitment = fixedHexV1(action.commitment, 32, "commitment");
      if (revision2 === 0n || commitment.every((byte) => byte === 0)) throw new RangeError("margin policy reference is unbound");
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("MMT1"),
        fixedHexV1(action.market, 32, "market"),
        unsignedBigEndianV1(revision2, 8),
        commitment
      ]);
    }
    case "set-risk-params":
      return encodePerpRiskParamsV1(action.params);
    case "begin-margin-transition":
      return import_buffer19.Buffer.concat([
        import_buffer19.Buffer.from("MTR1"),
        fixedHexV1(action.market, 32, "market"),
        unsignedBigEndianV1(requireU64(action.height, "height"), 8)
      ]);
  }
}
function readOracle(reader3) {
  const market3 = reader3.take(32).toString("hex");
  const kind = ORACLE_KINDS[reader3.u8()];
  if (!kind) throw new TypeError("Unknown Perp oracle kind");
  const oracle = Object.freeze({
    market: market3,
    kind,
    spotMarket: reader3.u32(),
    scale: reader3.u128(),
    spotImpactQuoteAtoms: reader3.u128(),
    feed: reader3.u32(),
    feedScale: reader3.u128(),
    backupStepBps: reader3.u16(),
    perpImpactAtoms: reader3.u128(),
    windowMs: reader3.u32(),
    bandBps: reader3.u16(),
    stepBps: reader3.u16()
  });
  encodeOracle(oracle);
  return oracle;
}
var PERP_RISK_PARAMS_DEFAULT = Object.freeze({
  vaultRatio: 20,
  creatorVaultRatio: 10,
  officialVaultBps: 100,
  thinVaultLeverage: 10,
  feeUnits: [300n, 1500n],
  depthUnits: [50000n, 200000n],
  deepSharePct: 70,
  streakDays: 3,
  fines: Object.freeze({ outageBps: 10, freeOutages: 3, outageHourBps: 50, insolvencyBps: 50, adlBps: 200, dailyCapBps: 500 }),
  hdp: Object.freeze({
    scopes: 1,
    leverage: 3,
    stressBps: 1667,
    cushionBps: 5e3,
    flowBps: 1e3,
    accountFlowBps: 2500,
    maxLossCapBps: 2e3,
    penaltyByLevel: [300, 200, 100],
    recyclePerBlock: 8,
    withdrawFloorMultiple: 10
  })
});
var HDP_FIELDS = ["leverage", "stressBps", "cushionBps", "flowBps", "accountFlowBps", "maxLossCapBps"];
var FINE_FIELDS = ["outageBps", "freeOutages", "outageHourBps", "insolvencyBps", "adlBps", "dailyCapBps"];
function encodePerpRiskParamsV1(p) {
  for (const [value, name] of [[p.vaultRatio, "vaultRatio"], [p.creatorVaultRatio, "creatorVaultRatio"], [p.officialVaultBps, "officialVaultBps"], [p.thinVaultLeverage, "thinVaultLeverage"]])
    requireUint(value, name, 16);
  for (const value of [p.deepSharePct, p.streakDays]) requireUint(value, "risk params", 8);
  for (const name of FINE_FIELDS) requireUint(p.fines[name], `fines.${name}`, 16);
  const [fee, depth] = [p.feeUnits.map((v) => requireU128(v, "feeUnits")), p.depthUnits.map((v) => requireU128(v, "depthUnits"))];
  const f = p.fines, bps = (v) => v <= 1e4;
  const ok = p.vaultRatio >= 1 && p.vaultRatio <= 100 && p.creatorVaultRatio >= 1 && p.creatorVaultRatio <= p.vaultRatio && p.officialVaultBps >= 1 && p.officialVaultBps <= 1e4 && p.thinVaultLeverage >= 1 && fee.length === 2 && depth.length === 2 && fee[0] > 0n && fee[0] <= fee[1] && depth[0] > 0n && depth[0] <= depth[1] && p.deepSharePct >= 1 && p.deepSharePct <= 100 && p.streakDays >= 1 && p.streakDays <= 30 && [f.outageBps, f.outageHourBps, f.insolvencyBps, f.adlBps].every(bps) && f.freeOutages <= 1e3 && f.dailyCapBps >= 1 && f.dailyCapBps <= 1e4;
  const h = p.hdp;
  for (const name of HDP_FIELDS) requireUint(h[name], `hdp.${name}`, 16);
  for (const v of [...h.penaltyByLevel, h.recyclePerBlock, h.withdrawFloorMultiple]) requireUint(v, "hdp", 16);
  requireUint(h.scopes, "hdp.scopes", 8);
  const hdpOk = h.scopes < 4 && h.leverage >= 1 && h.leverage <= 100 && [h.stressBps, h.cushionBps, h.flowBps, h.accountFlowBps, h.maxLossCapBps, ...h.penaltyByLevel].every(bps) && h.penaltyByLevel.length === 3 && h.recyclePerBlock >= 1 && h.recyclePerBlock <= 8 && h.withdrawFloorMultiple >= 1 && h.withdrawFloorMultiple <= 1e3;
  if (!ok || !hdpOk) throw new RangeError("Perp risk parameters out of bounds");
  return import_buffer19.Buffer.concat([
    import_buffer19.Buffer.from("PRP3"),
    ...[p.vaultRatio, p.creatorVaultRatio, p.officialVaultBps, p.thinVaultLeverage].map((v) => unsignedBigEndianV1(BigInt(v), 2)),
    ...[...fee, ...depth].map((v) => unsignedBigEndianV1(v, 16)),
    import_buffer19.Buffer.from([p.deepSharePct, p.streakDays]),
    ...FINE_FIELDS.map((name) => unsignedBigEndianV1(BigInt(f[name]), 2)),
    import_buffer19.Buffer.from([h.scopes]),
    ...[...HDP_FIELDS.map((name) => h[name]), ...h.penaltyByLevel, h.recyclePerBlock, h.withdrawFloorMultiple].map((v) => unsignedBigEndianV1(BigInt(v), 2))
  ]);
}
function readRiskParams(r) {
  const [vaultRatio, creatorVaultRatio, officialVaultBps, thinVaultLeverage] = [r.u16(), r.u16(), r.u16(), r.u16()];
  const feeUnits = [r.u128(), r.u128()], depthUnits = [r.u128(), r.u128()];
  const [deepSharePct, streakDays] = [r.u8(), r.u8()];
  const fines = Object.freeze(Object.fromEntries(FINE_FIELDS.map((name) => [name, r.u16()])));
  const scopes = r.u8();
  const named2 = Object.fromEntries(HDP_FIELDS.map((name) => [name, r.u16()]));
  const penaltyByLevel = Object.freeze([r.u16(), r.u16(), r.u16()]);
  const hdp = Object.freeze({ scopes, ...named2, penaltyByLevel, recyclePerBlock: r.u16(), withdrawFloorMultiple: r.u16() });
  const params = Object.freeze({ vaultRatio, creatorVaultRatio, officialVaultBps, thinVaultLeverage, feeUnits, depthUnits, deepSharePct, streakDays, fines, hdp });
  encodePerpRiskParamsV1(params);
  return params;
}
function perpRiskParamsKeyV1() {
  return import_buffer19.Buffer.from("PRP3");
}
function decodePerpRiskParamsV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer19.Buffer.from(bytes2));
  if (r.take(4).toString("ascii") !== "PRP3") throw new TypeError("Expected PRP3");
  const params = readRiskParams(r);
  r.finish();
  return params;
}
function perpPendingChangesKeyV1() {
  return import_buffer19.Buffer.from("PNL1");
}
function decodePerpPendingChangesV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer19.Buffer.from(bytes2));
  if (r.take(4).toString("ascii") !== "PNL1") throw new TypeError("Expected PNL1");
  const height = r.u64();
  const changes = Array.from({ length: r.u16() }, () => {
    const state = ["pending", "applied"][r.u8()];
    if (!state) throw new TypeError("Invalid pending change state");
    const height2 = r.u64(), id3 = r.take(32).toString("hex"), code = r.u16(), payload2 = r.take(r.u16());
    return Object.freeze({ state, height: height2, id: id3, action: decodeAdminPayload(code, payload2, { account: NO_ACCOUNT, agent: PERP_POLICY_AGENT, nonce: 0n }) });
  });
  r.finish();
  return Object.freeze({ height, changes: Object.freeze(changes) });
}
function decodePerpDexPolicyV1(bytes2) {
  const action = decodeAdminPayload(SET_DEX_POLICY_ACTION, import_buffer19.Buffer.from(bytes2), { account: NO_ACCOUNT, agent: 0, nonce: 0n });
  if (action.kind !== "set-dex-policy") throw new TypeError("Expected DEX policy");
  return action.policy;
}
function decodeAdminPayload(code, payload2, header2) {
  if (code === PUBLISH_MARKET_SPEC_ACTION) return Object.freeze({ ...header2, kind: "publish-market-spec", spec: decodePerpMarketSpecV1(payload2) });
  if (code === PUBLISH_MARKET_POLICY_ACTION) return Object.freeze({ ...header2, kind: "publish-market-policy", publication: decodePerpMarketPolicyPublicationV1(payload2) });
  if (code === INITIALIZE_POOL_RISK_ACTION) return Object.freeze({ ...header2, kind: "initialize-pool-risk", policy: decodePerpPoolRiskPolicyV1(payload2) });
  if (code === CREATE_MARKET_ACTION) return Object.freeze({ ...header2, kind: "create-market", definition: decodePerpCreateMarketV5(payload2) });
  const reader3 = new ExactNativeReaderV3(payload2);
  const tag = reader3.take(4).toString("ascii");
  if (code === SET_DEX_POLICY_ACTION && tag === "PDP3") {
    const policy = {
      stakeAtoms: reader3.u128(),
      listingFeeBaseAtoms: reader3.u128(),
      listingFeeCapAtoms: reader3.u128(),
      maxOiCapAtoms: reader3.u128(),
      maxFeeShareBps: reader3.u16(),
      unstakeDelay: reader3.u64(),
      spotDepthAtoms: reader3.u128(),
      depthBandBps: reader3.u16(),
      makerFeePpm: [reader3.u32(), reader3.u32()],
      takerFeePpm: [reader3.u32(), reader3.u32()],
      templates: Array.from({ length: reader3.u8() }, () => reader3.take(32).toString("hex")),
      vaultMinimums: Array.from({ length: reader3.u8() }, () => ({ asset: reader3.take(32).toString("hex"), minimumAtoms: reader3.u128() }))
    };
    reader3.finish();
    encodePolicy(policy);
    return Object.freeze({ ...header2, kind: "set-dex-policy", policy });
  }
  if (code === CREATE_DEX_ACTION && tag === "CDX3") {
    const name = decodePerpDexNameV1(reader3.take(MAX_PERP_DEX_NAME));
    const maxStakeAtoms = reader3.u128();
    reader3.finish();
    return Object.freeze({ ...header2, kind: "create-dex", name, maxStakeAtoms });
  }
  if (code === GRANT_DEX_NAME_ACTION && tag === "GDN1") {
    const body = Object.freeze({ ...header2, kind: "grant-dex-name", name: decodePerpDexNameV1(reader3.take(MAX_PERP_DEX_NAME)), grantee: reader3.address() });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === LIST_MARKET_ACTION && tag === "LMK2") {
    const dexId = reader3.u64();
    const symbolBytes = reader3.take(16);
    const end = symbolBytes.indexOf(0);
    const baseSymbol = symbolBytes.subarray(0, end === -1 ? 16 : end).toString("utf8");
    const template = reader3.take(32).toString("hex");
    const oiCapAtoms = reader3.u128();
    const maxListingFeeMicros = reader3.u128();
    if (reader3.take(4).toString("ascii") !== "POS6") throw new TypeError("Expected POS6");
    const oracle = readOracle(reader3);
    reader3.finish();
    if (oracle.market === template) throw new TypeError("A user market cannot be its template");
    fixedHexV1(oracle.market, 32, "oracle.market", true);
    return Object.freeze({ ...header2, kind: "list-market", maxListingFeeMicros, dexId, baseSymbol, template, oiCapAtoms, oracle });
  }
  if (code === SET_DEX_FEE_SHARE_ACTION && tag === "DFS2") {
    const body = Object.freeze({ ...header2, kind: "set-dex-fee-share", dexId: reader3.u64(), feeShareBps: reader3.u16() });
    reader3.finish();
    return body;
  }
  if (code === RENEW_MARKET_ACTION && tag === "PRN1") {
    const market3 = reader3.take(32).toString("hex"), expectedEnd = reader3.u64();
    reader3.finish();
    return Object.freeze({ ...header2, kind: "renew-market", market: market3, expectedEnd });
  }
  if (code === SET_BOOK_GRANT_ACTION && tag === "PBG1") {
    const dexId = reader3.u64(), flag = reader3.u8();
    reader3.finish();
    if (flag > 1) throw new TypeError("Invalid Book permission");
    return Object.freeze({ ...header2, kind: "set-book-grant", dexId, enabled: flag === 1 });
  }
  if (code === SET_DEX_TAKEOVER_ACTION && tag === "SHT1") {
    const dexId = reader3.u64(), flag = reader3.u8(), maxLossBps = reader3.u16();
    if (flag > 1) throw new TypeError("Invalid takeover flag");
    const body = Object.freeze({ ...header2, kind: "set-dex-takeover", dexId, off: flag === 1, maxLossBps });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === REQUEST_VAULT_WITHDRAWAL_ACTION && tag === "RVW1") {
    const body = Object.freeze({
      ...header2,
      kind: "request-vault-withdrawal",
      dexId: reader3.u64(),
      asset: reader3.take(32).toString("hex"),
      amount: reader3.u128()
    });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === HALT_MARKET_ACTION && tag === "HMK1") {
    const body = Object.freeze({ ...header2, kind: "halt-market", market: reader3.take(32).toString("hex") });
    reader3.finish();
    return body;
  }
  if (code === UNSTAKE_ACTION && tag === "USK1") {
    const body = Object.freeze({ ...header2, kind: "unstake", dexId: reader3.u64() });
    reader3.finish();
    return body;
  }
  if (code === WITHDRAW_CHANGE_ACTION && tag === "WCH1") {
    const body = Object.freeze({ ...header2, kind: "withdraw-change", height: reader3.u64(), change: reader3.take(32).toString("hex") });
    reader3.finish();
    return body;
  }
  if (code === LIST_OFFICIAL_MARKET_ACTION && tag === "LOM1") {
    const template = reader3.take(32).toString("hex");
    const symbolBytes = reader3.take(16), end = symbolBytes.indexOf(0);
    const baseSymbol = symbolBytes.subarray(0, end === -1 ? 16 : end).toString("utf8");
    const lotSize = reader3.u64(), minimumOrderLots = reader3.u64();
    const tickSizeAtoms = reader3.u128(), contractMultiplierAtoms = reader3.u128(), priceScaleAtoms = reader3.u128(), oiCapAtoms = reader3.u128();
    if (reader3.take(4).toString("ascii") !== "POS6") throw new TypeError("Expected POS6");
    const oracle = readOracle(reader3);
    reader3.finish();
    const body = Object.freeze({
      ...header2,
      kind: "list-official-market",
      template,
      baseSymbol,
      lotSize,
      minimumOrderLots,
      tickSizeAtoms,
      contractMultiplierAtoms,
      priceScaleAtoms,
      oiCapAtoms,
      oracle
    });
    adminPayload(body);
    return body;
  }
  if (code === ADD_STAKE_ACTION && tag === "ASK1") {
    const body = Object.freeze({ ...header2, kind: "add-dex-stake", dexId: reader3.u64(), amount: reader3.u128() });
    reader3.finish();
    if (body.dexId === 0n || body.amount === 0n) throw new TypeError("Dex id and stake amount must be nonzero");
    return body;
  }
  if (code === DONATE_INSURANCE_ACTION && tag === "DIN1") {
    const body = Object.freeze({
      ...header2,
      kind: "donate-insurance",
      dexId: reader3.u64(),
      asset: reader3.take(32).toString("hex"),
      amount: reader3.u128()
    });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_AGENT_PERMISSIONS_ACTION && tag === "APM4") {
    const slot = reader3.u8();
    const scope = readPerpAgentScopeV4(reader3);
    const body = Object.freeze({ ...header2, kind: "set-agent-permissions", slot, scope });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_ASSET_CONFIG_ACTION && tag === "ACF1") {
    const asset = reader3.take(32).toString("hex"), expectedRevision = reader3.u64();
    const config = readPerpAssetModeV1(reader3);
    const risk = readPerpAssetRiskV1(reader3);
    const body = Object.freeze({ ...header2, kind: "set-asset-config", asset, expectedRevision, mode: config, risk });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_CROSS_ELIGIBLE_ACTION && tag === "MXE2") {
    const market3 = reader3.take(32).toString("hex"), generation = reader3.u64(), tier = reader3.u8();
    if (tier < 1 || tier > 2) throw new TypeError("Unknown tier");
    const sources = readReferenceSources(reader3);
    const body = Object.freeze({
      ...header2,
      kind: "set-cross-eligible",
      market: market3,
      generation,
      tier: tier === 1 ? "reserve" : "cross",
      sources
    });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_MARKET_MARGIN_ACTION && tag === "MXM1") {
    const market3 = reader3.take(32).toString("hex"), generation = reader3.u64(), flag = reader3.u8();
    if (flag > 1) throw new TypeError("Invalid flag");
    const body = Object.freeze({ ...header2, kind: "set-market-margin", market: market3, generation, cross: flag === 1 });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_SHARED_CROSS_ACTION && tag === "XGC1") {
    const flag = reader3.u8();
    if (flag > 1) throw new TypeError("Invalid flag");
    const body = Object.freeze({ ...header2, kind: "set-shared-cross", enabled: flag === 1 });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_CROSS_THRESHOLDS_ACTION && tag === "XCT2") {
    const body = Object.freeze({ ...header2, kind: "set-cross-thresholds", thresholds: readThresholds(reader3) });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === TRANSFER_POOL_CASH_ACTION && tag === "PCT1") {
    const asset = reader3.take(32).toString("hex"), dexId = reader3.u64(), into = reader3.u8(), amount = reader3.u128();
    if (into > 1) throw new TypeError("Invalid flag");
    const body = Object.freeze({ ...header2, kind: "transfer-pool-cash", asset, dexId, into: into === 1, amount });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === PLACE_TWAP_ACTION && tag === "TWP2") {
    const market3 = reader3.take(32).toString("hex");
    const generation = reader3.u64();
    const asset = reader3.take(32).toString("hex");
    const side2 = reader3.u8();
    const reduceOnly = reader3.u8();
    const randomize = reader3.u8();
    if (side2 > 1 || reduceOnly > 1 || randomize > 1) throw new TypeError("Invalid TWAP side, reduce-only or randomize flag");
    const twap = {
      market: market3,
      generation,
      asset,
      side: side2 === 0 ? "buy" : "sell",
      reduceOnly: reduceOnly === 1,
      randomize: randomize === 1,
      totalLots: reader3.u64(),
      slices: reader3.u16(),
      interval: reader3.u64(),
      slippageBps: reader3.u16(),
      maximumFeePpm: reader3.u32(),
      maximumFeeAtoms: reader3.u128()
    };
    reader3.finish();
    encodeTwap(twap);
    return Object.freeze({ ...header2, kind: "place-twap", twap: Object.freeze(twap) });
  }
  if (code === CANCEL_TWAP_ACTION && tag === "TWC1") {
    const body = Object.freeze({ ...header2, kind: "cancel-twap", twap: reader3.u64() });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_FEE_SCHEDULE_ACTION && tag === "PFS2") {
    const tiers = Array.from({ length: reader3.u8() }, () => Object.freeze({ minVolumeAtoms: reader3.u128(), takerPpm: reader3.u32(), makerPpm: reader3.u32() }));
    const referrerBps = reader3.u16(), refereeBps = reader3.u16();
    const rebates = Array.from({ length: reader3.u8() }, () => Object.freeze({ minShareBps: reader3.u16(), rebatePpm: reader3.u32() }));
    const schedule = Object.freeze({ tiers: Object.freeze(tiers), referrerBps, refereeBps, rebates: Object.freeze(rebates) });
    reader3.finish();
    encodeSchedule(schedule);
    return Object.freeze({ ...header2, kind: "set-fee-schedule", schedule });
  }
  if (code === APPROVE_BUILDER_ACTION && tag === "ABF1") {
    const body = Object.freeze({ ...header2, kind: "approve-builder", builder: reader3.account(), maxFeePpm: reader3.u16() });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_REFERRER_ACTION && tag === "SRF1") {
    const body = Object.freeze({ ...header2, kind: "set-referrer", referrer: reader3.account() });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_MARKET_ORACLE_ACTION && tag === "POS6") {
    const oracle = readOracle(reader3);
    reader3.finish();
    return Object.freeze({ ...header2, kind: "set-market-oracle", oracle });
  }
  if (code === SET_ORACLE_FEED_ACTION && tag === "OFD4") {
    const head = { feed: reader3.u32(), id: reader3.take(32).toString("hex"), expo: reader3.take(1).readInt8() };
    const limit = reader3.u16(), fields2 = { ...head, bandBps: reader3.u16() };
    reader3.finish();
    const feed = Object.freeze(limit === 0 ? fields2 : { ...fields2, maxMoveBpsPerMin: limit });
    encodeFeed(feed);
    return Object.freeze({ ...header2, kind: "set-oracle-feed", feed });
  }
  if (code === SET_VALIDATOR_ORACLE_POLICY_ACTION && tag === "PVP2") {
    const policy = Object.freeze({
      thresholdBps: reader3.u16(),
      maxAgeMs: reader3.u32(),
      maxLeadMs: reader3.u32(),
      minIntervalMs: reader3.u32(),
      maxConfBps: reader3.u16(),
      maxDeviationBps: reader3.u16(),
      slashDeviationBps: reader3.u16(),
      staleMs: reader3.u32(),
      validMs: reader3.u32(),
      graceMs: reader3.u32()
    });
    reader3.finish();
    encodeValidatorPolicy(policy);
    return Object.freeze({ ...header2, kind: "set-validator-oracle-policy", policy });
  }
  if (code === SET_DEX_ORACLE_ACTION && tag === "DOR1") {
    const dexId = reader3.u64();
    const prices = Object.freeze(Array.from({ length: reader3.u8() }, () => {
      const market3 = reader3.take(32).toString("hex"), oraclePx = reader3.u128();
      const marks = reader3.u8();
      if (marks > MAX_DEX_MARK_PRICES) throw new TypeError(`At most ${MAX_DEX_MARK_PRICES} mark prices`);
      const markPx = Object.freeze(Array.from({ length: marks }, () => reader3.u128()));
      return Object.freeze({ market: market3, oraclePx, markPx, externalPx: reader3.u128() });
    }));
    reader3.finish();
    encodeDexOracle(dexId, prices);
    return Object.freeze({ ...header2, kind: "set-dex-oracle", dexId, prices });
  }
  if (code === SET_DEX_ORACLE_UPDATER_ACTION && tag === "DOU1") {
    const body = Object.freeze({ ...header2, kind: "set-dex-oracle-updater", dexId: reader3.u64(), updater: reader3.account() });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === PAUSE_MARKET_ACTION && tag === "PMP1") {
    const market3 = reader3.take(32).toString("hex"), paused = reader3.u8();
    reader3.finish();
    if (paused > 1) throw new TypeError("Invalid pause flag");
    return Object.freeze({ ...header2, kind: "pause-market", market: market3, paused: paused === 1 });
  }
  if (code === SET_OI_POLICY_ACTION && tag === "OIC1") {
    const body = Object.freeze({
      ...header2,
      kind: "set-oi-coefficients",
      officialVolumePct: reader3.u16(),
      officialOiPct: reader3.u16(),
      userVolumePct: reader3.u16(),
      userOiPct: reader3.u16()
    });
    reader3.finish();
    return body;
  }
  if (code === SET_OI_POLICY_ACTION && tag === "OIF1") {
    const body = Object.freeze({
      ...header2,
      kind: "set-oi-floor",
      market: reader3.take(32).toString("hex"),
      floorAtoms: reader3.u128(),
      ceilingAtoms: reader3.u128()
    });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_MARGIN_TABLE_ACTION && tag === "MMT1") {
    const body = Object.freeze({
      ...header2,
      kind: "set-margin-table",
      market: reader3.take(32).toString("hex"),
      revision: reader3.u64(),
      commitment: reader3.take(32).toString("hex")
    });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === MARGIN_TRANSITION_ACTION && tag === "MTR1") {
    const body = Object.freeze({
      ...header2,
      kind: "begin-margin-transition",
      market: reader3.take(32).toString("hex"),
      height: reader3.u64()
    });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_RISK_PARAMS_ACTION && tag === "PRP3") {
    const body = Object.freeze({ ...header2, kind: "set-risk-params", params: readRiskParams(reader3) });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  if (code === SET_LEVERAGE_LIMIT_ACTION && tag === "MLL1") {
    const body = Object.freeze({
      ...header2,
      kind: "set-leverage-limit",
      market: reader3.take(32).toString("hex"),
      limit: reader3.u16()
    });
    reader3.finish();
    adminPayload(body);
    return body;
  }
  throw new TypeError("Unsupported Perp admin payload");
}

// src/products/perp-result.ts
var import_buffer20 = __toESM(require_buffer(), 1);
var PERP_ACTION_REJECTIONS_V1 = /* @__PURE__ */ new Map([
  [1, { name: "malformed", description: "the action bytes do not decode" }],
  [2, { name: "account_mismatch", description: "the action names another account than its signer" }],
  [3, { name: "agent_forbidden", description: "the agent may not sign this action" }],
  [4, { name: "stale_nonce", description: "the nonce is used or outside the window" }],
  [5, { name: "insufficient_balance", description: "insufficient available balance for the transfer" }],
  [6, { name: "invalid", description: "a parameter or the state it applies to does not admit the request" }],
  [7, { name: "invalid_transfer", description: "Native takes only HYDO" }],
  [8, { name: "application_paused", description: "Perp is paused; only cancels run" }],
  [9, { name: "builder_not_approved", description: "the account has not approved this builder at this rate" }],
  [10, { name: "unauthorized", description: "the account may not take this action" }],
  [11, { name: "already_published", description: "what the action would publish or set is already in place" }],
  [12, { name: "missing", description: "what the action names does not exist" }],
  [13, { name: "not_effective", description: "what the action names is not in effect" }],
  [14, { name: "result_capacity", description: "the action's record exceeds what one request may produce" }],
  [15, { name: "state_access", description: "Perp state the action needs could not be read or written" }]
]);
var PERP_LEG_REJECTIONS_V3 = /* @__PURE__ */ new Map([
  [256, { name: "gas_exhausted", description: "request gas budget exhausted" }],
  [257, { name: "order_missing", description: "order missing" }],
  [258, { name: "order_owner_mismatch", description: "order owner mismatch" }],
  [259, { name: "order_revision_mismatch", description: "order revision mismatch" }],
  [274, { name: "margin_revision_mismatch", description: "margin revision mismatch" }],
  [288, { name: "protection_policy_unavailable", description: "order protection policy unavailable" }],
  [289, { name: "protection_revision_mismatch", description: "order protection revision mismatch" }],
  [290, { name: "protection_invalid_deadline", description: "order protection deadline outside allowed window" }],
  [291, { name: "protection_counter_exhausted", description: "order protection counter exhausted" }],
  [292, { name: "protection_ready_capacity", description: "lapsed protection still has orders to cancel; retry next block" }],
  [313, { name: "order_match_rejected", description: "order matching rejected" }],
  [317, { name: "order_reduce_only_market", description: "market only reduces now; reduce-only orders, or post-only orders that open when taken" }],
  [320, { name: "order_price_unavailable", description: "market has no mark price yet" }],
  [323, { name: "order_self_trade_mode_0", description: "self-trade mode 0 is not supported; mode 2 cancels the resting order" }],
  [324, { name: "order_self_trade_mode_1", description: "self-trade mode 1 is not supported; mode 2 cancels the resting order" }],
  [326, { name: "order_asset_mismatch", description: "order collateral asset is not the market's" }],
  [329, { name: "market_skipped", description: "market skipped at this height; funding or risk is not ready" }],
  [336, { name: "deposit_scope_unavailable", description: "market or margin scope unavailable" }],
  [337, { name: "deposit_scope_ambiguous", description: "margin scope selection incomplete or ambiguous" }],
  [338, { name: "deposit_asset_mismatch", description: "collateral asset mismatch" }],
  [339, { name: "deposit_insufficient_available", description: "insufficient available collateral" }],
  [340, { name: "order_market_unavailable", description: "order market or price unavailable" }],
  [341, { name: "order_restricted", description: "order risk increase restricted" }],
  [342, { name: "order_parameter_bounds", description: "order parameters exceed economic bounds" }],
  [343, { name: "order_risk_rejected", description: "order margin or collateral insufficient" }],
  [344, { name: "order_no_reducible_position", description: "no valid reducible position" }],
  [345, { name: "order_fee_limit", description: "order fee limit exceeded" }],
  [346, { name: "order_protection_expired", description: "order protection or lifetime expired" }],
  [347, { name: "order_capacity", description: "account resting order capacity exceeded" }],
  [348, { name: "order_post_only_would_take", description: "post-only order would take liquidity" }],
  [349, { name: "order_fok_not_filled", description: "fill-or-kill order not fully fillable" }],
  [350, { name: "order_match_limit", description: "order matching capacity reached" }],
  [351, { name: "order_modify_incompatible", description: "replacement incompatible with current order" }],
  [352, { name: "withdrawal_margin_limit", description: "withdrawal exceeds available margin" }],
  [353, { name: "withdrawal_price_unavailable", description: "withdrawal price unavailable" }],
  [354, { name: "withdrawal_restricted", description: "withdrawal restricted by liquidation" }],
  [355, { name: "leverage_margin_limit", description: "leverage change requires more margin" }],
  [356, { name: "leverage_price_unavailable", description: "leverage price unavailable" }],
  [357, { name: "leverage_restricted", description: "leverage exceeds policy or liquidation restriction" }],
  [360, { name: "market_outflow_restricted", description: "market cash outflow paused: insolvency or missing valuation" }],
  [361, { name: "order_leverage_required", description: "set market leverage before placing the first order" }],
  [362, { name: "admission_dropped", description: "leg discarded by ordered admission" }],
  [363, { name: "order_cloid_in_use", description: "client order ID names another resting order in this market" }],
  [364, { name: "order_price_band", description: "order price more than 80% away from the mark" }],
  [365, { name: "order_price_limit", description: "market at its price limit; no order takes to open that way" }],
  [366, { name: "order_index_catching_up", description: "margin holds at the mark but not at the quote the index is catching up with" }],
  [367, { name: "market_backlog", description: "exits in this market wait their turn; takers only reduce until they are served" }],
  [514, { name: "condition_unavailable", description: "condition not available to this account" }],
  [515, { name: "condition_revision_mismatch", description: "condition revision mismatch" }],
  [516, { name: "condition_terminal", description: "condition already terminal; check any generated order separately" }],
  [517, { name: "condition_scope_unavailable", description: "condition scope unavailable" }],
  [518, { name: "condition_position_changed", description: "condition position incarnation changed" }],
  [519, { name: "condition_capacity", description: "position holds 8 conditions or account 128" }],
  [520, { name: "condition_already_triggered", description: "condition already triggered; close directly" }],
  [521, { name: "condition_no_position", description: "condition requires a position" }],
  [522, { name: "condition_price_tick", description: "condition execution price off tick" }],
  [523, { name: "condition_lifetime", description: "condition lifetime outside bounds" }],
  [524, { name: "condition_asset", description: "condition collateral asset mismatch" }],
  [525, { name: "condition_quantity_lot", description: "condition fixed quantity off lot" }],
  [526, { name: "condition_direction", description: "condition side must exit the position" }],
  [527, { name: "condition_price_unavailable", description: "condition price observation unavailable" }],
  [528, { name: "condition_parameter_bounds", description: "condition parameters exceed bounds" }],
  [529, { name: "condition_fee_unavailable", description: "condition fee policy unavailable" }],
  [530, { name: "condition_kind_mismatch", description: "condition trigger kind cannot change" }]
]);
var PERP_REJECT_AT_LEG = 32768;
function named(table, code) {
  const entry = table.get(code);
  return Object.freeze({ code, name: entry?.name ?? null, description: entry?.description ?? null });
}
function perpLegRejectionV3(code) {
  return named(PERP_LEG_REJECTIONS_V3, code);
}
function perpActionRejectionV1(code) {
  if (!Number.isInteger(code) || code < 0 || code > 65535) throw new TypeError("Invalid Perp rejection code");
  if ((code & PERP_REJECT_AT_LEG) === 0) return Object.freeze({ rejection: named(PERP_ACTION_REJECTIONS_V1, code) });
  return Object.freeze({ rejection: named(PERP_ACTION_REJECTIONS_V1, code & 255), leg: code >> 8 & 127 });
}
var NUR5_HEADER = import_buffer20.Buffer.from("843f36b2b881ab3a0100", "hex");
var OUTCOMES = ["applied", "rejected", "rolled_back", "not_executed"];
var FILL_BYTES = 296;
function blob(r) {
  return r.take(r.u32());
}
function optional(r) {
  const present2 = r.u8();
  if (present2 > 1) throw new TypeError("Invalid Perp record flag");
  return present2 === 1 ? blob(r) : null;
}
function bucket(r) {
  const tag = r.u8();
  if (tag === 0) r.take(20);
  else if (tag === 1) r.take(32);
  else if (tag === 4) r.take(48);
  else throw new TypeError("Invalid Perp ledger bucket");
}
function legs(frame) {
  const r = new ExactNativeReaderV3(frame);
  if (!r.take(10).equals(NUR5_HEADER) || r.take(4).toString("ascii") !== "NUR5") throw new TypeError("Expected a NUR5 result");
  r.u16();
  if (r.u32() !== frame.length - 20) throw new TypeError("Invalid NUR5 length");
  r.take(32 + 20 + 32 + 8);
  if (r.u8() !== 3) throw new TypeError("Expected a module result");
  r.u8();
  r.u16();
  r.u16();
  const count2 = r.u8();
  const out = Array.from({ length: count2 }, () => {
    const legId = r.take(32).toString("hex");
    r.take(47);
    const ordinal = r.u8();
    const tag = r.u8();
    const outcome = OUTCOMES[tag];
    if (outcome === void 0) throw new TypeError("Invalid leg outcome");
    return { ordinal, legId, outcome, code: tag === 1 ? r.u16() : void 0 };
  });
  r.finish();
  return out;
}
function fills(receipt) {
  const r = new ExactNativeReaderV3(receipt);
  r.take(4);
  const out = Array.from({ length: r.u32() }, () => {
    const fill = new ExactNativeReaderV3(r.take(FILL_BYTES));
    const id3 = fill.take(32).toString("hex");
    fill.take(32 + 8);
    const priceAtoms = fill.u128();
    fill.take(20 + 20);
    const lots = fill.u64();
    const makerOrder = fill.take(32).toString("hex");
    const takerOrder = fill.take(32).toString("hex");
    fill.u128();
    const feeAtoms = fill.u128();
    return { takerOrder, value: Object.freeze({ fill: id3, makerOrder, priceAtoms, lots, feeAtoms }) };
  });
  r.take(32 * r.u32());
  r.finish();
  if (out.some((f) => f.takerOrder !== out[0].takerOrder)) throw new TypeError("Fills of several taker orders");
  return { takerOrder: out[0]?.takerOrder, fills: Object.freeze(out.map((f) => f.value)) };
}
function placedOrder(write, legId) {
  const row = write.value;
  if (row === null || row.subarray(0, 4).toString("ascii") !== "PDOA") return null;
  const origin = row[65];
  const length = origin === 0 ? 32 : origin === 2 ? 36 : 60;
  if (origin === 1 || row.subarray(66, 98).toString("hex") !== legId) return null;
  const authority = row[66 + length] === 2 ? 10 : 1;
  return row.readBigUInt64BE(66 + length + authority + 150);
}
function placement(writes, legId) {
  const receipt = writes.find((w) => w.key.subarray(0, 4).toString("ascii") === "PFR3" && w.value !== null);
  if (receipt === void 0) return {};
  const { takerOrder, fills: made } = fills(receipt.value);
  let order2 = takerOrder;
  let restingLots = 0n;
  for (const write of writes) {
    if (write.key.length !== 36 || write.key.subarray(0, 4).toString("ascii") !== "POD2") continue;
    const remaining = placedOrder(write, legId);
    if (remaining === null) continue;
    order2 = write.key.subarray(4).toString("hex");
    restingLots = remaining;
  }
  const filledLots = made.reduce((sum, f) => sum + f.lots, 0n);
  const notional = made.reduce((sum, f) => sum + f.priceAtoms * f.lots, 0n);
  return {
    ...order2 === void 0 ? {} : { order: order2 },
    fills: made,
    filledLots,
    restingLots,
    ...filledLots > 0n ? { averagePriceAtoms: notional / filledLots } : {},
    feeAtoms: made.reduce((sum, f) => sum + f.feeAtoms, 0n)
  };
}
function decodePerpAppliedV1(effects) {
  if (effects.length === 0) return Object.freeze([]);
  const r = new ExactNativeReaderV3(import_buffer20.Buffer.from(effects));
  if (r.take(4).toString("ascii") !== "PUR3") throw new TypeError("Expected a PUR3 record");
  const results = legs(blob(r));
  const applied = /* @__PURE__ */ new Map();
  for (let n = r.u8(); n > 0; n--) {
    const ordinal = r.u8();
    const writes = Array.from({ length: r.u32() }, () => ({ key: blob(r), value: optional(r) }));
    for (let n2 = r.u32(); n2 > 0; n2--) {
      r.take(32);
      bucket(r);
      bucket(r);
      r.take(16);
    }
    optional(r);
    applied.set(ordinal, writes);
  }
  r.finish();
  return Object.freeze(results.map((leg) => {
    const base = { ordinal: leg.ordinal, legId: leg.legId, outcome: leg.outcome };
    if (leg.code !== void 0) return Object.freeze({ ...base, rejection: perpLegRejectionV3(leg.code) });
    const writes = applied.get(leg.ordinal);
    if (leg.outcome !== "applied" || writes === void 0) return Object.freeze(base);
    return Object.freeze({ ...base, ...placement(writes, leg.legId) });
  }));
}
function decodePerpActionResultV1(status) {
  if (status.state !== "executed") throw new TypeError(`Perp action is ${status.state}, not executed`);
  if (status.rejected !== void 0) return Object.freeze({ outcome: "rejected", ...perpActionRejectionV1(status.rejected) });
  if (status.applied === void 0 || !/^([0-9a-f]{2})*$/.test(status.applied)) throw new TypeError("Executed status without effects");
  const applied = import_buffer20.Buffer.from(status.applied, "hex");
  if (applied.length === 16) return Object.freeze({ outcome: "applied", legs: Object.freeze([]), evmFeeAtoms: BigInt(`0x${status.applied}`) });
  return Object.freeze({ outcome: "applied", legs: decodePerpAppliedV1(applied) });
}

// src/gateway/lanes.ts
var MAX_NATIVE_LANE_ACTION_BYTES_V3 = MAX_LANE_ACTION_BYTES_V1 + 1952 + 2 * 3309;
var MAX_NATIVE_QUORUM_FRAME_BYTES = 1024 + 2 * MAX_MULTISIG_MEMBERS_V1 * (1 + KEY_SCHEMES_V1.mldsa65.publicKeyBytes + KEY_SCHEMES_V1.mldsa65.signatureBytes);
function nativeLaneSizeAllowed(bytes2) {
  if (bytes2.length <= MAX_NATIVE_LANE_ACTION_BYTES_V3) return true;
  if (bytes2.length > MAX_NATIVE_QUORUM_FRAME_BYTES) return false;
  try {
    const frame = import_buffer21.Buffer.from(bytes2);
    const { body, proof } = inspectSignedNativeIntentV2(
      frame.toString("hex"),
      MAX_NATIVE_QUORUM_FRAME_BYTES
    );
    if (body.kind !== "kernel-control" || body.controlKind === NATIVE_CONTROL_KINDS_V2.applicationCall)
      return false;
    return body.controlKind === NATIVE_CONTROL_KINDS_V2.setMultisig && body.controlVersion === 2 || frame.readUInt32BE(20) <= MAX_NATIVE_LANE_ACTION_BYTES_V3 && proof.kind === "multisig";
  } catch {
    return false;
  }
}
var LaneGatewayErrorV3 = class extends Error {
  constructor(httpStatus, code, retryAfterMs, status = null) {
    super(`Lane gateway refused (${httpStatus} ${code})`);
    this.httpStatus = httpStatus;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    this.status = status;
  }
  httpStatus;
  code;
  retryAfterMs;
  status;
  /**
   * Rate limits and backpressure clear by themselves; a validator that is
   * not authoring stays so, and the action belongs at another gateway.
   */
  get retryable() {
    return this.httpStatus === 429 || this.httpStatus === 503 && this.code !== "not_authoring";
  }
};
var STATES = [
  "pending",
  "accepted",
  "certified",
  "ordered",
  "executed",
  "expired"
];
var RANK = {
  pending: 0,
  accepted: 1,
  certified: 2,
  ordered: 3,
  executed: 4,
  expired: 4
};
function laneActionIdV3(signed) {
  return sha256Bytes(signed).toString("hex");
}
function isTerminalLaneStatusV3(status) {
  return status.state === "executed" || status.state === "expired";
}
function parseStatus(value) {
  const raw = value;
  if (raw === null || typeof raw !== "object" || !STATES.includes(raw.state))
    throw new TypeError("Invalid lane action status");
  const out = { state: raw.state };
  for (const [key, type] of [
    ["batch", "string"],
    ["index", "number"],
    ["height", "number"],
    ["applied", "string"],
    ["rejected", "number"]
  ]) {
    if (raw[key] === void 0) continue;
    if (typeof raw[key] !== type) throw new TypeError(`Invalid lane action status ${key}`);
    out[key] = raw[key];
  }
  return Object.freeze(out);
}
function retryAfter(value) {
  return value !== null && /^[0-9]{1,9}$/.test(value) ? Number(value) * 1e3 : null;
}
function hex322(value, label) {
  const text = value.startsWith("0x") ? value.slice(2) : value;
  if (!/^[0-9a-f]{64}$/.test(text))
    throw new TypeError(`${label} must be 32 bytes of lowercase hex`);
  return text;
}
var LaneGatewayClientV3 = class {
  base;
  fetchImpl;
  maximumResponseBytes;
  constructor(options) {
    const url = new URL(options.baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:")
      throw new TypeError("Lane gateway URL must be HTTP(S)");
    this.base = url.origin;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.maximumResponseBytes = options.maximumResponseBytes ?? 64 * 1024;
  }
  async call(path, init, signal) {
    const response = await this.fetchImpl(`${this.base}${path}`, {
      ...init,
      redirect: "error",
      signal: signal ?? null
    });
    const text = await response.text();
    if (text.length > this.maximumResponseBytes)
      throw new TypeError("Lane gateway response too large");
    const body = text === "" ? {} : JSON.parse(text);
    if (!response.ok) {
      throw new LaneGatewayErrorV3(
        response.status,
        typeof body.error === "string" ? body.error : "unknown",
        retryAfter(response.headers.get("retry-after")),
        body.status ? parseStatus(body.status) : null
      );
    }
    return body;
  }
  /**
   * Submits the exact signed envelope. The gateway answers once its batch
   * seals (HTTP 202). With `waitExecuted` it answers once the action
   * executed or expired (HTTP 200), or after about two seconds, or at once
   * when too many submissions are already waiting, with the status so far
   * (HTTP 202). An agent frame's `id` comes with its submission
   * (`requestId`); any other request's is the SHA-256 of its bytes.
   */
  async submit(lane, signed, signal, waitExecuted = false, expectedId) {
    const bound = lane === "evm" ? 65536 : lane === "native" ? MAX_NATIVE_QUORUM_FRAME_BYTES : MAX_LANE_ACTION_BYTES_V1;
    if (signed.length < 2 || signed.length > bound || lane === "native" && !nativeLaneSizeAllowed(signed))
      throw new TypeError("Signed lane action size out of bounds");
    if (expectedId === void 0 && (lane === "spot" || lane === "perp") && signed[signed.length - 1] !== 0)
      throw new TypeError("An agent frame's id names its key: submit its submission");
    const body = await this.call(
      `/v3/lanes/${lane}/actions${waitExecuted ? "?wait=executed" : ""}`,
      {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: import_buffer21.Buffer.from(signed)
      },
      signal
    );
    const id3 = hex322(String(body.id), "action id");
    if (id3 !== (expectedId ?? laneActionIdV3(signed)))
      throw new TypeError("Gateway returned a different action id");
    return Object.freeze({ id: id3, status: parseStatus(body.status) });
  }
  /** Submits a Spot action signed with `signNativeSpotActionV3`. */
  async submitSpot(submission, signal) {
    const exact = inspectNativeSpotSubmissionV3(submission);
    return this.submit(
      "spot",
      import_buffer21.Buffer.from(exact.canonicalTransaction, "hex"),
      signal,
      false,
      exact.requestId
    );
  }
  /** Submits a Perp lane action : an agent frame from `signPerpLaneBusinessV1` or a master frame from `assemblePerpLanePolicyV2`. */
  async submitPerp(submission, signal) {
    const exact = inspectPerpLaneSubmissionV1(submission);
    return this.submit(
      "perp",
      import_buffer21.Buffer.from(exact.canonicalTransaction, "hex"),
      signal,
      false,
      exact.requestId
    );
  }
  /** Submits a Native control assembled by `assembleSignedNativeIntentV2`. */
  async submitNative(submission, signal) {
    const exact = inspectNativeSignedRequestV3(
      submission.canonicalFrame,
      MAX_NATIVE_QUORUM_FRAME_BYTES
    );
    if (exact.requestId !== submission.requestId)
      throw new TypeError("Native submission requestId does not match its frame");
    return this.submit("native", import_buffer21.Buffer.from(exact.canonicalFrame, "hex"), signal);
  }
  /** Submits an EVM request of `prepareNativeAaEvmRequestV1`, assembled by `assembleSignedNativeIntentV2`. */
  async submitEvm(submission, signal) {
    const exact = inspectNativeSignedRequestV3(submission.canonicalFrame, 65535);
    if (exact.requestId !== submission.requestId)
      throw new TypeError("EVM submission requestId does not match its frame");
    return this.submit(
      "evm",
      import_buffer21.Buffer.concat([import_buffer21.Buffer.from([125]), import_buffer21.Buffer.from(exact.canonicalFrame, "hex")]),
      signal
    );
  }
  async status(id3, signal) {
    const body = await this.call(
      `/v3/actions/${hex322(id3, "action id")}`,
      { method: "GET" },
      signal
    );
    return parseStatus(body.status);
  }
  /**
   * Polls until the action reaches `until` (or a terminal state) and returns
   * that status. An `expired` action never executes and may be resubmitted.
   * Polls back off from `intervalMs` to a second. Only the gateway that took
   * the action knows it, so `unknown_action` and rate limits are waited out
   * until `timeoutMs`.
   */
  async waitFor(id3, options = {}) {
    const until = RANK[options.until ?? "executed"];
    const deadline = Date.now() + (options.timeoutMs ?? 3e4);
    let interval = options.intervalMs ?? 100;
    while (true) {
      let state = "unknown";
      let pause = interval;
      try {
        const status = await this.status(id3, options.signal);
        if (RANK[status.state] >= until || isTerminalLaneStatusV3(status)) return status;
        state = status.state;
      } catch (error) {
        if (!(error instanceof LaneGatewayErrorV3)) throw error;
        if (error.httpStatus === 429) pause = Math.max(pause, error.retryAfterMs ?? 0);
        else if (error.code !== "unknown_action") throw error;
      }
      if (Date.now() >= deadline) throw new Error(`Lane action ${id3} still ${state}`);
      await new Promise((resolve) => setTimeout(resolve, pause));
      options.signal?.throwIfAborted();
      interval = Math.min(2 * interval, 1e3);
    }
  }
  /**
   * Submits, asking the gateway to wait for execution, and if the reply is
   * not yet terminal polls until it is. Resubmitting the same bytes after a
   * lost reply follows the action already accepted.
   */
  async submitAndWait(lane, signed, options = {}) {
    let submitted;
    try {
      submitted = await this.submit(lane, signed, options.signal, true, options.id);
    } catch (error) {
      if (!(error instanceof LaneGatewayErrorV3) || error.code !== "duplicate") throw error;
      submitted = Object.freeze({
        id: options.id ?? laneActionIdV3(signed),
        status: error.status ?? Object.freeze({ state: "pending" })
      });
    }
    if (isTerminalLaneStatusV3(submitted.status)) return submitted;
    const status = await this.waitFor(submitted.id, options);
    return Object.freeze({ id: submitted.id, status });
  }
  /**
   * Submits a Perp lane action and returns its terminal status with the
   * decoded outcome; `result` is `null` when the action expired unexecuted.
   */
  async submitPerpAndWait(submission, options = {}) {
    const exact = inspectPerpLaneSubmissionV1(submission);
    const done = await this.submitAndWait("perp", import_buffer21.Buffer.from(exact.canonicalTransaction, "hex"), {
      ...options,
      id: exact.requestId
    });
    const result = done.status.state === "executed" ? decodePerpActionResultV1(done.status) : null;
    return Object.freeze({ ...done, result });
  }
  /**
   * The domain every action on this chain is signed under, from the committed
   * `NIR4` rules; it must name the chain this gateway serves. Wallets also
   * check its EVM chain ID against their selected network.
   */
  async signingDomain(signal) {
    const [{ chainDomain, protocolDomain }, { value }] = await Promise.all([
      this.domains(signal),
      this.read("native", NATIVE_INTENT_RULES_KEY_V2, signal)
    ]);
    if (value === null) throw new TypeError("The chain publishes no Native intent rules");
    const rules = decodeNativeIntentRulesV2(value);
    if (rules.chainDomain !== chainDomain || rules.protocolDomain !== protocolDomain)
      throw new TypeError("The rules name another chain");
    return rules.domain;
  }
  /** Public signing domains; callers must compare both with their configured network. */
  async domains(signal) {
    const body = await this.call("/v3/domains", { method: "GET" }, signal);
    return Object.freeze({
      chainDomain: hex322(String(body.chain_domain), "chain_domain"),
      protocolDomain: hex322(String(body.protocol_domain), "protocol_domain")
    });
  }
  /** Published executed state: height and block time of the latest snapshot. */
  async head(signal) {
    const body = await this.call("/v3/state", { method: "GET" }, signal);
    return Object.freeze({ height: Number(body.height), timeMs: Number(body.time_ms) });
  }
  async balance(domain, account, asset, signal) {
    const path = `/v3/state/${domain}/balance/${accountBytes(account).toString("hex")}/${hex322(asset, "asset")}`;
    const body = await this.call(path, { method: "GET" }, signal);
    return Object.freeze({ height: Number(body.height), amount: BigInt(String(body.amount)) });
  }
  /** Domain-defined keyed read; `null` when the key is absent. */
  async read(domain, key, signal) {
    const body = await this.call(
      `/v3/state/${domain}/read/${import_buffer21.Buffer.from(key).toString("hex")}`,
      { method: "GET" },
      signal
    );
    return Object.freeze({
      height: Number(body.height),
      value: typeof body.value === "string" ? import_buffer21.Buffer.from(body.value, "hex") : null
    });
  }
  /**
   * One PoS stake of `validator`: `owner`'s delegation `position`, or with
   * the all-zero position the operator's own stake. `null` when there is none.
   */
  async posStake(validator, owner, position, signal) {
    const path = `/v3/pos/stake/${hex322(validator, "validator")}/${accountBytes(owner).toString("hex")}/${hex322(position, "position")}`;
    let body;
    try {
      body = await this.call(path, { method: "GET" }, signal);
    } catch (error) {
      if (error instanceof LaneGatewayErrorV3 && error.code === "unknown_stake") return null;
      throw error;
    }
    return Object.freeze({
      height: Number(body.height),
      shares: BigInt(String(body.shares)),
      pendingAtoms: BigInt(String(body.pending_atoms)),
      valueAtoms: BigInt(String(body.value_atoms)),
      unbondingAtoms: BigInt(String(body.unbonding_atoms)),
      unbondReadyMs: Number(body.unbond_ready_ms),
      jailedUntilMs: body.jailed_until_ms === null ? null : Number(body.jailed_until_ms),
      jailReason: body.jail_reason === null ? null : jailReason(String(body.jail_reason))
    });
  }
};
function jailReason(reason) {
  if (reason !== "downtime" && reason !== "labs" && reason !== "oracle")
    throw new TypeError(`Unknown jail reason ${reason}`);
  return reason;
}

// src/products/ledger.ts
var import_buffer22 = __toESM(require_buffer(), 1);
function prepareNativeLedgerRequestV3(input) {
  const c = input.control;
  if (input.fundsDomain !== "native") throw new TypeError("Invalid Ledger source funds domain");
  if (c.amount <= 0n) throw new TypeError("Ledger amount must be positive atoms");
  const amount = unsignedBigEndianV1(c.amount, 16);
  let kind;
  let version = 3;
  let payload2;
  switch (c.kind) {
    case "hydo_domain_transfer":
      kind = NATIVE_CONTROL_KINDS_V2.hydoDomainTransfer;
      if (c.to === "evm") {
        if (!("destination" in c)) throw new TypeError("EVM delivery requires a destination address");
        version = 4;
        payload2 = import_buffer22.Buffer.concat([import_buffer22.Buffer.from("HDT4"), accountBytes(c.destination, "destination"), amount]);
        break;
      }
      if (c.to !== "spot" && c.to !== "perp") throw new TypeError("HYDO transfer must leave Native for Spot, Perp or EVM");
      payload2 = import_buffer22.Buffer.concat([import_buffer22.Buffer.from("HDT3"), import_buffer22.Buffer.from([3, c.to === "spot" ? 1 : 2]), amount]);
      break;
    case "ledger_transfer":
      if (parseAddress(c.recipient, "recipient") === parseAddress(input.account)) throw new TypeError("A Ledger transfer pays another account");
      if (!("nativeAsset" in input)) throw new TypeError("Missing committed Native asset identity");
      const native = fixedHexV1(input.nativeAsset, 32, "nativeAsset", true);
      if (!fixedHexV1(c.assetId, 32, "assetId", true).equals(native)) {
        throw new TypeError("Native funds admit HYDO only");
      }
      kind = NATIVE_CONTROL_KINDS_V2.ledgerTransfer;
      payload2 = import_buffer22.Buffer.concat([
        import_buffer22.Buffer.from("GLT4"),
        fixedHexV1(c.assetId, 32, "assetId", true),
        accountBytes(c.recipient, "recipient"),
        amount,
        import_buffer22.Buffer.from([3])
      ]);
      break;
    case "fund_pos_reward_reserve":
      kind = NATIVE_CONTROL_KINDS_V2.fundPosRewardReserve;
      payload2 = import_buffer22.Buffer.concat([import_buffer22.Buffer.from("FPR3"), import_buffer22.Buffer.from([3]), amount]);
      break;
    default:
      throw new TypeError("Unsupported Ledger control");
  }
  const agent = input.signer !== void 0 && parseAddress(input.signer) !== accountOwnerV1(input.account, input.subAccount);
  if (agent && !(c.kind === "hydo_domain_transfer" && c.to !== "evm")) {
    throw new TypeError("An agent signs only HYDO moving from Native into Spot or Perp");
  }
  return prepareNativeIntentV2(input, encodeNativeKernelControlBodyV2({
    kind,
    version,
    expectedRevision: input.ledgerRevision,
    payload: payload2,
    ...input.preconditions === void 0 ? {} : { preconditions: input.preconditions }
  }));
}

// src/products/pos.ts
var import_buffer23 = __toESM(require_buffer(), 1);
function encodeNativeOracleKeyV1(validator, key) {
  const head = [import_buffer23.Buffer.from("OKY2"), fixedHexV1(validator, 32, "validator", true)];
  return import_buffer23.Buffer.concat(key === null ? [...head, import_buffer23.Buffer.from([0])] : [...head, import_buffer23.Buffer.from([1]), encodeSchemeKeyV1(key, "key")]);
}
var AVAILABILITY_POSSESSION_DOMAIN = import_buffer23.Buffer.from("hydoria/availability-key/possession/v2\0");
var AVAILABILITY_BINDING_DOMAIN = import_buffer23.Buffer.from("hydoria/availability-key/binding/v2\0");
function availabilityKeyPossessionBytesV1(chainDomain, protocolDomain, validator, key) {
  return import_buffer23.Buffer.concat([
    AVAILABILITY_POSSESSION_DOMAIN,
    fixedHexV1(chainDomain, 32, "chainDomain"),
    fixedHexV1(protocolDomain, 32, "protocolDomain"),
    fixedHexV1(validator, 32, "validator", true),
    encodeSchemeKeyV1(key, "key")
  ]);
}
function availabilityKeyBindingBytesV1(chainDomain, protocolDomain, validator, key) {
  return import_buffer23.Buffer.concat([
    AVAILABILITY_BINDING_DOMAIN,
    fixedHexV1(chainDomain, 32, "chainDomain"),
    fixedHexV1(protocolDomain, 32, "protocolDomain"),
    fixedHexV1(validator, 32, "validator", true),
    encodeSchemeKeyV1(key, "key")
  ]);
}
function encodeNativeAvailabilityKeyV1(validator, key) {
  const head = [import_buffer23.Buffer.from("AKY2"), fixedHexV1(validator, 32, "validator", true)];
  if (key === null) return import_buffer23.Buffer.concat([...head, import_buffer23.Buffer.from([0])]);
  return import_buffer23.Buffer.concat([
    ...head,
    import_buffer23.Buffer.from([1]),
    encodeSchemeKeyV1(key.key, "key"),
    encodeSchemeSignatureV1(key.possession, "possession"),
    encodeSchemeSignatureV1(key.binding, "binding")
  ]);
}
var CONSENSUS_POSSESSION_DOMAIN = import_buffer23.Buffer.from("hydoria/consensus-key/possession/v1\0");
function consensusKeyPossessionBytesV1(chainDomain, protocolDomain, validator, key) {
  return import_buffer23.Buffer.concat([
    CONSENSUS_POSSESSION_DOMAIN,
    fixedHexV1(chainDomain, 32, "chainDomain"),
    fixedHexV1(protocolDomain, 32, "protocolDomain"),
    fixedHexV1(validator, 32, "validator", true),
    encodeSchemeKeyV1(key, "key")
  ]);
}
function encodeNativeConsensusKeyV1(validator, key) {
  const head = [import_buffer23.Buffer.from("CKY1"), fixedHexV1(validator, 32, "validator", true)];
  if (key === null) return import_buffer23.Buffer.concat([...head, import_buffer23.Buffer.from([0])]);
  return import_buffer23.Buffer.concat([...head, import_buffer23.Buffer.from([1]), encodeSchemeKeyV1(key.key, "key"), encodeSchemeSignatureV1(key.possession, "possession")]);
}
function prepareNativePosRequestV3(input) {
  if (input.fundsDomain !== "native") throw new TypeError("PoS requires Native funds");
  const validator = fixedHexV1(input.validator, 32, "validator", true);
  const c = input.control;
  const parts = [import_buffer23.Buffer.from("NPC3"), import_buffer23.Buffer.from([3]), validator];
  let version = 3;
  let amount;
  if ("amount" in c) {
    if (c.amount <= 0n) throw new TypeError("PoS amount must be positive atoms");
    amount = unsignedBigEndianV1(c.amount, 16);
  }
  const position = "position" in c ? fixedHexV1(c.position, 32, "position", true) : void 0;
  switch (c.kind) {
    case "register_validator":
      parts.push(import_buffer23.Buffer.from([1]), encodeSchemeKeyV1(c.consensusKey, "consensusKey"), fixedHexV1(c.nodeProfileCommitment, 32, "nodeProfileCommitment", true), amount);
      break;
    case "bond":
      parts.push(import_buffer23.Buffer.from([2]), amount);
      break;
    case "readiness":
      parts.push(import_buffer23.Buffer.from([3]), fixedHexV1(c.nodeProfileCommitment, 32, "nodeProfileCommitment", true));
      break;
    case "unbond":
      parts.push(import_buffer23.Buffer.from([4]), amount);
      break;
    case "withdraw_unbonded":
      parts.push(import_buffer23.Buffer.from([5]));
      break;
    case "delegate":
      parts.push(import_buffer23.Buffer.from([6]), position, amount);
      break;
    case "undelegate":
      parts.push(import_buffer23.Buffer.from([7]), position, amount);
      break;
    case "withdraw_delegation":
      parts.push(import_buffer23.Buffer.from([8]), position);
      break;
    case "redelegate":
      if (c.targetValidator === input.validator) throw new TypeError("Redelegation needs a different validator");
      parts.push(import_buffer23.Buffer.from([9]), position, fixedHexV1(c.targetValidator, 32, "targetValidator", true));
      break;
    case "unjail":
      parts.push(import_buffer23.Buffer.from([10]));
      break;
    case "begin_exit":
      parts.push(import_buffer23.Buffer.from([11]));
      break;
    case "set_commission":
      if (c.basisPoints < 0n || c.basisPoints > 1500n) throw new TypeError("Commission exceeds wire bounds");
      parts.push(import_buffer23.Buffer.from([12]), unsignedBigEndianV1(c.basisPoints, 2));
      break;
    case "duplicate_vote_evidence": {
      if (c.height <= 0n || c.values.length !== 2 || c.signatures.length !== 2) throw new TypeError("Invalid duplicate-vote evidence");
      const values = c.values.map((v) => fixedHexV1(v, 32, "value"));
      if (import_buffer23.Buffer.compare(values[0], values[1]) >= 0) throw new TypeError("Evidence values must be distinct and ordered");
      version = 4;
      parts.splice(
        0,
        parts.length,
        import_buffer23.Buffer.from("DVE2"),
        validator,
        unsignedBigEndianV1(c.height, 8),
        unsignedBigEndianV1(c.round, 4),
        values[0],
        encodeSchemeSignatureV1(c.signatures[0], "signature"),
        values[1],
        encodeSchemeSignatureV1(c.signatures[1], "signature")
      );
      break;
    }
    case "dex_slash_vote":
      if (c.dexId <= 0n) throw new TypeError("Dex id must be positive");
      version = 5;
      parts.splice(0, parts.length, import_buffer23.Buffer.from("DSV1"), validator, unsignedBigEndianV1(c.dexId, 8));
      break;
    case "set_oracle_key":
      version = 6;
      parts.splice(0, parts.length, encodeNativeOracleKeyV1(input.validator, c.key));
      break;
    case "set_availability_key":
      version = 7;
      parts.splice(0, parts.length, encodeNativeAvailabilityKeyV1(input.validator, c.key));
      break;
    case "set_consensus_key":
      version = 8;
      parts.splice(0, parts.length, encodeNativeConsensusKeyV1(input.validator, c.key));
      break;
    default:
      throw new TypeError("Unsupported PoS control");
  }
  return prepareNativeControlV2(input, {
    kind: NATIVE_CONTROL_KINDS_V2.posControl,
    version,
    expectedRevision: input.posRevision,
    payload: import_buffer23.Buffer.concat(parts)
  });
}
function prepareSetValidatorJailRequestV1(input) {
  const until = input.untilMs ?? 0n;
  if (input.rolesRevision <= 0n || input.untilMs !== null && until <= 0n)
    throw new TypeError("Invalid validator jail revision or term");
  const payload2 = import_buffer23.Buffer.concat([
    import_buffer23.Buffer.from("VJL1"),
    unsignedBigEndianV1(input.rolesRevision, 8),
    fixedHexV1(input.validator, 32, "validator", true),
    import_buffer23.Buffer.from([input.untilMs === null ? 0 : 1]),
    unsignedBigEndianV1(until, 8)
  ]);
  return prepareNativeControlV2(input, { kind: NATIVE_CONTROL_KINDS_V2.governanceControl, version: 12, payload: payload2 });
}
function prepareSetCommitteeTargetSizeRequestV1(input) {
  const target = (value, minimum) => Number.isInteger(value) && value >= minimum && value <= 1024;
  if (input.rolesRevision <= 0n || input.labsMultisigRevision <= 0n || !target(input.oldTarget, 3) || !target(input.newTarget, 4) || input.oldTarget === input.newTarget || input.effectiveValidatorEpoch <= 0n)
    throw new TypeError("Invalid committee target change");
  const sizes = import_buffer23.Buffer.alloc(4);
  sizes.writeUInt16BE(input.oldTarget, 0);
  sizes.writeUInt16BE(input.newTarget, 2);
  const payload2 = import_buffer23.Buffer.concat([
    import_buffer23.Buffer.from("GKT1"),
    sizes,
    unsignedBigEndianV1(input.effectiveValidatorEpoch, 8),
    fixedHexV1(input.validatedCapacityEvidenceHash, 32, "validatedCapacityEvidenceHash", true),
    unsignedBigEndianV1(input.rolesRevision, 8),
    unsignedBigEndianV1(input.labsMultisigRevision, 8)
  ]);
  return prepareNativeControlV2(input, { kind: NATIVE_CONTROL_KINDS_V2.governanceControl, version: 7, payload: payload2 });
}

// src/products/pos-reads.ts
var import_buffer24 = __toESM(require_buffer(), 1);
var POS_VALIDATORS_PAGE_MAX_V1 = 64;
var POS_VALIDATOR_ENTRY_BYTES_V1 = 327;
var POS_STATUSES = ["candidate", "standby", "active", "bond_deficient", "jailed", "tombstoned", "exiting"];
var POS_JAIL_REASONS = ["downtime", "labs", "oracle"];
var POS_ZERO32 = "00".repeat(32);
function posReadAnswer(valueHex, prefix) {
  if (typeof valueHex !== "string" || !/^(?:[0-9a-fA-F]{2})*$/.test(valueHex)) throw new TypeError("Expected hex without prefix");
  const bytes2 = import_buffer24.Buffer.from(valueHex, "hex");
  if (bytes2.length < 4 || bytes2.subarray(0, 4).toString("latin1") !== prefix) throw new TypeError(`Expected a ${prefix} read`);
  return bytes2;
}
var posU64 = (b, at) => b.readBigUInt64BE(at);
var posU128 = (b, at) => b.readBigUInt64BE(at) << 64n | b.readBigUInt64BE(at + 8);
var posHex = (b, at, length) => b.subarray(at, at + length).toString("hex");
var posSchemeName = (byte) => Object.keys(KEY_SCHEMES_V1).find((name) => KEY_SCHEMES_V1[name].byte === byte);
function decodePosEntry(b) {
  if (b.length !== POS_VALIDATOR_ENTRY_BYTES_V1) throw new TypeError("Invalid validator entry length");
  const flags = b[119];
  const has = (bit) => (flags & 1 << bit) !== 0;
  const scheme = (at) => {
    const name = posSchemeName(b[at]);
    if (name === void 0) throw new TypeError("Unknown key scheme");
    return name;
  };
  const status = POS_STATUSES[b[84] - 1];
  if (status === void 0) throw new TypeError("Unknown validator status");
  let jail = null;
  if (has(1)) {
    const reason = POS_JAIL_REASONS[b[138] - 1];
    if (reason === void 0) throw new TypeError("Unknown jail reason");
    jail = { untilMs: posU64(b, 130), reason };
  }
  return {
    validator: posHex(b, 0, 32),
    consensusKeyId: posHex(b, 32, 32),
    consensusKeyScheme: scheme(293),
    nextConsensusKey: has(7) ? { keyId: posHex(b, 294, 32), scheme: scheme(326) } : null,
    controller: addressFromBytes(b.subarray(64, 84)),
    status,
    selfBondAtoms: posU128(b, 85),
    delegatedAtoms: posU128(b, 101),
    commissionBps: b.readUInt16BE(117),
    pendingCommission: has(0) ? { bps: b.readUInt16BE(120), effectiveEpoch: posU64(b, 122) } : null,
    jail,
    readinessStreak: b.readUInt16BE(139),
    lastReadyEpoch: has(2) ? posU64(b, 141) : null,
    profile: posHex(b, 149, 32),
    availabilityKeyId: has(3) ? posHex(b, 181, 32) : null,
    activeAvailabilityKeyId: has(4) ? posHex(b, 213, 32) : null,
    oracleKeyId: has(5) ? posHex(b, 245, 32) : null,
    inCommittee: has(6),
    votingPower: posU64(b, 277),
    posRevision: posU64(b, 285)
  };
}
function posValidatorsReadKeyV1(after, limit = POS_VALIDATORS_PAGE_MAX_V1) {
  if (!Number.isInteger(limit) || limit < 1 || limit > POS_VALIDATORS_PAGE_MAX_V1) throw new TypeError("Page limit must be 1..=64");
  const page = import_buffer24.Buffer.alloc(2);
  page.writeUInt16BE(limit);
  return import_buffer24.Buffer.concat([import_buffer24.Buffer.from("PVL1"), fixedHexV1(after ?? POS_ZERO32, 32, "after"), page]).toString("hex");
}
function decodePosValidatorsReadV1(valueHex) {
  const b = posReadAnswer(valueHex, "PVL1");
  if (b.length < 39) throw new TypeError("Truncated validators page");
  const more = b[4];
  const count2 = b.readUInt16BE(37);
  if (more > 1 || count2 > POS_VALIDATORS_PAGE_MAX_V1 || b.length !== 39 + count2 * POS_VALIDATOR_ENTRY_BYTES_V1)
    throw new TypeError("Invalid validators page");
  const validators = [];
  for (let at = 39; at < b.length; at += POS_VALIDATOR_ENTRY_BYTES_V1)
    validators.push(decodePosEntry(b.subarray(at, at + POS_VALIDATOR_ENTRY_BYTES_V1)));
  const next = posHex(b, 5, 32);
  if (more === 1 ? count2 === 0 || validators[count2 - 1].validator !== next : next !== POS_ZERO32)
    throw new TypeError("Invalid validators page cursor");
  return { validators, next: more === 1 ? next : null };
}
function posValidatorReadKeyV1(validator) {
  return import_buffer24.Buffer.concat([import_buffer24.Buffer.from("PVD1"), fixedHexV1(validator, 32, "validator", true)]).toString("hex");
}
function decodePosValidatorReadV1(valueHex) {
  return decodePosEntry(posReadAnswer(valueHex, "PVD1").subarray(4));
}
function posEpochReadKeyV1() {
  return import_buffer24.Buffer.from("PEP1").toString("hex");
}
function decodePosEpochReadV1(valueHex) {
  const b = posReadAnswer(valueHex, "PEP1");
  if (b.length < 119) throw new TypeError("Truncated epoch read");
  const count2 = b.readUInt16BE(117);
  const pending = b[38];
  if (pending > 1 || b.length !== 119 + 72 * count2) throw new TypeError("Invalid epoch read");
  const committee = [];
  for (let at = 119; at < b.length; at += 72)
    committee.push({ validator: posHex(b, at, 32), consensusKeyId: posHex(b, at + 32, 32), votingPower: posU64(b, at + 64) });
  return {
    height: posU64(b, 4),
    epoch: posU64(b, 12),
    epochBlocks: posU64(b, 20),
    nextBoundaryHeight: posU64(b, 28),
    committee,
    targetSize: b.readUInt16BE(36),
    pendingTargetSize: pending === 1 ? { newTarget: b.readUInt16BE(39), effectiveEpoch: posU64(b, 41) } : null,
    minimumSelfBondAtoms: posU128(b, 49),
    requiredReadinessEpochs: b.readUInt16BE(65),
    unbondingMs: posU64(b, 67),
    requiredProfile: posHex(b, 75, 32),
    maxCandidates: b.readUInt16BE(107),
    rewardEpochBlocks: posU64(b, 109)
  };
}
function posRevisionReadKeyV1(account) {
  return import_buffer24.Buffer.concat([import_buffer24.Buffer.from("PRV1"), accountBytes(account)]).toString("hex");
}
function decodePosRevisionReadV1(valueHex) {
  const b = posReadAnswer(valueHex, "PRV1");
  if (b.length !== 12) throw new TypeError("Invalid PoS revision read");
  return posU64(b, 4);
}
async function readPosNative(client, keyHex, signal) {
  const { height, value: answer } = await client.read("native", import_buffer24.Buffer.from(keyHex, "hex"), signal);
  return { height, valueHex: answer === null ? null : import_buffer24.Buffer.from(answer).toString("hex") };
}
async function readPosValidatorsV1(client, after, limit, signal) {
  const { height, valueHex } = await readPosNative(client, posValidatorsReadKeyV1(after, limit), signal);
  return { height, page: valueHex === null ? null : decodePosValidatorsReadV1(valueHex) };
}
async function readPosValidatorV1(client, validator, signal) {
  const { height, valueHex } = await readPosNative(client, posValidatorReadKeyV1(validator), signal);
  return { height, validator: valueHex === null ? null : decodePosValidatorReadV1(valueHex) };
}
async function readPosEpochV1(client, signal) {
  const { height, valueHex } = await readPosNative(client, posEpochReadKeyV1(), signal);
  return { height, epoch: valueHex === null ? null : decodePosEpochReadV1(valueHex) };
}
function validatorKeyReadKeyV1(keyId) {
  return import_buffer24.Buffer.concat([import_buffer24.Buffer.from("CVK1"), fixedHexV1(keyId, 32, "keyId", true)]).toString("hex");
}
function decodeValidatorKeyReadV1(valueHex, keyId) {
  const key = decodeSchemeKeyV1(import_buffer24.Buffer.from(valueHex, "hex"), "validator key");
  if (schemeKeyIdV1(key) !== keyId.toLowerCase()) throw new TypeError("The node answered another key than the id names");
  return key;
}
async function readValidatorKeyV1(client, keyId, signal) {
  const { height, valueHex } = await readPosNative(client, validatorKeyReadKeyV1(keyId), signal);
  return { height, key: valueHex === null ? null : decodeValidatorKeyReadV1(valueHex, keyId) };
}
async function readPosRevisionV1(client, account, signal) {
  const { height, valueHex } = await readPosNative(client, posRevisionReadKeyV1(account), signal);
  return { height, revision: valueHex === null ? null : decodePosRevisionReadV1(valueHex) };
}

// src/products/module-control.ts
var import_buffer25 = __toESM(require_buffer(), 1);
function prepareNativeModuleControlRequestV1(input) {
  const c = input.control;
  if (![3, 6, 200].includes(c.module) || c.rolesRevision <= 0n || c.modeRevision <= 0n)
    throw new TypeError("Invalid module control identity or revision");
  const fields2 = import_buffer25.Buffer.concat([unsignedBigEndianV1(BigInt(c.module), 2), unsignedBigEndianV1(c.rolesRevision, 8), unsignedBigEndianV1(c.modeRevision, 8)]);
  let payload2;
  let version;
  switch (c.kind) {
    case "pause":
      if (c.untilHeight <= 0n) throw new TypeError("Zero pause deadline");
      version = 8;
      payload2 = import_buffer25.Buffer.concat([import_buffer25.Buffer.from("AMP1"), fields2, unsignedBigEndianV1(c.untilHeight, 8), fixedHexV1(c.reason, 32, "reason", true)]);
      break;
    case "schedule_resume":
      if (c.governanceGeneration <= 0n || c.activationHeight <= 0n) throw new TypeError("Invalid resume generation or height");
      version = 9;
      payload2 = import_buffer25.Buffer.concat([import_buffer25.Buffer.from("AMU1"), import_buffer25.Buffer.from([1]), fields2, unsignedBigEndianV1(c.governanceGeneration, 2), unsignedBigEndianV1(c.activationHeight, 8)]);
      break;
    case "cancel_resume":
      version = 9;
      payload2 = import_buffer25.Buffer.concat([import_buffer25.Buffer.from("AMU1"), import_buffer25.Buffer.from([2]), fields2, fixedHexV1(c.request, 32, "request", true)]);
      break;
    default:
      throw new TypeError("Unknown module control");
  }
  return prepareNativeControlV2(input, { kind: NATIVE_CONTROL_KINDS_V2.governanceControl, version, payload: payload2 });
}

// src/products/chain-governance.ts
var import_buffer26 = __toESM(require_buffer(), 1);
var PROTECTED_ROLES_V3 = [
  "LabsGovernance",
  "EmergencyCouncil",
  "LegacyGenesisTreasury",
  "SpotRevenue",
  "FoundationRecipient",
  "CommunityTreasury",
  "LabsRevenue",
  "PerpRevenue",
  "XRevenue"
];
function roleCode(role) {
  const code = PROTECTED_ROLES_V3.indexOf(role) + 1;
  if (code === 0) throw new TypeError("Unknown protected role");
  return code;
}
function roleOf(code) {
  const role = PROTECTED_ROLES_V3[code - 1];
  if (role === void 0) throw new TypeError("Unknown protected role");
  return role;
}
var PROTECTED_ROLES_KEY_V3 = import_buffer26.Buffer.from("CHR1NAR4");
function decodeProtectedRolesV3(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer26.Buffer.from(bytes2));
  if (!r.take(4).equals(import_buffer26.Buffer.from("NAR4"))) throw new TypeError("Invalid NAR4 roles");
  const chainDomain = r.take(32).toString("hex"), protocolDomain = r.take(32).toString("hex");
  const revision2 = r.u64(), effectiveHeight = r.u64(), rewardEpochBlocks = r.u64(), timelockEpochs = r.u16();
  const count2 = r.u8();
  if (count2 < 1 || count2 > PROTECTED_ROLES_V3.length || !revision2 || !effectiveHeight || !rewardEpochBlocks || !timelockEpochs || /^0+$/.test(chainDomain) || /^0+$/.test(protocolDomain))
    throw new TypeError("Invalid NAR4 roles");
  const accounts = {};
  let previous = 0;
  for (let i = 0; i < count2; i++) {
    const code = r.u8();
    if (code <= previous) throw new TypeError("NAR4 roles out of order");
    previous = code;
    const account = r.account();
    if (Object.values(accounts).includes(account)) throw new TypeError("NAR4 names an account twice");
    accounts[roleOf(code)] = account;
  }
  r.finish();
  if (accounts.LabsGovernance === void 0) throw new TypeError("NAR4 has no LabsGovernance");
  return Object.freeze({
    chainDomain,
    protocolDomain,
    revision: revision2,
    effectiveHeight,
    rewardEpochBlocks,
    timelockEpochs,
    accounts: Object.freeze(accounts)
  });
}
function protectedRoleOfV3(roles, account) {
  const wanted = account.toLowerCase();
  return PROTECTED_ROLES_V3.find((role) => roles.accounts[role] === wanted);
}
function encodeProtectedRoleControlV3(rolesRevision, c) {
  if (rolesRevision <= 0n) throw new TypeError("Zero roles revision");
  const head = (kind) => import_buffer26.Buffer.concat([
    import_buffer26.Buffer.from("NGC3"),
    import_buffer26.Buffer.from([kind, roleCode(c.role)]),
    unsignedBigEndianV1(rolesRevision, 8),
    unsignedBigEndianV1(c.slotRevision, 8)
  ]);
  switch (c.kind) {
    case "schedule":
      return import_buffer26.Buffer.concat([head(1), encodeMultisigV1(c.policy)]);
    case "cancel":
      return import_buffer26.Buffer.concat([head(2), fixedHexV1(c.requestId, 32, "requestId", true)]);
    case "recover":
      if (c.targetPolicyRevision <= 0n) throw new TypeError("Zero target policy revision");
      return import_buffer26.Buffer.concat([head(3), unsignedBigEndianV1(c.targetPolicyRevision, 8), encodeMultisigV1(c.policy)]);
    default:
      throw new TypeError("Unsupported protected role control");
  }
}
function prepareProtectedRoleRequestV3(input) {
  return prepareNativeControlV2(input, {
    kind: NATIVE_CONTROL_KINDS_V2.governanceControl,
    version: 2,
    payload: encodeProtectedRoleControlV3(input.rolesRevision, input.control)
  });
}
function protectedRoleSlotKeyV3(role) {
  return import_buffer26.Buffer.concat([import_buffer26.Buffer.from("NGS3"), import_buffer26.Buffer.from([roleCode(role)])]);
}
function decodeProtectedRoleSlotV3(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer26.Buffer.from(bytes2));
  if (!r.take(4).equals(import_buffer26.Buffer.from("NGS3"))) throw new TypeError("Invalid NGS3 slot");
  const revision2 = r.u64(), lastRequest = r.take(32).toString("hex"), lastHeight = r.u64();
  const outcome = r.u8(), policyRevision = r.u64();
  if (!revision2 || /^0+$/.test(lastRequest) || !lastHeight || !policyRevision || outcome < 1 || outcome > 6)
    throw new TypeError("Invalid NGS3 slot");
  let scheduled = null;
  let recovery = null;
  if (outcome === 1) {
    const accepted = r.u64(), activation = r.u64();
    r.take(r.u32());
    scheduled = { accepted, activation };
  } else if (outcome === 6) {
    const rolesRevision = r.u64(), proposer = roleOf(r.u8()), seconderCode = r.u8();
    const proposed = r.u64(), activation = r.u64();
    const decoded = decodeMultisigV1(r.bytes, r.offset);
    r.offset = decoded.next;
    const policy = decoded.multisig;
    recovery = { rolesRevision, proposer, seconder: seconderCode === 0 ? null : roleOf(seconderCode), proposed, activation, policy };
  }
  r.finish();
  return { revision: revision2, lastRequest, lastHeight, outcome, policyRevision, scheduled, recovery };
}
var TREASURY_ROLES_V1 = ["LegacyGenesisTreasury", "CommunityTreasury"];
var TREASURY_PENDING_LIMIT_V1 = 16;
function treasuryCode(role) {
  if (!TREASURY_ROLES_V1.includes(role)) throw new TypeError("Not a treasury role");
  return roleCode(role);
}
function encodeTreasuryTransferV1(rolesRevision, c) {
  if (rolesRevision <= 0n) throw new TypeError("Zero roles revision");
  const head = (op) => import_buffer26.Buffer.concat([
    import_buffer26.Buffer.from("NTT1"),
    unsignedBigEndianV1(rolesRevision, 8),
    import_buffer26.Buffer.from([op, treasuryCode(c.treasury)])
  ]);
  switch (c.kind) {
    case "schedule": {
      const recipient = accountBytes(c.recipient, "recipient");
      if (c.amount <= 0n) throw new TypeError("A payment is positive atoms");
      return import_buffer26.Buffer.concat([head(1), recipient, unsignedBigEndianV1(c.amount, 16)]);
    }
    case "cancel":
      return import_buffer26.Buffer.concat([head(2), fixedHexV1(c.requestId, 32, "requestId", true)]);
    default:
      throw new TypeError("Unsupported treasury control");
  }
}
function prepareTreasuryTransferRequestV1(input) {
  return prepareNativeControlV2(input, {
    kind: NATIVE_CONTROL_KINDS_V2.governanceControl,
    version: 16,
    payload: encodeTreasuryTransferV1(input.rolesRevision, input.control)
  });
}
function treasuryQueueKeyV1(treasury) {
  return import_buffer26.Buffer.concat([import_buffer26.Buffer.from("TTQ1"), import_buffer26.Buffer.from([treasuryCode(treasury)])]);
}
function decodeTreasuryQueueV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer26.Buffer.from(bytes2));
  if (!r.take(4).equals(import_buffer26.Buffer.from("TTQ1"))) throw new TypeError("Invalid TTQ1 queue");
  const count2 = r.u8();
  if (count2 === 0 || count2 > TREASURY_PENDING_LIMIT_V1) throw new TypeError("Invalid TTQ1 queue");
  const payments = [];
  for (let i = 0; i < count2; i++) {
    const requestId = r.take(32).toString("hex"), accepted = r.u64(), activation = r.u64();
    const policyRevision = r.u64(), recipient = `0x${r.take(20).toString("hex")}`, amount = r.u128();
    if (activation <= accepted || !policyRevision || !amount) throw new TypeError("Invalid TTQ1 payment");
    payments.push({ requestId, accepted, activation, policyRevision, recipient, amount });
  }
  r.finish();
  return payments;
}
function treasuryResultKeyV1(treasury, requestId) {
  return import_buffer26.Buffer.concat([import_buffer26.Buffer.from("TTR1"), import_buffer26.Buffer.from([treasuryCode(treasury)]), fixedHexV1(requestId, 32, "requestId", true)]);
}
function decodeTreasuryResultV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer26.Buffer.from(bytes2));
  if (!r.take(4).equals(import_buffer26.Buffer.from("TTR1"))) throw new TypeError("Invalid TTR1 result");
  const height = r.u64(), outcome = ["paid", "voided", "withdrawn", "vetoed"][r.u8() - 1];
  r.finish();
  if (!height || outcome === void 0) throw new TypeError("Invalid TTR1 result");
  return { height, outcome };
}
var kinds = (r) => [r.keys.validator, r.keys.account, r.keys.agent];
function schemeBits(schemes) {
  let bits = 0, last = 0;
  for (const scheme of schemes) {
    if (!Number.isInteger(scheme) || scheme <= last || scheme > 31) return null;
    bits += 2 ** scheme;
    last = scheme;
  }
  return bits;
}
var schemesOf = (bits) => Array.from({ length: 32 }, (_, scheme) => scheme).filter((scheme) => Math.floor(bits / 2 ** scheme) % 2 === 1);
var CHAIN_RULES_KEY_V1 = import_buffer26.Buffer.from("RUL1");
var CHAIN_RULES_NEXT_KEY_V1 = import_buffer26.Buffer.from("RUP1");
var NEVER = (1n << 64n) - 1n;
var PROFILES = [void 0, "mainnet", "testnet"];
var activations = (r) => [r.evmLargeActionsFrom, r.evmDeferralFrom, r.evmFeeDecayFrom, r.evmCadenceFrom];
function encodeChainRulesV1(r) {
  const forks = r.evmForks;
  if (r.revision <= 0n || r.revision >= 1n << 32n || !Number.isInteger(r.protocolVersion) || r.protocolVersion < 1 || !Number.isInteger(r.blockTimeMs) || r.blockTimeMs < 50 || r.blockTimeMs > 6e4 || !Number.isInteger(r.checkpointInterval) || r.checkpointInterval < 2 || r.checkpointInterval > 1e5 || !Number.isInteger(r.checkpointLag) || r.checkpointLag < 1 || r.checkpointLag >= r.checkpointInterval || forks.length === 0 || forks.length > 8 || forks[0].height !== 0n || forks.some((f, i) => !Number.isInteger(f.fork) || f.fork < 1 || f.fork > 255 || f.height >= NEVER || i > 0 && (f.height <= forks[i - 1].height || f.fork <= forks[i - 1].fork)) || activations(r).some((h) => h === NEVER) || PROFILES.indexOf(r.profile) < 1 || r.keys.agentLifetimeMs < 1n || r.keys.agentLifetimeMs > MAX_AGENT_LIFETIME_MS_V1)
    throw new TypeError("Invalid chain rules");
  const u323 = (n) => unsignedBigEndianV1(BigInt(n), 4);
  const schemes = kinds(r).flatMap((kind) => {
    const allowed = schemeBits(kind.allowed), rekeyOnly = schemeBits(kind.rekeyOnly);
    if (!allowed || rekeyOnly === null || kind.rekeyOnly.some((scheme) => kind.allowed.includes(scheme)))
      throw new TypeError("Invalid chain rules");
    return [u323(allowed), u323(rekeyOnly)];
  });
  return import_buffer26.Buffer.concat([
    import_buffer26.Buffer.from("RUL1"),
    unsignedBigEndianV1(4n, 2),
    unsignedBigEndianV1(r.revision, 4),
    unsignedBigEndianV1(r.effectiveHeight, 8),
    u323(r.blockTimeMs),
    u323(r.protocolVersion),
    u323(r.checkpointInterval),
    u323(r.checkpointLag),
    import_buffer26.Buffer.from([PROFILES.indexOf(r.profile), forks.length]),
    ...forks.map((f) => import_buffer26.Buffer.concat([unsignedBigEndianV1(f.height, 8), import_buffer26.Buffer.from([f.fork])])),
    ...activations(r).map((h) => unsignedBigEndianV1(h ?? NEVER, 8)),
    unsignedBigEndianV1(r.evmMinimumBaseFee, 16),
    ...schemes,
    unsignedBigEndianV1(r.keys.agentLifetimeMs, 8)
  ]);
}
function decodeChainRulesV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer26.Buffer.from(bytes2));
  if (!r.take(4).equals(import_buffer26.Buffer.from("RUL1")) || r.u16() !== 4) throw new TypeError("Invalid RUL1 rules");
  const revision2 = BigInt(r.u32()), effectiveHeight = r.u64(), blockTimeMs = r.u32(), protocolVersion = r.u32();
  const checkpointInterval = r.u32(), checkpointLag = r.u32();
  const profile = PROFILES[r.u8()];
  if (profile === void 0) throw new TypeError("Unknown RUL1 network profile");
  const evmForks = Array.from({ length: r.u8() }, () => ({ height: r.u64(), fork: r.u8() }));
  const height = () => {
    const h = r.u64();
    return h === NEVER ? null : h;
  };
  const kind = () => ({ allowed: schemesOf(r.u32()), rekeyOnly: schemesOf(r.u32()) });
  const rules = {
    revision: revision2,
    effectiveHeight,
    blockTimeMs,
    protocolVersion,
    checkpointInterval,
    checkpointLag,
    profile,
    evmForks,
    evmLargeActionsFrom: height(),
    evmDeferralFrom: height(),
    evmFeeDecayFrom: height(),
    evmCadenceFrom: height(),
    evmMinimumBaseFee: r.u128(),
    keys: { validator: kind(), account: kind(), agent: kind(), agentLifetimeMs: r.u64() }
  };
  r.finish();
  if (!encodeChainRulesV1(rules).equals(import_buffer26.Buffer.from(bytes2))) throw new TypeError("Noncanonical RUL1 rules");
  return rules;
}
function lastRulesCancelHeightV1(effectiveHeight) {
  return effectiveHeight >= 3n ? effectiveHeight - 2n : null;
}
function chainRulesSuccessorErrorV1(current, next) {
  try {
    encodeChainRulesV1(next);
  } catch {
    return "invalid rules";
  }
  if (next.protocolVersion === 1) {
    const { secp256k1: secp256k12, ed25519: ed255192, mldsa65, fndsa512 } = KEY_SCHEMES_V1;
    const validators = [ed255192.byte, mldsa65.byte, fndsa512.byte];
    const proofs = [secp256k12.byte, ...validators];
    for (const kind of ["validator", "account", "agent"]) {
      const { allowed, rekeyOnly } = next.keys[kind];
      const supported = kind === "validator" ? validators : proofs;
      if ([...allowed, ...rekeyOnly].some((s) => !supported.includes(s)))
        return `protocol V1 does not support this ${kind} key scheme`;
    }
  }
  if ([...current.keys.account.allowed, ...current.keys.account.rekeyOnly].some((s) => !next.keys.account.allowed.includes(s) && !next.keys.account.rekeyOnly.includes(s)))
    return "historical account schemes must remain in allowed or rekeyOnly";
  const from = next.effectiveHeight;
  if (next.revision !== current.revision + 1n) return "revision must be the current one plus 1";
  if (from <= current.effectiveHeight) return "effective height must be after the current rules'";
  if (next.protocolVersion < current.protocolVersion) return "protocol version may not go down";
  if (next.checkpointInterval !== current.checkpointInterval || next.checkpointLag !== current.checkpointLag)
    return "the checkpoint schedule never changes";
  if (next.profile !== current.profile) return "the network profile never changes";
  const past = (r) => r.evmForks.filter((f) => f.height < from).map((f) => `${f.height}:${f.fork}`).join(",");
  if (past(current) !== past(next)) return "EVM forks before the effective height must stay as they are";
  const now = activations(current), then = activations(next);
  for (let i = 0; i < now.length; i++) {
    const a = now[i], b = then[i];
    if (a !== null && a !== void 0 && a < from ? b !== a : b !== null && b !== void 0 && b < from)
      return "an EVM activation already in force must stay, and a new one starts at or after the effective height";
  }
  return null;
}
function encodeChainRulesUpgradeV1(rolesRevision, u3) {
  if (rolesRevision <= 0n) throw new TypeError("Zero roles revision");
  const head = (kind) => import_buffer26.Buffer.concat([import_buffer26.Buffer.from("CRU1"), import_buffer26.Buffer.from([kind]), unsignedBigEndianV1(rolesRevision, 8)]);
  if (u3.kind === "schedule") return import_buffer26.Buffer.concat([head(1), encodeChainRulesV1(u3.rules)]);
  if (u3.kind === "cancel" && u3.revision >= 2n) return import_buffer26.Buffer.concat([head(2), unsignedBigEndianV1(u3.revision, 4)]);
  throw new TypeError("Invalid chain rules upgrade");
}
function prepareChainRulesUpgradeRequestV1(input) {
  return prepareNativeControlV2(input, {
    kind: NATIVE_CONTROL_KINDS_V2.governanceControl,
    version: 15,
    payload: encodeChainRulesUpgradeV1(input.rolesRevision, input.upgrade)
  });
}
function rolePreflightDigestV1(input) {
  const error = chainRulesSuccessorErrorV1(input.rules, input.next);
  if (error || input.next.protocolVersion !== 1 || input.height < input.rules.effectiveHeight || input.height >= input.next.effectiveHeight || input.rolesRevision <= 0n)
    throw new TypeError(error ?? "Invalid V1 preflight height or revision");
  const accounts = /* @__PURE__ */ new Set();
  if (input.roles.length !== PROTECTED_ROLES_V3.length) throw new TypeError("Expected nine protected roles");
  const rows = PROTECTED_ROLES_V3.map((role) => {
    const row = input.roles.find((r) => r.role === role);
    if (!row || row.frozen !== false || row.multisigRevision <= 0n || row.multisig.threshold < 2 || row.slot !== null && ![2, 3, 4, 5].includes(row.slot.outcome))
      throw new TypeError(`Missing, frozen or pending role: ${role}`);
    const account = accountBytes(row.account);
    accounts.add(account.toString("hex"));
    return import_buffer26.Buffer.concat([import_buffer26.Buffer.from([roleCode(role)]), account, unsignedBigEndianV1(row.multisigRevision, 8), encodeMultisigV1(row.multisig)]);
  });
  if (accounts.size !== rows.length) throw new TypeError("Duplicate role account");
  return sha256Bytes(
    import_buffer26.Buffer.from("Hydoria/role-preflight/v1\0"),
    fixedHexV1(input.chainDomain, 32, "chain domain"),
    unsignedBigEndianV1(input.height, 8),
    unsignedBigEndianV1(input.rolesRevision, 8),
    sha256Bytes(encodeChainRulesV1(input.rules)),
    sha256Bytes(encodeChainRulesV1(input.next)),
    ...rows
  );
}
function verifyRolePreflightV1(input, proofs) {
  const digest = rolePreflightDigestV1(input);
  const signed = /* @__PURE__ */ new Set();
  const members = new Set(input.roles.flatMap((r) => r.multisig.members));
  if (proofs.length > members.size) throw new TypeError("Too many member proofs");
  for (const proof of proofs) {
    const signer = keyProofSignerV1(proof, digest);
    if (!members.has(signer) || signed.has(signer)) throw new TypeError("Unknown or repeated role signer");
    const scheme = KEY_SCHEMES_V1[proof.kind === "wallet" ? "secp256k1" : proof.kind].byte;
    if (scheme !== KEY_SCHEMES_V1.mldsa65.byte && !input.next.keys.account.allowed.includes(scheme)) throw new TypeError("Signer unavailable under proposed rules");
    signed.add(signer);
  }
  return input.roles.map(({ role, multisig }) => {
    const count2 = multisig.members.filter((m) => signed.has(m)).length;
    if (count2 < multisig.threshold) throw new TypeError(`Insufficient surviving quorum: ${role}`);
    const overlaps = input.roles.filter((other) => other.role !== role && other.multisig.members.some((m) => multisig.members.includes(m)));
    return { role, count: count2, threshold: multisig.threshold, sharedWith: overlaps.map((r) => r.role) };
  });
}

// src/products/perp-views.ts
var import_buffer27 = __toESM(require_buffer(), 1);
var PERP_VIEW_HISTORY_READ = 128;
function perpUserViewKeyV1(account) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("USR"), accountBytes(account)]);
}
function perpFillsKeyV1(account, after) {
  const key = import_buffer27.Buffer.concat([import_buffer27.Buffer.from("FIL"), accountBytes(account)]);
  if (after === void 0) return key;
  if (typeof after !== "bigint" || after < 0n || after >= 1n << 64n) throw new TypeError("after must be a u64");
  const height = import_buffer27.Buffer.alloc(8);
  height.writeBigUInt64BE(after);
  return import_buffer27.Buffer.concat([key, height]);
}
function perpFundingKeyV1(account) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("FND"), accountBytes(account)]);
}
function perpMarketFundingKeyV1(market3) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("MFD"), fixedHexV1(market3, 32, "market")]);
}
var PERP_BOOK_LEVELS = 20;
function perpBookKeyV1(market3) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("BOK"), fixedHexV1(market3, 32, "market")]);
}
var PERP_CANDLE_INTERVALS = ["1m", "5m", "15m", "1h", "4h", "1d"];
function perpCandlesKeyV1(market3, interval, fromMs) {
  const key = import_buffer27.Buffer.concat([import_buffer27.Buffer.from("CDL"), fixedHexV1(market3, 32, "market"), import_buffer27.Buffer.from([intervalCode(interval)])]);
  if (fromMs === void 0) return key;
  if (typeof fromMs !== "bigint" || fromMs < 0n || fromMs >= 1n << 64n) throw new TypeError("fromMs must be a u64");
  const from = import_buffer27.Buffer.alloc(8);
  from.writeBigUInt64BE(fromMs);
  return import_buffer27.Buffer.concat([key, from]);
}
var PERP_MARKET_PAGE = 256;
function marketPage(tag, after, limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > PERP_MARKET_PAGE)
    throw new TypeError(`limit must be 1..${PERP_MARKET_PAGE}`);
  const count2 = import_buffer27.Buffer.alloc(2);
  count2.writeUInt16BE(limit);
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from(tag), fixedHexV1(after, 32, "after"), count2]);
}
function perpMarketContextsKeyV1(after = "00".repeat(32), limit = PERP_MARKET_PAGE) {
  return marketPage("CTX", after, limit);
}
function perpMarketContextKeyV1(market3) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("CTX"), fixedHexV1(market3, 32, "market")]);
}
function perpMarketCatalogKeyV1(after = "00".repeat(32), limit = PERP_MARKET_PAGE) {
  return marketPage("PMI1", after, limit);
}
function perpMarketMetadataKeyV1(market3) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("PMI1"), fixedHexV1(market3, 32, "market")]);
}
function perpVaultKeyV1(dexId, asset) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("VLT"), u64Bytes(dexId, "dexId"), fixedHexV1(asset, 32, "asset")]);
}
var PERP_TRADES_KEPT = 1024;
function perpTradesKeyV1(market3, after) {
  const key = import_buffer27.Buffer.concat([import_buffer27.Buffer.from("TRD"), fixedHexV1(market3, 32, "market")]);
  return after === void 0 ? key : import_buffer27.Buffer.concat([key, u64Bytes(after, "after")]);
}
var PERP_ORDER_STATUS_KEPT = 262144;
function perpOrderStatusKeyV1(order2) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("OST"), fixedHexV1(order2, 32, "order")]);
}
function perpOrderStatusByCloidKeyV1(account, market3, cloid) {
  if (typeof cloid !== "bigint" || cloid < 0n || cloid >= 1n << 128n) throw new TypeError("cloid must be a u128");
  const bytes2 = import_buffer27.Buffer.alloc(16);
  bytes2.writeBigUInt64BE(cloid >> 64n);
  bytes2.writeBigUInt64BE(cloid & (1n << 64n) - 1n, 8);
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("OSC"), accountBytes(account), fixedHexV1(market3, 32, "market"), bytes2]);
}
function perpOracleKeyV1() {
  return import_buffer27.Buffer.from("ORC");
}
var PERP_ORACLE_FEEDS_PAGE = 256;
function perpOracleFeedsKeyV1(from = 0, limit = PERP_ORACLE_FEEDS_PAGE) {
  if (!Number.isInteger(from) || from < 0 || from > 4294967295) throw new TypeError("from must be a u32");
  if (!Number.isInteger(limit) || limit < 1 || limit > PERP_ORACLE_FEEDS_PAGE)
    throw new TypeError(`limit must be 1..=${PERP_ORACLE_FEEDS_PAGE}`);
  const key = import_buffer27.Buffer.alloc(9);
  key.write("ORC", "ascii");
  key.writeUInt32BE(from, 3);
  key.writeUInt16BE(limit, 7);
  return key;
}
function perpDexOracleKeyV1(dexId) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("DXO"), u64Bytes(dexId, "dexId")]);
}
function u64Bytes(value, label) {
  if (typeof value !== "bigint" || value < 0n || value >= 1n << 64n) throw new TypeError(`${label} must be a u64`);
  const bytes2 = import_buffer27.Buffer.alloc(8);
  bytes2.writeBigUInt64BE(value);
  return bytes2;
}
function intervalCode(interval) {
  const code = PERP_CANDLE_INTERVALS.indexOf(interval);
  if (code < 0) throw new TypeError("Unknown Perp candle interval");
  return code;
}
var PERP_OPENING_STATES = [
  "open",
  "limit-up",
  "limit-down",
  "paused",
  "unstaking",
  "stake-short",
  "deleveraging",
  "settled",
  "delisting",
  "backlogged"
];
var PERP_PRICE_LAYERS = ["creator", "validator", "spot", "book"];
var PERP_LEVERAGE_REASONS = ["labs", "official-vault", "level", "stake", "allotment"];
var ViewReader = class extends ExactNativeReaderV3 {
  hash() {
    return this.take(32).toString("hex");
  }
  i128() {
    return BigInt.asIntN(128, this.u128());
  }
  flag() {
    const value = this.u8();
    if (value > 1) throw new TypeError("Invalid Perp view flag");
    return value === 1;
  }
  list(read) {
    return Array.from({ length: this.u16() }, read);
  }
  /** A history counts its entries in a u32: a page of whole heights can exceed a u16. */
  history(read) {
    return Array.from({ length: this.u32() }, read);
  }
};
function tagged(bytes2, tag) {
  const reader3 = new ViewReader(import_buffer27.Buffer.from(bytes2));
  if (reader3.take(4).toString("ascii") !== tag) throw new TypeError(`Expected Perp view ${tag}`);
  return reader3;
}
function pick(values, code) {
  const value = values[code];
  if (value === void 0) throw new TypeError("Invalid Perp view code");
  return value;
}
function optional2(reader3, read) {
  return reader3.flag() ? read() : void 0;
}
var SIDES = ["buy", "sell"];
function decodePerpUserViewV1(bytes2) {
  const r = tagged(bytes2, "PUS2");
  const height = r.u64();
  const scopes = r.list(() => ({
    scope: r.hash(),
    dexId: r.u64(),
    asset: r.hash(),
    market: r.hash(),
    generation: r.u64(),
    revision: r.u64(),
    balanceAtoms: r.i128(),
    orderReserveAtoms: r.u128(),
    leverage: r.u16(),
    positions: r.list(() => ({
      market: r.hash(),
      generation: r.u64(),
      quantityLots: r.i128(),
      openCostPriceLotAtoms: r.u128(),
      realizedPnlAtoms: r.i128(),
      leverage: r.u16(),
      fundingPaidAtoms: r.i128(),
      feePaidAtoms: r.u128(),
      incarnation: r.hash()
    }))
  }));
  const orders = r.list(() => {
    const order2 = {
      order: r.hash(),
      scope: r.hash(),
      market: r.hash(),
      generation: r.u64(),
      side: pick(SIDES, r.u8()),
      priceTicks: r.u128(),
      orderType: pick(["limit", "protected-market"], r.u8()),
      timeInForce: pick(["gtc", "ioc", "fok", "alo"], r.u8()),
      originalLots: r.u64(),
      remainingLots: r.u64(),
      reservedMarginAtoms: r.u128(),
      reduceOnly: r.flag(),
      revision: r.u64(),
      expiresHeight: r.u64()
    };
    const exit = () => ({
      thresholdAtoms: r.u128(),
      execution: pick([, "ioc", "limit"], r.u8()),
      executionPriceAtoms: r.u128(),
      lifetimeHeights: r.u64()
    });
    const cloid = optional2(r, () => r.u128()), takeProfit = optional2(r, exit), stopLoss = optional2(r, exit);
    return { ...order2, ...present({ cloid, takeProfit, stopLoss }) };
  });
  const conditions = r.list(() => {
    const condition2 = r.hash(), market3 = r.hash(), trigger = pick([, "take-profit", "stop-loss"], r.u8());
    const thresholdAtoms = r.u128(), quantityLots = optional2(r, () => r.u64());
    const execution2 = pick([, "ioc", "limit"], r.u8()), executionPriceAtoms = r.u128();
    const status = pick([, "active", "observed", "paused"], r.u8());
    return {
      condition: condition2,
      market: market3,
      trigger,
      thresholdAtoms,
      ...quantityLots === void 0 ? {} : { quantityLots },
      execution: execution2,
      executionPriceAtoms,
      status,
      revision: r.u64(),
      incarnation: r.hash(),
      controlRevision: r.u64()
    };
  });
  const protections = r.list(() => {
    const market3 = r.hash(), controlRevision = r.u64(), orderEpoch = r.u64(), deadlineHeight = optional2(r, () => r.u64());
    return { market: market3, controlRevision, orderEpoch, ...deadlineHeight === void 0 ? {} : { deadlineHeight } };
  });
  r.finish();
  return { height, scopes, orders, conditions, protections };
}
function decodePerpFillsV1(bytes2) {
  const r = tagged(bytes2, "PUF1");
  const fills2 = r.history(() => ({
    height: r.u64(),
    fill: r.hash(),
    market: r.hash(),
    generation: r.u64(),
    priceAtoms: r.u128(),
    lots: r.u64(),
    side: pick(["buy", "sell", "unknown"], r.u8()),
    maker: r.flag(),
    feeAtoms: r.u128(),
    order: r.hash()
  }));
  r.finish();
  return fills2;
}
function decodePerpFundingV1(bytes2) {
  const r = tagged(bytes2, "PUP1");
  const entries = r.history(() => ({
    height: r.u64(),
    market: r.hash(),
    generation: r.u64(),
    paidAtoms: r.i128(),
    cumulativePaidAtoms: r.i128()
  }));
  r.finish();
  return entries;
}
function decodePerpRiskRecordV1(bytes2) {
  const r = new ViewReader(import_buffer27.Buffer.from(bytes2));
  const tag = r.take(4).toString("ascii");
  const head = { episode: r.hash(), parentRoot: r.hash(), principalScope: r.hash() };
  let record;
  if (tag === "ADP5") {
    record = { ...head, kind: "deleverage", donorScope: r.hash(), lots: r.u128(), transferredAtoms: r.u128() };
  } else if (tag === "HTP1") {
    record = {
      ...head,
      kind: "takeover",
      inventoryScope: r.hash(),
      markAtoms: r.u128(),
      hedgedLots: r.u128(),
      takenLots: r.u128(),
      penaltyAtoms: r.u128(),
      borrowedAtoms: r.u128(),
      limit: pick(["none", "budget", "maintenance", "flow", "family", "closed"], r.u8())
    };
  } else throw new TypeError("Expected Perp risk record ADP5 or HTP1");
  r.finish();
  return Object.freeze(record);
}
function decodePerpMarketFundingV1(bytes2) {
  const r = tagged(bytes2, "PMF1");
  const epochs = r.history(() => ({
    height: r.u64(),
    generation: r.u64(),
    epoch: r.u64(),
    startHeight: r.u64(),
    endHeight: r.u64(),
    valid: r.flag(),
    premiumAtoms: r.i128(),
    indexPriceAtoms: r.u128(),
    rateAtoms: r.i128()
  }));
  r.finish();
  return epochs;
}
function decodePerpBookV1(bytes2) {
  const r = tagged(bytes2, "PBV1");
  const height = r.u64(), generation = r.u64();
  const side2 = () => r.list(() => ({ priceTicks: r.u128(), lots: r.u128(), orders: r.u32() }));
  const bids = side2(), asks = side2();
  r.finish();
  return { height, generation, bids, asks };
}
function decodePerpCandlesV1(bytes2) {
  const r = tagged(bytes2, "PCD1");
  const candles = r.history(() => ({
    startMs: r.u64(),
    height: r.u64(),
    openAtoms: r.u128(),
    highAtoms: r.u128(),
    lowAtoms: r.u128(),
    closeAtoms: r.u128(),
    lots: r.u128(),
    notionalAtoms: r.u128(),
    fills: r.u32()
  }));
  r.finish();
  return candles;
}
function decodePerpMarketContextsV1(bytes2) {
  const r = tagged(bytes2, "PMC2");
  const height = r.u64(), timeMs = r.u64();
  const markets = r.list(() => {
    const market3 = r.hash(), generation = r.u64(), dexId = r.u64(), halted = r.flag();
    const paused = r.flag(), opening = pick(PERP_OPENING_STATES, r.u8());
    const markAtoms = optional2(r, () => r.u128()), indexAtoms = optional2(r, () => r.u128());
    const midAtoms = optional2(r, () => r.u128());
    const premiumAtoms = optional2(r, () => r.i128()), fundingRateAtoms = optional2(r, () => r.i128());
    const openInterestLots = r.u128(), dayLots = r.u128(), dayNotionalAtoms = r.u128();
    const prevDayPriceAtoms = optional2(r, () => r.u128());
    const priceLayer = optional2(r, () => {
      const layer = pick(PERP_PRICE_LAYERS, r.u8()), sinceMs = r.u64();
      const leverage2 = pick(["full", "half", "one", "feedless"], r.u8()), limit2 = pick(["inside", "up", "down"], r.u8());
      const target = r.u128();
      return { layer, sinceMs, leverage: leverage2, limit: limit2, ...target === 0n ? {} : { targetAtoms: target } };
    });
    const oiCapAtoms = optional2(r, () => r.u128());
    const delistHeight = optional2(r, () => r.u64());
    const limit = optional2(r, () => r.u16()), bits = r.u8();
    const level = optional2(r, () => r.u8()), allotmentAtoms = optional2(r, () => r.u128());
    if (bits >> PERP_LEVERAGE_REASONS.length || bits === 0 !== (limit === void 0) || limit === 0 || level !== void 0 && level > 2)
      throw new TypeError("Invalid market leverage");
    const reasons = PERP_LEVERAGE_REASONS.filter((_, i) => bits & 1 << i);
    const leverage = { ...present({ limit }), reasons, ...present({ level, allotmentAtoms }) };
    const makerPpm = r.u32(), takerPpm = r.u32(), revision2 = r.u64();
    const pending = optional2(r, () => ({ makerPpm: r.u32(), takerPpm: r.u32(), effectiveHeight: r.u64() }));
    const fees = { makerPpm, takerPpm, revision: revision2, ...present({ pending }) };
    return {
      market: market3,
      generation,
      dexId,
      halted,
      paused,
      opening,
      ...present({ markAtoms, indexAtoms, midAtoms, premiumAtoms, fundingRateAtoms }),
      openInterestLots,
      dayLots,
      dayNotionalAtoms,
      ...present({ prevDayPriceAtoms, priceLayer, oiCapAtoms, delistHeight }),
      leverage,
      fees
    };
  });
  r.finish();
  return { height, timeMs, markets };
}
function decodePerpVaultV1(bytes2) {
  const r = tagged(bytes2, "PVV3");
  const poolAtoms = r.u128(), accruedAtoms = r.u128();
  const minimumAtoms = optional2(r, () => r.u128()), refundTo = optional2(r, () => r.address());
  const capitalFactorBps = r.u16();
  if (capitalFactorBps < 5e3 || capitalFactorBps > 1e4) throw new TypeError("Invalid capital factor");
  const [capitalAtoms, highAtoms, equityAtoms, maintenanceAtoms, notionalAtoms, flowAtoms] = [r.u128(), r.u128(), r.u128(), r.u128(), r.u128(), r.u128()];
  const flag = r.u8();
  if (flag > 1) throw new TypeError("Invalid takeover flag");
  const maxLossBps = r.u16();
  if (maxLossBps > 1e4) throw new TypeError("Invalid loss budget");
  const inventory = { capitalAtoms, highAtoms, equityAtoms, maintenanceAtoms, notionalAtoms, flowAtoms, off: flag === 1, maxLossBps };
  const withdrawal = optional2(r, () => ({ amount: r.u128(), dueHeight: r.u64() }));
  r.finish();
  return { poolAtoms, accruedAtoms, ...present({ minimumAtoms, refundTo }), capitalFactorBps, inventory, ...present({ withdrawal }) };
}
function decodePerpTradesV1(bytes2) {
  const r = tagged(bytes2, "PTR1");
  const trades = r.history(() => ({
    height: r.u64(),
    timeMs: r.u64(),
    fill: r.hash(),
    generation: r.u64(),
    priceAtoms: r.u128(),
    lots: r.u64(),
    side: pick(["buy", "sell", "unknown"], r.u8()),
    maker: r.address(),
    makerOrder: r.hash(),
    taker: r.address(),
    takerOrder: r.hash()
  }));
  r.finish();
  return trades;
}
function decodePerpOracleV1(bytes2) {
  const r = tagged(bytes2, "ORS3");
  const policy = {
    thresholdBps: r.u16(),
    maxAgeMs: r.u32(),
    maxLeadMs: r.u32(),
    minIntervalMs: r.u32(),
    maxConfBps: r.u16(),
    maxDeviationBps: r.u16(),
    slashDeviationBps: r.u16(),
    staleMs: r.u32(),
    validMs: r.u32(),
    graceMs: r.u32()
  };
  const feeds = r.u32();
  const members = r.list(() => ({
    member: r.u16(),
    generation: r.u64(),
    deviations: r.u32(),
    lastTimeMs: r.u64(),
    offences: r.u32(),
    lastOffenceMs: r.u64(),
    lapses: r.u32(),
    lastLapseMs: r.u64()
  }));
  r.finish();
  return { policy, feeds, members };
}
function decodePerpOracleFeedsV1(bytes2) {
  const r = tagged(bytes2, "ORF1");
  const feeds = r.list(() => {
    const feed = { feed: r.u32(), id: r.hash(), expo: r.u8() << 24 >> 24, maxMoveBpsPerMin: r.u16(), bandBps: r.u16() };
    const aggregate = { price: r.u64(), confBps: r.u16(), timeMs: r.u64(), powerBps: r.u16() };
    return aggregate.price === 0n ? feed : { ...feed, aggregate };
  });
  r.finish();
  return feeds;
}
function decodePerpDexOracleV1(bytes2) {
  const r = tagged(bytes2, "DXO1");
  const height = r.u64(), timeMs = r.u64(), updater = r.address(), lastUpdateMs = r.u64();
  const markets = r.list(() => {
    const market3 = r.hash(), paused = r.flag(), reduceOnly = r.flag();
    if (!r.flag()) return { market: market3, paused, reduceOnly };
    const day = r.u32(), dayStartPriceAtoms = r.u128(), oraclePriceAtoms = r.u128(), timeMs2 = r.u64();
    return { market: market3, paused, reduceOnly, posted: { day, dayStartPriceAtoms, oraclePriceAtoms, timeMs: timeMs2 } };
  });
  r.finish();
  return { height, timeMs, updater, lastUpdateMs, markets };
}
function decodePerpOrderStatusV1(bytes2) {
  const r = tagged(bytes2, "POS1");
  const order2 = r.hash(), kind = pick(["order", "condition"], r.u8());
  const status = pick(["open", "filled", "canceled", "rejected", "triggered"], r.u8());
  const account = r.address(), market3 = r.hash(), generation = r.u64();
  const side2 = pick(["buy", "sell", "unknown"], r.u8()), price = r.u128();
  const originalLots = r.u64(), filledLots = r.u64(), cloid = optional2(r, () => r.u128()), height = r.u64();
  r.finish();
  return { order: order2, kind, status, account, market: market3, generation, side: side2, price, originalLots, filledLots, ...present({ cloid }), height };
}
function present(values) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== void 0));
}
var PERP_STREAM_MAX_MARKETS = 16;
function perpStreamPathV1(account, markets = [], candle) {
  if (markets.length > PERP_STREAM_MAX_MARKETS) throw new TypeError(`A stream follows at most ${PERP_STREAM_MAX_MARKETS} markets`);
  if (account === void 0 && markets.length === 0) throw new TypeError("A stream follows an account or a market");
  if (candle !== void 0) {
    intervalCode(candle);
    if (markets.length === 0) throw new TypeError("Candles need a market");
  }
  const path = account === void 0 ? "/v3/stream/perp" : `/v3/stream/perp/${accountBytes(account).toString("hex")}`;
  const query = [];
  if (markets.length > 0) query.push(`markets=${markets.map((market3) => fixedHexV1(market3, 32, "market").toString("hex")).join(",")}`);
  if (candle !== void 0) query.push(`candle=${candle}`);
  return query.length === 0 ? path : `${path}?${query.join("&")}`;
}
function decodePerpStreamFrameV1(text) {
  const frame = JSON.parse(text);
  if (!Number.isSafeInteger(frame.height) || frame.height < 0 || typeof frame.value !== "string")
    throw new TypeError("Invalid Perp stream frame");
  const height = BigInt(frame.height);
  const value = frame.value;
  switch (frame.type) {
    case "user":
      return { type: "user", height, user: decodePerpUserViewV1(hexBytes(value)) };
    case "fills":
      return { type: "fills", height, fills: decodePerpFillsV1(hexBytes(value)) };
    case "mark":
      if (!/^(0|[1-9][0-9]*)$/.test(value)) throw new TypeError("Invalid Perp mark frame");
      return { type: "mark", height, market: frameMarket(frame.market), markAtoms: BigInt(value) };
    case "book":
      return { type: "book", height, market: frameMarket(frame.market), book: decodePerpBookV1(hexBytes(value)) };
    case "candle":
      return { type: "candle", height, market: frameMarket(frame.market), candles: decodePerpCandlesV1(hexBytes(value)) };
    case "trades":
      return { type: "trades", height, market: frameMarket(frame.market), trades: decodePerpTradesV1(hexBytes(value)) };
    default:
      throw new TypeError("Unknown Perp stream frame");
  }
}
function hexBytes(value) {
  if (value.length % 2 !== 0 || !/^[0-9a-f]*$/.test(value)) throw new TypeError("Invalid Perp stream value");
  return import_buffer27.Buffer.from(value, "hex");
}
function frameMarket(market3) {
  if (typeof market3 !== "string") throw new TypeError("Invalid Perp stream market");
  return fixedHexV1(market3, 32, "market").toString("hex");
}
function perpFeesKeyV1(account, asset) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("PFA"), accountBytes(account), fixedHexV1(asset, 32, "asset")]);
}
function decodePerpFeesV1(bytes2) {
  if (!import_buffer27.Buffer.from(bytes2).subarray(0, 4).equals(import_buffer27.Buffer.from("PFA1"))) throw new TypeError("Invalid PFA1 tag");
  const r = tagged(bytes2, "PFA1");
  const result = {
    height: r.u64(),
    utcDay: r.u64(),
    tier: r.u8(),
    rebateTier: r.u8(),
    takerPpm: r.u32(),
    makerPpm: r.u32(),
    rebatePpm: r.u32(),
    weightedVolumeAtoms: r.u128(),
    weightedMakerVolumeAtoms: r.u128(),
    weightedExchangeVolumeAtoms: r.u128()
  };
  r.finish();
  if (result.tier >= 8 || result.rebateTier > 4 || result.takerPpm > 1e6 || result.makerPpm > 1e6 || result.rebatePpm > result.takerPpm || result.rebateTier === 0 !== (result.rebatePpm === 0) || result.rebatePpm > 0 && result.makerPpm !== 0 || result.weightedMakerVolumeAtoms > result.weightedVolumeAtoms)
    throw new TypeError("Invalid Perp fee standing");
  return result;
}
function perpAgentsKeyV1(account) {
  return import_buffer27.Buffer.concat([import_buffer27.Buffer.from("AGT"), accountBytes(account)]);
}
function decodePerpAgentsV1(bytes2) {
  if (!import_buffer27.Buffer.from(bytes2).subarray(0, 4).equals(import_buffer27.Buffer.from("PAG4"))) throw new TypeError("Invalid PAG4 tag");
  const r = tagged(bytes2, "PAG4");
  const height = r.u64();
  const configs = Array.from({ length: r.u8() }, () => ({
    asset: r.hash(),
    revision: r.u64(),
    mode: readPerpAssetModeV1(r),
    risk: readPerpAssetRiskV1(r)
  }));
  const scopes = r.list(() => ({ slot: r.u8(), revision: r.u64(), scope: readPerpAgentScopeV4(r) }));
  const members = r.list(() => ({ market: r.hash(), generation: r.u64() }));
  const pools = r.list(() => ({ asset: r.hash(), dexId: r.u64(), cash: r.u128() }));
  const valued = r.u64();
  const risks = r.list(() => {
    const head = {
      asset: r.hash(),
      dexId: r.u64(),
      cashAtoms: r.i128(),
      equityAtoms: r.i128(),
      maintenanceAtoms: r.u128(),
      openingAtoms: r.u128(),
      withdrawableAtoms: r.u128()
    };
    const flags = r.u8();
    if (flags > 3) throw new TypeError("Unknown pool flags");
    const legs2 = Array.from({ length: r.u8() }, () => ({
      dexId: r.u64(),
      market: r.hash(),
      generation: r.u64(),
      quantityLots: r.i128(),
      markPriceAtoms: r.u128(),
      liquidationPriceAtoms: r.u128()
    }));
    return { ...head, unpriced: (flags & 1) !== 0, liquidating: (flags & 2) !== 0, legs: legs2 };
  });
  r.finish();
  if (valued > height || valued === 0n && risks.length > 0) throw new TypeError("Pool risks valued out of order");
  const unique = (ids) => new Set(ids).size === ids.length;
  if (!unique(configs.map((c) => c.asset)) || !unique(scopes.map((s) => String(s.slot))) || !unique(members.map((m) => m.market + ":" + m.generation)) || !unique(pools.map((p) => p.asset + ":" + p.dexId)) || !unique(risks.map((p) => p.asset + ":" + p.dexId)) || configs.some((c) => c.revision === 0n) || scopes.some((s) => s.slot === 255 || s.revision === 0n) || members.some((m) => m.generation === 0n) || risks.some((p) => !unique(p.legs.map((l) => l.market + ":" + l.generation)) || p.legs.some((l) => l.generation === 0n)))
    throw new TypeError("Invalid Perp margin view");
  return { height, configs, scopes, members, pools, valued, risks };
}

// src/products/spot-result.ts
var SPOT_REJECTIONS_V1 = /* @__PURE__ */ new Map([
  [1, { name: "malformed", description: "The action or op does not decode or names the wrong account." }],
  [4, { name: "stale_nonce", description: "The nonce is outside the window or already used." }],
  [5, { name: "unknown_market", description: "No such market." }],
  [6, { name: "invalid_order", description: "Price, size, time in force or expiry is not acceptable." }],
  [7, { name: "insufficient_balance", description: "Available balance does not cover the hold or transfer." }],
  [8, { name: "min_notional", description: "The order is below the market's minimum notional." }],
  [9, { name: "book_full", description: "The book has no room for another resting order." }],
  [10, { name: "unknown_order", description: "No such order of this account." }],
  [11, { name: "duplicate_cloid", description: "The account already uses this client order id." }],
  [12, { name: "overflow", description: "An amount does not fit." }],
  [13, { name: "post_only_would_take", description: "An ALO order would have crossed." }],
  [14, { name: "fok_not_filled", description: "A FOK order could not fill entirely." }],
  [15, { name: "match_step_limit", description: "The order would inspect more makers than the market allows." }],
  [16, { name: "block_budget", description: "The block cannot give this order its market's whole matching allowance any more. Nothing was done; send it again.", retry: true }],
  [17, { name: "invalid_transfer", description: "The transfer or agent is not allowed." }],
  [18, { name: "quota_exhausted", description: "The account's request quota is used up; only cancels pass." }],
  [19, { name: "open_order_limit", description: "The account rests as many orders as its quota allows." }],
  [20, { name: "market_suspended", description: "The market is suspended: orders may only be cancelled." }],
  [21, { name: "application_paused", description: "Spot is paused: actions may only cancel orders." }],
  [22, { name: "no_reference_price", description: "A trigger needs a two-sided book." }],
  [23, { name: "trigger_already_met", description: "The mid already satisfies the trigger." }],
  [24, { name: "account_transfer_refused", description: "An account transfer goes only between unfrozen accounts of one master, neither a protected role, in the owner's frame." }],
  [25, { name: "price_tick", description: "The price has more than five significant digits." }],
  [26, { name: "nothing_in_spot", description: "The account holds nothing in Spot and has never acted there; move funds in first." }],
  [27, { name: "schedule_due", description: "The account's cancel schedule is due and its orders are being removed; until they are, it places nothing and the schedule stays." }]
]);
var SPOT_PRICE_DIGITS = 5;
function spotPriceTickV1(price) {
  if (price < 0n) throw new TypeError("Invalid price");
  return 10n ** BigInt(Math.max(price.toString().length - SPOT_PRICE_DIGITS, 0));
}
function spotPriceOnTickV1(price) {
  return price > 0n && price % spotPriceTickV1(price) === 0n;
}
function spotPriceToTickV1(price, direction) {
  const tick = spotPriceTickV1(price), down = price - price % tick;
  if (direction === "down" || down === price) return down > 0n ? down : 1n;
  return down + tick;
}
function spotRejectionV1(code) {
  const entry = SPOT_REJECTIONS_V1.get(code);
  return Object.freeze({ code, name: entry?.name ?? null, description: entry?.description ?? null, retry: entry?.retry === true });
}
var Reader4 = class {
  constructor(bytes2) {
    this.bytes = bytes2;
  }
  bytes;
  at = 0;
  done() {
    return this.at === this.bytes.length;
  }
  u8() {
    const byte = this.bytes[this.at];
    if (byte === void 0) throw new TypeError("Spot effects end early");
    this.at += 1;
    return byte;
  }
  uleb() {
    let value = 0n;
    let shift = 0n;
    for (; ; ) {
      const byte = this.u8();
      value |= BigInt(byte & 127) << shift;
      if ((byte & 128) === 0) {
        if (byte === 0 && shift > 0n) throw new TypeError("Non-canonical ULEB in Spot effects");
        return value;
      }
      shift += 7n;
      if (shift > 128n) throw new TypeError("ULEB too long in Spot effects");
    }
  }
  small(max) {
    const value = this.uleb();
    if (value > BigInt(max)) throw new TypeError("Spot effect field out of range");
    return Number(value);
  }
  hex(length) {
    if (this.at + length > this.bytes.length) throw new TypeError("Spot effects end early");
    const slice = this.bytes.subarray(this.at, this.at + length);
    this.at += length;
    return Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  address() {
    return `0x${this.hex(20)}`;
  }
};
var side = (code) => {
  if (code === 0) return "buy";
  if (code === 1) return "sell";
  throw new TypeError(`Unknown Spot side ${code}`);
};
var REMOVE_REASONS = ["filled", "cancelled", "expired", "self_trade", "replaced", "lot_changed"];
function decodeSpotEffectsV1(bytes2) {
  const r = new Reader4(bytes2);
  const out = [];
  const U32 = 4294967295;
  while (!r.done()) {
    const tag = r.u8();
    switch (tag) {
      case 1:
        out.push({ kind: "action_rejected", action: r.small(U32), rejection: spotRejectionV1(r.u8()) });
        break;
      case 2: {
        const action = r.small(U32);
        const op = r.u8();
        out.push({ kind: "op_rejected", action, op, rejection: spotRejectionV1(r.u8()) });
        break;
      }
      case 3: {
        const action = r.small(U32);
        const op = r.u8();
        out.push({ kind: "placed", action, op, market: r.small(U32), oid: r.uleb() });
        break;
      }
      case 4: {
        const market3 = r.small(U32);
        const makerOid = r.uleb();
        const takerOid = r.uleb();
        const makerAccount = r.address();
        const takerAccount = r.address();
        const takerSide = side(r.u8());
        out.push({ kind: "fill", market: market3, makerOid, takerOid, makerAccount, takerAccount, takerSide, price: r.uleb(), lots: r.uleb(), makerFee: r.uleb(), takerFee: r.uleb() });
        break;
      }
      case 5: {
        const market3 = r.small(U32);
        const oid = r.uleb();
        const account = r.address();
        const s = side(r.u8());
        out.push({ kind: "rested", market: market3, oid, account, side: s, price: r.uleb(), lots: r.uleb(), seq: r.uleb() });
        break;
      }
      case 6: {
        const market3 = r.small(U32);
        const oid = r.uleb();
        const reason = REMOVE_REASONS[r.u8() - 1];
        if (reason === void 0) throw new TypeError("Unknown Spot remove reason");
        out.push({ kind: "removed", market: market3, oid, reason });
        break;
      }
      case 7: {
        const action = r.small(U32);
        const op = r.u8();
        out.push({ kind: "transfer_out", action, op, to: r.u8(), asset: r.hex(32), amount: r.uleb(), fee: r.uleb() });
        break;
      }
      case 9: {
        const action = r.small(U32);
        const op = r.u8();
        out.push({ kind: "schedule_set", action, op, height: r.uleb() });
        break;
      }
      case 10:
        out.push({ kind: "schedule_cleared", action: r.small(U32), op: r.u8() });
        break;
      case 11: {
        const action = r.small(U32);
        const op = r.u8();
        out.push({ kind: "offbook_accepted", action, op, id: r.uleb() });
        break;
      }
      case 12: {
        const id3 = r.uleb();
        const code = r.u8();
        const names = ["armed", "triggered", "cancelled", "expired", "oco_cancelled", "rejected", "finished", "started", "lot_changed"];
        const status = names[code - 1];
        if (status === void 0) throw new TypeError("Unknown Spot off-book status");
        if (code === 2) out.push({ kind: "offbook_status", id: id3, status, oid: r.uleb() });
        else if (code === 6) out.push({ kind: "offbook_status", id: id3, status, rejection: spotRejectionV1(r.u8()) });
        else if (code === 7) out.push({ kind: "offbook_status", id: id3, status, filled: r.uleb() });
        else out.push({ kind: "offbook_status", id: id3, status });
        break;
      }
      case 13: {
        const id3 = r.uleb();
        const index = r.small(U32);
        const lots = r.uleb();
        const ok = r.u8();
        if (ok === 0) out.push({ kind: "twap_slice", id: id3, index, lots, oid: r.uleb() });
        else if (ok === 1) out.push({ kind: "twap_slice", id: id3, index, lots, rejection: spotRejectionV1(r.u8()) });
        else throw new TypeError("Unknown TWAP slice result");
        break;
      }
      case 14: {
        const market3 = r.small(U32);
        const makerOid = r.uleb();
        out.push({ kind: "maker_rebate", market: market3, makerOid, amount: r.uleb() });
        break;
      }
      case 15: {
        const action = r.small(U32);
        const op = r.u8();
        out.push({ kind: "account_transfer", action, op, to: r.address(), asset: r.hex(32), amount: r.uleb() });
        break;
      }
      case 17: {
        out.push({ kind: "market_extended", market: r.small(U32), payer: r.address(), fee: r.uleb(), end: r.uleb() });
        break;
      }
      case 16: {
        const market3 = r.small(U32);
        out.push({ kind: "lot_changed", market: market3, baseAtomsPerLot: r.uleb() });
        break;
      }
      default:
        throw new TypeError(`Unknown Spot effect tag ${tag}`);
    }
  }
  return Object.freeze(out.map((e) => Object.freeze(e)));
}
function decodeSpotActionResultV1(status, ops, modifies = /* @__PURE__ */ new Map()) {
  if (status.state !== "executed") throw new TypeError(`Spot action is ${status.state}, not executed`);
  if (status.rejected !== void 0) return Object.freeze({ outcome: "rejected", rejection: spotRejectionV1(status.rejected) });
  if (status.applied === void 0 || !/^([0-9a-f]{2})*$/.test(status.applied)) throw new TypeError("Executed status without effects");
  const effects = decodeSpotEffectsV1(Uint8Array.from(status.applied.match(/../g) ?? [], (h) => parseInt(h, 16)));
  const results = [];
  for (let op = 0; op < ops; op++) {
    const rejected = effects.find((e) => e.kind === "op_rejected" && e.op === op);
    const placed = effects.find((e) => e.kind === "placed" && e.op === op);
    const result = {
      op,
      outcome: rejected ? "rejected" : "applied"
    };
    if (rejected && rejected.kind === "op_rejected") result.rejection = rejected.rejection;
    if (placed && placed.kind === "placed") {
      const oid = placed.oid;
      result.oid = oid;
      result.filledLots = effects.reduce((sum, e) => e.kind === "fill" && e.takerOid === oid ? sum + e.lots : sum, 0n);
      const rest = effects.find((e) => e.kind === "rested" && e.oid === oid);
      result.restingLots = rest && rest.kind === "rested" ? rest.lots : 0n;
    }
    const old = modifies.get(op);
    if (old !== void 0) {
      result.replaced = effects.some((e) => e.kind === "removed" && e.oid === old && e.reason === "replaced");
    }
    results.push(Object.freeze(result));
  }
  return Object.freeze({ outcome: "applied", ops: Object.freeze(results), effects });
}

// src/products/gas.ts
var import_buffer28 = __toESM(require_buffer(), 1);
var NATIVE_GAS_POLICY_KEY_V1 = import_buffer28.Buffer.from("CHR1NGP1");
function decodeNativeGasPolicyV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer28.Buffer.from(bytes2));
  if (!r.take(4).equals(import_buffer28.Buffer.from("NGP1"))) throw new TypeError("Invalid NGP1 gas policy");
  const revision2 = r.u64(), effectiveHeight = r.u64(), pricePerUnit = r.u128();
  r.finish();
  if (!revision2 || !effectiveHeight || !pricePerUnit) throw new TypeError("Invalid NGP1 gas policy");
  return Object.freeze({ revision: revision2, effectiveHeight, pricePerUnit });
}
function prepareNativeGasPolicyRequestV1(input) {
  if (input.rolesRevision <= 0n || input.pricePerUnit <= 0n) throw new TypeError("Invalid Native gas policy");
  const payload2 = import_buffer28.Buffer.concat([
    import_buffer28.Buffer.from("NGS1"),
    unsignedBigEndianV1(input.rolesRevision, 8),
    unsignedBigEndianV1(input.expectedRevision, 8),
    unsignedBigEndianV1(input.pricePerUnit, 16)
  ]);
  return prepareNativeControlV2(input, { kind: NATIVE_CONTROL_KINDS_V2.governanceControl, version: 10, payload: payload2 });
}

// src/products/listing.ts
var import_buffer29 = __toESM(require_buffer(), 1);
var COUNCIL_HOLD_HEIGHTS = 108e4;
var MAX_FEE_PPM = 5e4;
var MAX_SPOT_PAIRS = 1 << 20;
var STATUSES = ["active", "suspended", "council-suspended"];
var LABS_TIMELOCK_MS = 86400000n;
var MAX_FREEZES_PER_BLOCK = 64;
var LISTING_POLICY_BYTES = 4 + 8 + 16 + 6 * 4 + 4;
var PPM = 1e6;
var MAX_FEE_TIERS2 = 8;
var MAX_REBATE_TIERS2 = 4;
var MAX_REBATE_PPM = 1e3;
var u2 = unsignedBigEndianV1;
var ascii3 = (text) => import_buffer29.Buffer.from(text, "ascii");
function u322(value, label) {
  if (!Number.isInteger(value) || value < 0 || value > 4294967295) throw new TypeError(`Invalid ${label}`);
  return u2(BigInt(value), 4);
}
function encodeTerms(terms) {
  if (terms.makerFeePpm > MAX_FEE_PPM || terms.takerFeePpm > MAX_FEE_PPM || terms.maxMatchSteps === 0 || terms.maxMatchSteps > 1024 || terms.maxLevelsPerSide === 0 || terms.maxOrders === 0 || terms.maxOrdersPerOwner === 0) throw new TypeError("Invalid Spot pair terms");
  return import_buffer29.Buffer.concat([
    u322(terms.makerFeePpm, "maker fee"),
    u322(terms.takerFeePpm, "taker fee"),
    u322(terms.maxMatchSteps, "match steps"),
    u322(terms.maxLevelsPerSide, "levels"),
    u322(terms.maxOrders, "orders"),
    u322(terms.maxOrdersPerOwner, "orders per owner")
  ]);
}
function encodeSpotListingPolicyV1(policy) {
  if (policy.revision <= 0n || !Number.isInteger(policy.maxMarkets) || policy.maxMarkets <= 0 || policy.maxMarkets > MAX_SPOT_PAIRS) throw new TypeError("Invalid Spot listing policy");
  return import_buffer29.Buffer.concat([
    ascii3("LSP1"),
    u2(policy.revision, 8),
    u2(policy.pairFee, 16),
    encodeTerms(policy.terms),
    u2(BigInt(policy.maxMarkets), 4)
  ]);
}
function checkFeeTiers(value) {
  const { tiers, rebates } = value;
  const fails = value.revision <= 0n || tiers.length === 0 || tiers.length > MAX_FEE_TIERS2 || rebates.length > MAX_REBATE_TIERS2 || tiers[0].minVolume !== 0n || tiers.some((t, i) => i > 0 && t.minVolume <= tiers[i - 1].minVolume || t.takerMultPpm > PPM || t.makerMultPpm > PPM) || rebates.some((r, i) => i > 0 && r.minMakerSharePpm <= rebates[i - 1].minMakerSharePpm || r.minMakerSharePpm === 0 || r.minMakerSharePpm > PPM || r.rebatePpm > MAX_REBATE_PPM);
  if (fails) throw new TypeError("Invalid Spot fee tiers");
}
function encodeSpotFeeTiersV1(value) {
  checkFeeTiers(value);
  return import_buffer29.Buffer.concat([
    ascii3("LFT1"),
    u2(value.revision, 8),
    fixedHexV1(value.volumeAsset, 32, "volume asset", true),
    import_buffer29.Buffer.from([value.tiers.length]),
    ...value.tiers.map((t) => import_buffer29.Buffer.concat([u2(t.minVolume, 16), u322(t.takerMultPpm, "taker multiplier"), u322(t.makerMultPpm, "maker multiplier")])),
    import_buffer29.Buffer.from([value.rebates.length]),
    ...value.rebates.map((r) => import_buffer29.Buffer.concat([u322(r.minMakerSharePpm, "maker share"), u322(r.rebatePpm, "rebate")]))
  ]);
}
function market2(value, label) {
  if (!Number.isInteger(value) || value < 0 || value >= MAX_SPOT_PAIRS) throw new TypeError(`Invalid ${label}`);
  return u2(BigInt(value), 4);
}
function encodeLabsAssetOpV1(op) {
  let body;
  switch (op.kind) {
    case "set-registration-fee":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([1]), u2(op.amount, 16)]);
      break;
    case "set-asset-availability":
      if (op.expectedAssetRevision <= 0n) throw new TypeError("Invalid asset revision");
      body = import_buffer29.Buffer.concat([
        import_buffer29.Buffer.from([2]),
        fixedHexV1(op.asset, 32, "asset", true),
        u2(op.expectedAssetRevision, 8),
        import_buffer29.Buffer.from([op.available ? 1 : 0])
      ]);
      break;
    case "clear-asset-restriction":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([3]), fixedHexV1(op.asset, 32, "asset", true)]);
      break;
    case "set-quote-asset":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([4]), fixedHexV1(op.asset, 32, "asset", true), import_buffer29.Buffer.from([op.enabled ? 1 : 0])]);
      break;
    case "set-spot-listing-policy":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([5]), encodeSpotListingPolicyV1(op.policy)]);
      break;
    case "set-spot-market-status": {
      const status = STATUSES.indexOf(op.status);
      if (status < 0 || status > 1) throw new TypeError("Invalid Spot market status");
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([6]), market2(op.market, "Spot market"), import_buffer29.Buffer.from([status])]);
      break;
    }
    case "add-perp-settlement-asset":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([7]), fixedHexV1(op.asset, 32, "asset", true)]);
      break;
    case "set-spot-market-fees":
      if (op.makerFeePpm > MAX_FEE_PPM || op.takerFeePpm > MAX_FEE_PPM) throw new TypeError("Invalid Spot market fees");
      body = import_buffer29.Buffer.concat([
        import_buffer29.Buffer.from([8]),
        market2(op.market, "Spot market"),
        u322(op.makerFeePpm, "maker fee"),
        u322(op.takerFeePpm, "taker fee")
      ]);
      break;
    case "set-spot-fee-tiers":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([9]), encodeSpotFeeTiersV1(op.tiers)]);
      break;
    case "execute-pending":
    case "cancel-pending":
      if (op.id <= 0n) throw new TypeError("Invalid pending change");
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([op.kind === "execute-pending" ? 10 : 11]), u2(op.id, 8)]);
      break;
    case "set-quote-quota-rate":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([12]), fixedHexV1(op.asset, 32, "asset", true), encodeQuoteQuotaRateBodyV1(op.rate)]);
      break;
    case "set-spot-market-lot":
      if (!Number.isInteger(op.lotExponent) || op.lotExponent < 0 || op.lotExponent > MAX_LOT_EXPONENT)
        throw new TypeError("Invalid Spot lot");
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([14]), market2(op.market, "Spot market"), import_buffer29.Buffer.from([op.lotExponent])]);
      break;
    case "set-market-limits":
      if (op.annual <= 0n || op.daily <= 0n || op.daily * 3n >= 1n << 128n) throw new RangeError("Invalid market turnover threshold");
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([15]), fixedHexV1(op.asset, 32, "asset", true), u2(op.annual, 16), u2(op.daily, 16)]);
      break;
    case "set-quote-minimum-order":
      if (op.amount <= 0n) throw new TypeError("Invalid minimum order");
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([13]), fixedHexV1(op.asset, 32, "asset", true), u2(op.amount, 16)]);
      break;
    default:
      throw new TypeError("Unsupported Labs asset control");
  }
  return body;
}
function encodeQuoteQuotaRateBodyV1(rate) {
  if (!Number.isInteger(rate.shift) || rate.shift < 0 || rate.shift > 38) throw new TypeError("Invalid quota rate shift");
  return import_buffer29.Buffer.concat([u2(rate.numerator, 8), import_buffer29.Buffer.from([rate.shift])]);
}
function encodeQuoteQuotaRateV1(rate) {
  return import_buffer29.Buffer.concat([import_buffer29.Buffer.from("LQR1", "ascii"), encodeQuoteQuotaRateBodyV1(rate)]);
}
function decodeQuoteQuotaRateV1(bytes2) {
  const r = new Reader5(import_buffer29.Buffer.from(bytes2), "LQR1");
  const rate = Object.freeze({ numerator: r.uint(8), shift: r.num(1) });
  r.finish();
  encodeQuoteQuotaRateBodyV1(rate);
  return rate;
}
function quoteQuotaRateKeyV1(asset) {
  return import_buffer29.Buffer.concat([import_buffer29.Buffer.from("LQR1", "ascii"), fixedHexV1(asset, 32, "asset", true)]);
}
function encodeLabsAssetControlV1(rolesRevision, op) {
  if (rolesRevision <= 0n) throw new TypeError("Invalid roles revision");
  return import_buffer29.Buffer.concat([ascii3("LAC1"), u2(rolesRevision, 8), encodeLabsAssetOpV1(op)]);
}
function councilHold(reason, holdHeights) {
  if (!Number.isInteger(reason) || reason <= 0 || reason > 65535) throw new TypeError("Invalid Council reason");
  if (!Number.isInteger(holdHeights) || holdHeights < 0 || holdHeights > COUNCIL_HOLD_HEIGHTS)
    throw new TypeError("Invalid Council hold");
  return import_buffer29.Buffer.concat([u2(BigInt(reason), 2), u2(BigInt(holdHeights), 4)]);
}
function decodeCouncilHoldV1(bytes2) {
  const r = new Reader5(import_buffer29.Buffer.from(bytes2), "CHD1");
  const hold = Object.freeze({ untilHeight: r.uint(8), reason: r.num(2), count: r.num(4) });
  r.finish();
  if (hold.untilHeight === 0n || hold.reason === 0 || hold.count === 0) throw new TypeError("Invalid Council hold");
  return hold;
}
function councilAccountHoldKeyV1(account) {
  return import_buffer29.Buffer.concat([ascii3("CFH1"), accountBytes(account)]);
}
function councilPairHoldKeyV1(market3) {
  return import_buffer29.Buffer.concat([ascii3("CPH1"), u2(BigInt(market3), 4)]);
}
function encodeCouncilControlV1(rolesRevision, op) {
  if (rolesRevision <= 0n) throw new TypeError("Invalid roles revision");
  let body;
  switch (op.kind) {
    case "freeze-account":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([1]), accountBytes(op.account), councilHold(op.reason, op.holdHeights)]);
      break;
    case "unfreeze-account":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([2]), accountBytes(op.account)]);
      break;
    case "suspend-spot-pair":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([3]), market2(op.market, "Spot market"), councilHold(op.reason, op.holdHeights)]);
      break;
    case "resume-spot-pair":
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([4]), market2(op.market, "Spot market")]);
      break;
    case "veto-pending":
      if (op.id <= 0n) throw new TypeError("Invalid pending change");
      body = import_buffer29.Buffer.concat([import_buffer29.Buffer.from([5]), u2(op.id, 8)]);
      break;
    default:
      throw new TypeError("Unsupported Council control");
  }
  return import_buffer29.Buffer.concat([ascii3("NCC1"), u2(rolesRevision, 8), body]);
}
function prepareCouncilControlRequestV1(input) {
  const payload2 = encodeCouncilControlV1(input.rolesRevision, input.op);
  return prepareNativeControlV2(input, { kind: NATIVE_CONTROL_KINDS_V2.governanceControl, version: 14, payload: payload2 });
}
function prepareLabsAssetControlRequestV1(input) {
  const payload2 = encodeLabsAssetControlV1(input.rolesRevision, input.op);
  return prepareNativeControlV2(input, { kind: NATIVE_CONTROL_KINDS_V2.governanceControl, version: 13, payload: payload2 });
}
function encodeCreateSpotMarketV1(request) {
  const base = fixedHexV1(request.base, 32, "base", true);
  const quote = fixedHexV1(request.quote, 32, "quote", true);
  const lot = request.lotExponent;
  if (base.equals(quote) || !Number.isInteger(lot) || lot < 0 || lot > MAX_LOT_EXPONENT) throw new TypeError("Invalid Spot pair");
  return import_buffer29.Buffer.concat([ascii3("CSM1"), base, quote, import_buffer29.Buffer.from([lot]), u2(request.maxFee, 16)]);
}
var SPOT_PRICE_DECIMALS = 6;
var MAX_LOT_EXPONENT = 38;
function spotQuoteAtomsPerTickLotV1(quoteDecimals) {
  return 10n ** BigInt(Math.max(quoteDecimals - SPOT_PRICE_DECIMALS, 0));
}
function spotLotExponentV1(price, baseDecimals, quoteDecimals) {
  if (price <= 0n || !Number.isInteger(baseDecimals) || baseDecimals < 0 || baseDecimals > 38) throw new TypeError("Invalid price");
  const target = 10000n * spotQuoteAtomsPerTickLotV1(quoteDecimals) * 10n ** BigInt(baseDecimals);
  let exponent = 0;
  while (exponent < MAX_LOT_EXPONENT && price * 10n ** BigInt(exponent) < target) exponent += 1;
  return exponent;
}
function prepareCreateSpotMarketRequestV1(input) {
  const payload2 = encodeCreateSpotMarketV1(input);
  return prepareNativeControlV2(input, {
    kind: NATIVE_CONTROL_KINDS_V2.createSpotMarket,
    version: 1,
    expectedRevision: input.ledgerRevision,
    payload: payload2
  });
}
var Reader5 = class {
  constructor(bytes2, magic) {
    this.bytes = bytes2;
    if (bytes2.subarray(0, 4).toString("ascii") !== magic) throw new TypeError(`Expected ${magic}`);
  }
  bytes;
  at = 4;
  take(n) {
    if (this.at + n > this.bytes.length) throw new TypeError("Truncated record");
    const out = this.bytes.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }
  uint(n) {
    return n === 0 ? 0n : BigInt(`0x${this.take(n).toString("hex")}`);
  }
  address() {
    return addressFromBytes(this.take(20));
  }
  num(n) {
    return Number(this.uint(n));
  }
  hex(n) {
    return this.take(n).toString("hex");
  }
  finish() {
    if (this.at !== this.bytes.length) throw new TypeError("Trailing record bytes");
  }
};
function readTerms(r) {
  return Object.freeze({
    makerFeePpm: r.num(4),
    takerFeePpm: r.num(4),
    maxMatchSteps: r.num(4),
    maxLevelsPerSide: r.num(4),
    maxOrders: r.num(4),
    maxOrdersPerOwner: r.num(4)
  });
}
function decodeSpotListingPolicyV1(bytes2) {
  const r = new Reader5(import_buffer29.Buffer.from(bytes2), "LSP1");
  const policy = Object.freeze({ revision: r.uint(8), pairFee: r.uint(16), terms: readTerms(r), maxMarkets: r.num(4) });
  r.finish();
  return policy;
}
function decodeSpotFeeTiersV1(bytes2) {
  const r = new Reader5(import_buffer29.Buffer.from(bytes2), "LFT1");
  const revision2 = r.uint(8), volumeAsset = r.hex(32);
  const tierCount = r.num(1);
  if (tierCount > MAX_FEE_TIERS2) throw new TypeError("Invalid Spot fee tiers");
  const tiers = Array.from({ length: tierCount }, () => Object.freeze({ minVolume: r.uint(16), takerMultPpm: r.num(4), makerMultPpm: r.num(4) }));
  const rebateCount = r.num(1);
  if (rebateCount > MAX_REBATE_TIERS2) throw new TypeError("Invalid Spot fee tiers");
  const rebates = Array.from({ length: rebateCount }, () => Object.freeze({ minMakerSharePpm: r.num(4), rebatePpm: r.num(4) }));
  r.finish();
  const value = Object.freeze({ revision: revision2, volumeAsset, tiers: Object.freeze(tiers), rebates: Object.freeze(rebates) });
  checkFeeTiers(value);
  if (/^0+$/.test(volumeAsset)) throw new TypeError("Invalid Spot fee tiers");
  return value;
}
function decodeSpotPairV1(bytes2) {
  const r = new Reader5(import_buffer29.Buffer.from(bytes2), "LPR1");
  const market3 = r.num(4), base = r.hex(32), quote = r.hex(32);
  const baseAtomsPerLot = r.uint(16), quoteAtomsPerTickLot = r.uint(16), minNotionalQuoteAtoms = r.uint(16);
  const terms = readTerms(r), feeAccount = r.address(), status = STATUSES[r.num(1)];
  const creator = r.address(), createdHeight = r.uint(8);
  r.finish();
  if (status === void 0) throw new TypeError("Unknown Spot pair status");
  return Object.freeze({
    market: market3,
    base,
    quote,
    baseAtomsPerLot,
    quoteAtomsPerTickLot,
    minNotionalQuoteAtoms,
    terms,
    feeAccount,
    status,
    creator,
    createdHeight
  });
}
function decodeLabsPendingV1(id3, bytes2) {
  const buffer = import_buffer29.Buffer.from(bytes2);
  const r = new Reader5(buffer, "LTP1");
  const etaMs = r.uint(8);
  const tag = r.num(1);
  let op;
  if (tag === 5) {
    op = Object.freeze({ kind: "set-spot-listing-policy", policy: decodeSpotListingPolicyV1(r.take(LISTING_POLICY_BYTES)) });
  } else if (tag === 8) {
    op = Object.freeze({ kind: "set-spot-market-fees", market: r.num(4), makerFeePpm: r.num(4), takerFeePpm: r.num(4) });
  } else if (tag === 9) {
    op = Object.freeze({ kind: "set-spot-fee-tiers", tiers: decodeSpotFeeTiersV1(r.take(buffer.length - 13)) });
  } else if (tag === 15) {
    op = Object.freeze({ kind: "set-market-limits", asset: r.take(32).toString("hex"), annual: r.uint(16), daily: r.uint(16) });
  } else if (tag === 14) {
    op = Object.freeze({ kind: "set-spot-market-lot", market: r.num(4), lotExponent: r.num(1) });
  } else if (tag === 12) {
    const asset = r.take(32).toString("hex");
    op = Object.freeze({ kind: "set-quote-quota-rate", asset, rate: Object.freeze({ numerator: r.uint(8), shift: r.num(1) }) });
  } else throw new TypeError("Unknown pending Labs change");
  r.finish();
  if (etaMs === 0n || !buffer.subarray(12).equals(encodeLabsAssetOpV1(op))) throw new TypeError("Invalid pending Labs change");
  return Object.freeze({ id: id3, etaMs, op });
}
function decodeAccountFreezesV1(bytes2) {
  const r = new Reader5(import_buffer29.Buffer.from(bytes2), "AFZ1");
  const height = r.uint(8), count2 = r.num(2);
  if (count2 === 0 || count2 > MAX_FREEZES_PER_BLOCK) throw new TypeError("Invalid account freezes");
  const accounts = Array.from({ length: count2 }, () => r.address());
  r.finish();
  if (height === 0n || accounts.some((a, i) => i > 0 && a <= accounts[i - 1])) throw new TypeError("Invalid account freezes");
  return Object.freeze({ height, accounts: Object.freeze(accounts) });
}
function decodeEvmRegisteredAssetV1(bytes2) {
  const r = new Reader5(import_buffer29.Buffer.from(bytes2), "ERG1");
  const asset = r.hex(32), token = r.address(), registrant = r.address(), created = r.address();
  const creator = /^0x0+$/.test(created) ? null : created;
  const codeHash = r.hex(32), decimals = r.num(1);
  const observationHeight = r.uint(8);
  const name = r.take(r.num(2)).toString("utf8"), symbol2 = r.take(r.num(2)).toString("utf8");
  r.finish();
  return Object.freeze({ asset, token, registrant, creator, codeHash, decimals, observationHeight, name, symbol: symbol2 });
}
var charter = (key) => import_buffer29.Buffer.concat([ascii3("CHR1"), key]);
async function readSpotListingPolicyV1(client, signal) {
  const { value } = await client.read("native", charter(ascii3("LSP1")), signal);
  return value === null ? null : decodeSpotListingPolicyV1(value);
}
async function readSpotFeeTiersV1(client, signal) {
  const { value } = await client.read("native", charter(ascii3("LFT1")), signal);
  return value === null ? null : decodeSpotFeeTiersV1(value);
}
async function readLabsPendingV1(client, from = 1n, signal) {
  const latest = (await client.read("native", charter(ascii3("LTN1")), signal)).value;
  const pending = [];
  for (let id3 = from; latest !== null && id3 <= BigInt(`0x${latest.toString("hex")}`); id3 += 1n) {
    const { value } = await client.read("native", charter(import_buffer29.Buffer.concat([ascii3("LTP1"), u2(id3, 8)])), signal);
    if (value !== null) pending.push(decodeLabsPendingV1(id3, value));
  }
  return pending;
}
async function readSpotQuoteAssetV1(client, asset, signal) {
  const { value } = await client.read("native", charter(import_buffer29.Buffer.concat([ascii3("LQA1"), fixedHexV1(asset, 32, "asset", true)])), signal);
  if (value === null) return false;
  if (value.length !== 13 || value.subarray(0, 4).toString("ascii") !== "LQA1" || value[12] > 1)
    throw new TypeError("Invalid quote asset record");
  return value[12] === 1;
}
async function readRegisteredAssetCountV1(client, signal) {
  const { value } = await client.read("native", charter(ascii3("XRC1")), signal);
  return value === null ? 0n : BigInt(`0x${value.toString("hex")}`);
}
async function readRegisteredAssetAtV1(client, sequence, signal) {
  const { value } = await client.read("native", import_buffer29.Buffer.concat([ascii3("CRG1"), u2(sequence, 8)]), signal);
  return value === null ? null : decodeEvmRegisteredAssetV1(value);
}
async function readRegisteredAssetV1(client, asset, signal) {
  const key = import_buffer29.Buffer.concat([ascii3("CRG1"), fixedHexV1(asset, 32, "asset", true)]);
  const { value } = await client.read("native", key, signal);
  return value === null ? null : decodeEvmRegisteredAssetV1(value);
}
async function readSpotPairCountV1(client, signal) {
  const { value } = await client.read("native", charter(ascii3("LPC1")), signal);
  if (value === null) return 0;
  if (value.length !== 4) throw new TypeError("Invalid Spot pair count");
  return value.readUInt32BE(0);
}
async function readSpotPairsV1(client, from = 0, limit = 256, signal) {
  if (!Number.isInteger(from) || from < 0 || !Number.isInteger(limit) || limit <= 0 || limit > 4096)
    throw new TypeError("Invalid Spot pair page");
  const count2 = await readSpotPairCountV1(client, signal);
  const tokens = /* @__PURE__ */ new Map();
  const token = (asset) => {
    let read = tokens.get(asset);
    if (read === void 0) tokens.set(asset, read = readRegisteredAssetV1(client, asset, signal));
    return read;
  };
  const pairs = [];
  for (let at = from; at < Math.min(count2, from + limit); at += 1) {
    const { value } = await client.read("native", charter(import_buffer29.Buffer.concat([ascii3("LPR1"), market2(at, "Spot market")])), signal);
    if (value === null) throw new TypeError(`Missing Spot pair ${at}`);
    const pair = decodeSpotPairV1(value);
    pairs.push(Object.freeze({ ...pair, baseToken: await token(pair.base), quoteToken: await token(pair.quote) }));
  }
  return pairs;
}
function initialSpotPolicyV1(volumeAsset, decimals, maxMarkets, book) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 28) throw new RangeError("Invalid volume decimals");
  const unit = 10n ** BigInt(decimals);
  const fee = 10000n * 10n ** 18n;
  const levels = [
    [0, 700, 400],
    [5e6, 600, 300],
    [25e6, 500, 200],
    [1e8, 400, 100],
    [5e8, 350, 0],
    [2e9, 300, 0],
    [7e9, 250, 0]
  ];
  const tiers = levels.map(([volume, taker, maker]) => ({
    minVolume: BigInt(volume) * unit,
    takerMultPpm: Math.ceil(taker * PPM / 700),
    makerMultPpm: maker * 2500
  }));
  const rebates = [5e3, 15e3, 3e4].map((minMakerSharePpm, i) => ({ minMakerSharePpm, rebatePpm: (i + 1) * 10 }));
  const ops = [
    { kind: "set-registration-fee", amount: fee },
    { kind: "set-spot-listing-policy", policy: {
      revision: 1n,
      pairFee: fee,
      maxMarkets,
      terms: { ...book, makerFeePpm: 400, takerFeePpm: 700 }
    } },
    { kind: "set-spot-fee-tiers", tiers: { revision: 1n, volumeAsset, tiers, rebates } },
    { kind: "set-market-limits", asset: volumeAsset, annual: 1000000n * unit, daily: 3000n * unit }
  ];
  for (const op of ops) encodeLabsAssetControlV1(1n, op);
  return ops;
}
async function readMarketTermV1(client, request, signal) {
  const key = marketTermKeyV1(request);
  const { height, value } = await client.read(request.domain, key, signal);
  return value === null ? null : decodeMarketTermV1(request.domain, height, value);
}
function marketTermKeyV1(request) {
  return request.domain === "spot" ? import_buffer29.Buffer.concat([ascii3("SLV1"), u2(BigInt(request.market), 4)]) : import_buffer29.Buffer.concat([ascii3("PTY1"), fixedHexV1(request.market, 32, "market", true)]);
}
function decodeMarketTermV1(domain, height, value) {
  const r = new ExactNativeReaderV3(import_buffer29.Buffer.from(value));
  const startMs = r.u64(), renewalStartMs = r.u64(), endMs = r.u64();
  const annual = r.u128(), volume = r.u128(), nextAnnual = r.u128();
  if (startMs >= renewalStartMs || renewalStartMs >= endMs || annual === 0n || nextAnnual && volume < annual)
    throw new TypeError("Invalid market term");
  const term = { height, startMs, renewalStartMs, endMs, annual, volume, prepaid: nextAnnual !== 0n, nextAnnual };
  if (domain === "perp") {
    r.finish();
    return { ...term, domain };
  }
  const sinceMs = r.uleb(64), daily = r.uleb(128), nextDaily = r.uleb(128), lastDay = r.uleb(64);
  const buckets = Array.from({ length: 4 }, () => r.uleb(128));
  const multiplier = r.u8();
  r.finish();
  if (!!nextDaily !== term.prepaid || !daily || sinceMs > startMs || multiplier !== 1 && multiplier !== 3)
    throw new TypeError("Invalid Spot market term");
  return { ...term, domain, sinceMs, daily, nextDaily, lastDay, buckets, multiplier };
}

// src/products/public-views.ts
var import_buffer30 = __toESM(require_buffer(), 1);
function reader2(bytes2, tag) {
  const r = new ExactNativeReaderV3(import_buffer30.Buffer.from(bytes2));
  if (!r.take(tag.length).equals(import_buffer30.Buffer.from(tag, "latin1")))
    throw new TypeError(`Invalid ${tag} view`);
  return r;
}
function count(r, n, minimumBytes) {
  if (!Number.isSafeInteger(n) || n < 0 || n > (r.bytes.length - r.offset) / minimumBytes)
    throw new TypeError("Invalid view count");
  return n;
}
function decodePerpMarketCatalogV1(bytes2) {
  const r = reader2(bytes2, "PMI1"), height = r.u64();
  const markets = Array.from({ length: count(r, r.u32(), 263) }, () => {
    const m = reader2(r.take(r.u32()), "PMSP\0");
    const dexId = m.u64(), market3 = m.take(32).toString("hex"), revision2 = m.u64();
    const rawSymbol = m.take(16), symbol2 = rawSymbol.toString("ascii").replace(/\0+$/, "");
    if (!/^[A-Z0-9]{1,16}$/.test(symbol2)) throw new TypeError("Invalid market symbol");
    const settlementAsset = m.take(32).toString("hex"), settlementDecimals = m.u8();
    const lotSize = m.u64(), minimumOrderLots = m.u64(), tickSizeAtoms = m.u128(), contractMultiplierAtoms = m.u128(), priceScaleAtoms = m.u128();
    const oracleGeneration = m.u64(), oracleConfig = m.take(32).toString("hex"), externalInstrument = m.take(32).toString("hex"), feeRecipient = m.account();
    if (settlementDecimals > 38 || [
      revision2,
      lotSize,
      minimumOrderLots,
      tickSizeAtoms,
      contractMultiplierAtoms,
      priceScaleAtoms,
      oracleGeneration
    ].some((v) => v === 0n))
      throw new TypeError("Invalid market units");
    const margin = reader2(m.take(m.u16()), "");
    const tiers = Array.from({ length: count(margin, margin.u8(), 18) }, () => ({
      lowerBoundAtoms: margin.u128(),
      maximumLeverage: margin.u16()
    }));
    margin.finish();
    if (!tiers.length || tiers.some((t) => t.maximumLeverage === 0))
      throw new TypeError("Invalid margin tiers");
    const fees = reader2(m.take(m.u16()), ""), makerPpm = fees.u32(), takerPpm = fees.u32();
    fees.finish();
    if (makerPpm > 1e6 || takerPpm > 1e6) throw new TypeError("Invalid fees");
    const funding = reader2(m.take(m.u16()), "");
    const sampleRounds = funding.u64(), epochRounds = funding.u64(), referenceRounds = funding.u64();
    funding.take(14);
    funding.finish();
    m.finish();
    return {
      dexId,
      market: market3,
      revision: revision2,
      symbol: symbol2,
      settlementAsset,
      settlementDecimals,
      lotSize,
      minimumOrderLots,
      tickSizeAtoms,
      contractMultiplierAtoms,
      priceScaleAtoms,
      oracleGeneration,
      oracleConfig,
      externalInstrument,
      feeRecipient,
      tiers,
      makerPpm,
      takerPpm,
      sampleRounds,
      epochRounds,
      referenceRounds
    };
  });
  r.finish();
  if (new Set(markets.map((m) => m.market)).size !== markets.length)
    throw new TypeError("Duplicate market identity");
  return { height, markets };
}
function decodePerpDexCatalogV1(bytes2) {
  const r = reader2(bytes2, "PDI2"), height = r.u64();
  const dexes = Array.from({ length: count(r, r.u32(), 112) }, () => {
    const dexId = r.u64();
    if (r.take(4).toString("ascii") !== "PDX3" || dexId === 0n)
      throw new TypeError("Invalid DEX record");
    const name = decodePerpDexNameV1(r.take(8)), creator = r.account(), stakeAtoms = r.u128(), requiredStakeAtoms = r.u128(), feeShareBps = r.u16(), liveMarkets = r.u16(), unlockHeight = r.u64(), oracleUpdater = r.account(), oracleTimeMs = r.u64(), finesToday = { finedBps: r.u16(), outages: r.u16() };
    if (finesToday.finedBps > 1e4 || feeShareBps > 3e4 || requiredStakeAtoms === 0n) throw new TypeError("Invalid DEX record");
    return {
      dexId,
      name,
      creator,
      stakeAtoms,
      requiredStakeAtoms,
      feeShareBps,
      liveMarkets,
      /** 0 active, 1 paid and closed, otherwise the earliest exit claim height. */
      unlockHeight,
      oracleUpdater,
      oracleTimeMs,
      /** What the chain fined the dex's stake so far today (at most the daily cap, 5% by default) and its creator-feed outages today. */
      finesToday
    };
  });
  r.finish();
  if (new Set(dexes.map((d) => d.dexId)).size !== dexes.length)
    throw new TypeError("Duplicate DEX identity");
  if (new Set(dexes.map((d) => d.name)).size !== dexes.length)
    throw new TypeError("Duplicate DEX name");
  return { height, dexes };
}
function decodeSpotDepthV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer30.Buffer.from(bytes2));
  const side2 = () => Array.from({ length: count(r, Number(r.uleb(16)), 3) }, () => ({
    priceTicks: r.uleb(64),
    sizeLots: r.uleb(128),
    orders: r.uleb(32)
  }));
  const bids = side2(), asks = side2();
  r.finish();
  return { bids, asks };
}
function decodeSpotOpenOrdersV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer30.Buffer.from(bytes2));
  const orders = Array.from({ length: count(r, Number(r.uleb(32)), 7) }, () => {
    const oid = r.uleb(64), side2 = r.u8(), priceTicks = r.uleb(64), remainingLots = r.uleb(64), sequence = r.uleb(64);
    if (side2 > 1) throw new TypeError("Invalid order side");
    const cloidTag = r.u8();
    if (cloidTag > 1) throw new TypeError("Invalid cloid flag");
    const cloid = cloidTag ? r.u128() : null;
    const expiryTag = r.u8();
    if (expiryTag > 1) throw new TypeError("Invalid expiry flag");
    const expiryHeight = expiryTag ? r.uleb(64) : null;
    return {
      oid,
      side: side2 === 0 ? "buy" : "sell",
      priceTicks,
      remainingLots,
      sequence,
      cloid,
      expiryHeight
    };
  });
  r.finish();
  return orders;
}
function decodeSpotOpenOrdersPageV1(bytes2) {
  const b = import_buffer30.Buffer.from(bytes2);
  if (b.length < 75 || b.length > 74 + 2 + 200 * 69 || !b.subarray(0, 4).equals(import_buffer30.Buffer.from("OPG1"))) throw new TypeError("Invalid Spot order page");
  const account = addressFromBytes(b.subarray(4, 24)), market3 = b.readUInt32BE(24), offset = b.readUInt32BE(28), limit = b.readUInt16BE(32), total = b.readBigUInt64BE(34), digest = b.subarray(42, 74).toString("hex");
  const orders = decodeSpotOpenOrdersV1(b.subarray(74));
  const remaining = total - BigInt(offset), expected = remaining < 0n ? 0n : remaining < BigInt(limit) ? remaining : BigInt(limit);
  if (/^0x0{40}$/.test(account) || limit < 1 || limit > 200 || total > 0xffffffffn || BigInt(orders.length) !== expected) throw new TypeError("Incomplete Spot order page");
  orders.forEach((order2, i) => {
    if (order2.priceTicks === 0n || order2.remainingLots === 0n || i > 0 && orders[i - 1].oid >= order2.oid) throw new TypeError("Invalid Spot page order");
  });
  const end = offset + orders.length;
  return { account, market: market3, offset, limit, total, digest, nextOffset: BigInt(end) < total ? end : null, orders };
}

// src/gateway/history.ts
var HistoryClientV1 = class {
  constructor(url, identity, fetchImpl = fetch) {
    this.identity = identity;
    this.fetchImpl = fetchImpl;
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash)
      throw new TypeError("Invalid history URL");
    this.url = parsed.href.replace(/\/$/, "");
  }
  identity;
  fetchImpl;
  url;
  async get(path) {
    const res = await this.fetchImpl(`${this.url}/history/v1/${path}`, {
      signal: AbortSignal.timeout(3e4)
    });
    if (!res.ok) throw new Error(`History ${res.status}: ${path}`);
    const text = await res.text();
    if (text.length > 17 * 1024 * 1024) throw new Error("History page exceeds limit");
    return JSON.parse(text);
  }
  async head() {
    const h = await this.get("head");
    for (const n of [h.decided, h.executed, h.index_from, h.indexed])
      if (!Number.isSafeInteger(n) || n < 0) throw new Error("Invalid history head");
    if (h.indexed > h.executed || h.executed > h.decided)
      throw new Error("Inconsistent history head");
    return h;
  }
  async block(height) {
    if (!Number.isSafeInteger(height) || height < 1) throw new TypeError("Invalid history height");
    let first;
    let from = 0;
    const items = [];
    do {
      const b = await this.get(
        `blocks/${height}/execution?from=${from}&limit=500`
      );
      if (b.version !== 1 || b.height !== height || b.offset !== from || !Number.isSafeInteger(b.time_ms) || !Number.isSafeInteger(b.records) || b.records < 0 || b.records > 1e7 || !Array.isArray(b.items))
        throw new Error("Invalid execution header");
      if (b.chain_domain !== this.identity.chainDomain || b.protocol_domain !== this.identity.protocolDomain)
        throw new Error("History network mismatch");
      for (const hash of [b.value_id, b.parent, b.root, ...b.domain_roots])
        if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid execution hash");
      if (first && ["value_id", "parent", "root", "records", "time_ms"].some(
        (k) => first[k] !== b[k]
      ))
        throw new Error("History changed during pagination");
      first ??= b;
      for (const row of b.items) {
        if (row.ordinal !== items.length || !["receipt", "transfer", "projection"].includes(row.kind))
          throw new Error("Non-contiguous execution records");
        if (row.kind === "receipt") {
          const r = row.receipt;
          if (!Number.isInteger(r.module) || !["batch", "intent", "system"].includes(r.source.kind) || r.applied === void 0 === (r.rejected === void 0))
            throw new Error("Invalid execution receipt");
          for (const hex of [r.frame, r.applied])
            if (hex != null && !/^(?:[a-f0-9]{2})*$/.test(hex))
              throw new Error("Invalid execution bytes");
          if (r.id !== null && !/^[a-f0-9]{64}$/.test(r.id)) throw new Error("Invalid action id");
        } else if (row.kind === "projection") {
          if (row.projection.module !== 200 || ![1, 2, 3, 4].includes(row.projection.type) || !/^[a-f0-9]{40}$/.test(row.projection.account) || !/^(?:[a-f0-9]{2})+$/.test(row.projection.data))
            throw new Error("Invalid business projection");
        } else if (!/^[a-f0-9]{40}$/.test(row.transfer.account) || !/^[a-f0-9]{64}$/.test(row.transfer.asset) || !/^\d+$/.test(row.transfer.amount))
          throw new Error("Invalid execution transfer");
        items.push(row);
      }
      if (b.next !== null && (b.next !== items.length || b.next <= from || b.next >= b.records))
        throw new Error("Invalid execution cursor");
      if (b.next === null) break;
      from = b.next;
    } while (true);
    if (items.length !== first.records) throw new Error("Incomplete execution block");
    return { ...first, items, offset: 0, next: null };
  }
};

// src/products/spot-offbook.ts
var import_buffer31 = __toESM(require_buffer(), 1);
var HEADER_BYTES2 = 74;
var MIN_ROW_BYTES = 34;
var MAX_ROW_BYTES = 192;
var ZERO_ACCOUNT = `0x${"00".repeat(20)}`;
function check(ok) {
  if (!ok) throw new TypeError("Invalid Spot off-book view");
}
function option(r) {
  const tag = r.u8();
  check(tag <= 1);
  return tag ? r.uleb(64) : null;
}
function order(r) {
  const id3 = r.uleb(64), account = r.account(), market3 = Number(r.uleb(32));
  const sideTag = r.u8(), sizeLots = r.uleb(64), cloidTag = r.u8();
  check(sideTag <= 1 && cloidTag <= 1 && id3 > 0n);
  const cloid = cloidTag ? r.u128() : null;
  const expiryHeight = option(r), parent = option(r), oco = option(r), stateTag = r.u8(), kindTag = r.u8();
  check(
    stateTag <= 2 && (parent === null || parent > 0n) && (oco === null || oco > 0n && oco !== id3)
  );
  const state = ["waiting", "armed", "running"][stateTag];
  const common = {
    id: id3,
    account,
    market: market3,
    side: sideTag === 0 ? "buy" : "sell",
    sizeLots,
    cloid,
    expiryHeight,
    parent,
    oco,
    state
  };
  if (kindTag === 1) {
    const triggerTag2 = r.u8(), triggerPriceTicks2 = r.uleb(64), childTag = r.u8();
    check(triggerTag2 <= 1 && childTag <= 1 && triggerPriceTicks2 > 0n && state !== "running");
    const limitPriceTicks2 = childTag ? r.uleb(64) : null;
    const tifTag = childTag ? r.u8() : null;
    check(limitPriceTicks2 !== 0n && (tifTag === null || tifTag <= 3));
    check(state === "waiting" ? parent !== null : sizeLots > 0n);
    return {
      ...common,
      kind: "trigger",
      trigger: triggerTag2 === 0 ? "stop" : "take",
      triggerPriceTicks: triggerPriceTicks2,
      limitPriceTicks: limitPriceTicks2,
      timeInForce: tifTag === null ? null : ["gtc", "ioc", "fok", "alo"][tifTag],
      holdAtoms: r.uleb(128)
    };
  }
  check(
    kindTag === 2 && state !== "waiting" && sizeLots > 0n && parent === null && oco === null && expiryHeight === null
  );
  const durationSeconds = Number(r.uleb(32)), randomizeTag = r.u8(), triggerTag = r.u8();
  check(
    durationSeconds >= 300 && durationSeconds <= 604800 && randomizeTag <= 1 && triggerTag <= 2
  );
  const triggerPriceTicks = triggerTag ? r.uleb(64) : null, limitPriceTicks = option(r);
  const startMs = r.uleb(64), slices = Number(r.uleb(32)), nextIndex = Number(r.uleb(32)), filledLots = r.uleb(64), nextMs = r.uleb(64);
  check(triggerPriceTicks !== 0n && limitPriceTicks !== 0n && filledLots <= sizeLots);
  if (state === "armed")
    check(
      triggerTag !== 0 && startMs === 0n && slices === 0 && nextIndex === 0 && filledLots === 0n && nextMs === 0n
    );
  else check(slices >= 1 && slices <= 1e3 && nextIndex < slices && nextMs >= startMs);
  return {
    ...common,
    kind: "twap",
    durationSeconds,
    randomize: randomizeTag === 1,
    trigger: triggerTag === 0 ? null : triggerTag === 1 ? "stop" : "take",
    triggerPriceTicks,
    limitPriceTicks,
    startMs,
    slices,
    nextIndex,
    filledLots,
    nextMs,
    holdAtoms: r.uleb(128)
  };
}
var through = (numerator, denominator, percent) => {
  const price = numerator * (100n + percent) / (denominator * 100n);
  return spotPriceToTickV1(price > 0n ? price : 1n, "down");
};
function spotOffbookNeedV1(order2, pair, quotes) {
  const lots = order2.sizeLots - (order2.kind === "twap" ? order2.filledLots ?? 0n : 0n);
  if (order2.side === "sell") return lots * pair.baseAtomsPerLot;
  const price = order2.limitPriceTicks ?? (order2.kind === "trigger" ? order2.triggerPriceTicks === null ? null : through(order2.triggerPriceTicks, 1n, 10n) : quotes === void 0 ? null : through(quotes, 2n, 3n));
  if (price === null) return null;
  const notional = price * lots * pair.quoteAtomsPerTickLot;
  const ppm = BigInt(Math.max(pair.terms.makerFeePpm, pair.terms.takerFeePpm)) * BigInt(pair.multiplier);
  return notional + (notional * ppm + 999999n) / 1000000n;
}
function decodeSpotOffbookV1(bytes2) {
  const r = new ExactNativeReaderV3(import_buffer31.Buffer.from(bytes2)), n = Number(r.uleb(32));
  check(n <= (r.bytes.length - r.offset) / MIN_ROW_BYTES);
  const orders = Array.from({ length: n }, () => order(r));
  r.finish();
  orders.forEach((o, i) => check(i === 0 || orders[i - 1].id < o.id));
  return orders;
}
function decodeSpotOffbookPageV1(bytes2) {
  const b = import_buffer31.Buffer.from(bytes2);
  check(
    b.length >= HEADER_BYTES2 + 1 && b.length <= HEADER_BYTES2 + 2 + 200 * MAX_ROW_BYTES && b.subarray(0, 4).equals(import_buffer31.Buffer.from("OBP1"))
  );
  const account = addressFromBytes(b.subarray(4, 24)), market3 = b.readUInt32BE(24), offset = b.readUInt32BE(28), limit = b.readUInt16BE(32), total = b.readBigUInt64BE(34), digest = b.subarray(42, 74).toString("hex");
  const orders = decodeSpotOffbookV1(b.subarray(HEADER_BYTES2)), remaining = total - BigInt(offset);
  const expected = remaining < 0n ? 0n : remaining < BigInt(limit) ? remaining : BigInt(limit);
  check(account !== ZERO_ACCOUNT && limit >= 1 && limit <= 200 && total <= 0xffffffffn && BigInt(orders.length) === expected);
  orders.forEach((o) => check(o.account === account && o.market === market3));
  const end = offset + orders.length;
  return {
    account,
    market: market3,
    offset,
    limit,
    total,
    digest,
    nextOffset: BigInt(end) < total ? end : null,
    orders
  };
}

// src/products/perp-user-page.ts
var import_buffer32 = __toESM(require_buffer(), 1);
var PERP_USER_CATEGORIES = ["scopes", "orders", "conditions", "protections"];
function check2(ok) {
  if (!ok) throw new TypeError("Invalid Perp user page");
}
function perpUserPageKeyV1(account, category, offset, limit) {
  const c = PERP_USER_CATEGORIES.indexOf(category);
  check2(
    c >= 0 && Number.isInteger(offset) && offset >= 0 && offset <= 4294967295 && Number.isInteger(limit) && limit >= 1 && limit <= 200
  );
  const out = import_buffer32.Buffer.alloc(31);
  out.write("UPG1");
  accountBytes(account).copy(out, 4);
  out[24] = c;
  out.writeUInt32BE(offset, 25);
  out.writeUInt16BE(limit, 29);
  return out;
}
function decodePerpUserPageV1(bytes2) {
  const b = import_buffer32.Buffer.from(bytes2);
  check2(
    b.length >= 87 && b.length <= 87 + 200 * 320 && b.subarray(0, 4).equals(import_buffer32.Buffer.from("UPG1")) && b.subarray(67, 71).equals(import_buffer32.Buffer.from("PUS2"))
  );
  const account = addressFromBytes(b.subarray(4, 24)), category = PERP_USER_CATEGORIES[b[24]], offset = b.readUInt32BE(25), limit = b.readUInt16BE(29), total = BigInt(b.readUInt32BE(31)), digest = b.subarray(35, 67).toString("hex");
  check2(category !== void 0 && !/^0x0+$/.test(account) && limit >= 1 && limit <= 200);
  const view = decodePerpUserViewV1(b.subarray(67));
  const remaining = total - BigInt(offset), expected = remaining < 0n ? 0n : remaining < BigInt(limit) ? remaining : BigInt(limit);
  check2(
    BigInt(view[category].length) === expected && PERP_USER_CATEGORIES.every((c) => c === category || view[c].length === 0)
  );
  const unique = (values) => check2(new Set(values).size === values.length);
  unique(view.scopes.map((s) => s.scope));
  unique(view.orders.map((o) => o.order));
  unique(view.conditions.map((c) => c.condition));
  unique(view.protections.map((p) => p.market));
  for (const s of view.scopes) {
    check2(s.generation > 0n && s.revision > 0n && s.leverage > 0 && s.positions.length <= 1);
    for (const p of s.positions)
      check2(p.market === s.market && p.generation === s.generation && p.leverage > 0);
  }
  for (const o of view.orders)
    check2(
      o.generation > 0n && o.priceTicks > 0n && o.originalLots > 0n && o.remainingLots > 0n && o.remainingLots <= o.originalLots && o.revision > 0n
    );
  for (const c of view.conditions)
    check2(
      c.thresholdAtoms > 0n && c.executionPriceAtoms > 0n && (c.quantityLots === void 0 || c.quantityLots > 0n) && c.revision > 0n && c.controlRevision > 0n && !/^0+$/.test(c.incarnation)
    );
  const end = offset + view[category].length;
  return {
    account,
    category,
    offset,
    limit,
    total,
    digest,
    nextOffset: BigInt(end) < total ? end : null,
    view
  };
}

// src/products/perp-margin-page.ts
var import_buffer33 = __toESM(require_buffer(), 1);
var PERP_MARGIN_CATEGORIES = ["configs", "scopes", "members", "pools", "risks"];
function check3(ok) {
  if (!ok) throw new TypeError("Invalid Perp margin page");
}
function perpMarginPageKeyV1(account, category, offset, limit) {
  const c = PERP_MARGIN_CATEGORIES.indexOf(category);
  check3(
    c >= 0 && Number.isInteger(offset) && offset >= 0 && offset <= 4294967295 && Number.isInteger(limit) && limit >= 1 && limit <= 50
  );
  const out = import_buffer33.Buffer.alloc(31);
  out.write("APG1");
  accountBytes(account).copy(out, 4);
  out[24] = c;
  out.writeUInt32BE(offset, 25);
  out.writeUInt16BE(limit, 29);
  return out;
}
function decodePerpMarginPageV1(bytes2) {
  const b = import_buffer33.Buffer.from(bytes2);
  check3(
    b.length >= 96 && b.length <= 96 + 50 * 2048 && b.subarray(0, 4).equals(import_buffer33.Buffer.from("APG1")) && b.subarray(67, 71).equals(import_buffer33.Buffer.from("PAG4"))
  );
  const account = addressFromBytes(b.subarray(4, 24)), category = PERP_MARGIN_CATEGORIES[b[24]], offset = b.readUInt32BE(25), limit = b.readUInt16BE(29), total = BigInt(b.readUInt32BE(31)), digest = b.subarray(35, 67).toString("hex");
  check3(category !== void 0 && !/^0x0+$/.test(account) && limit >= 1 && limit <= 50);
  const view = decodePerpAgentsV1(b.subarray(67)), remaining = total - BigInt(offset), expected = remaining < 0n ? 0n : remaining < BigInt(limit) ? remaining : BigInt(limit);
  check3(
    BigInt(view[category].length) === expected && PERP_MARGIN_CATEGORIES.every((c) => c === category || view[c].length === 0)
  );
  const end = offset + view[category].length;
  return {
    account,
    category,
    offset,
    limit,
    total,
    digest,
    nextOffset: BigInt(end) < total ? end : null,
    view
  };
}
export {
  ADDRESS_BYTES,
  AGENT_CANCEL,
  AGENT_KEY_ID_BYTES_V1,
  AGENT_TRADE,
  APPROVE_BUILDER_ACTION,
  CANCEL_TWAP_ACTION,
  CHAIN_RULES_KEY_V1,
  CHAIN_RULES_NEXT_KEY_V1,
  COUNCIL_HOLD_HEIGHTS,
  CREATE_DEX_ACTION,
  CREATE_MARKET_ACTION,
  DEFAULT_TAKEOVER_MAX_LOSS_BPS,
  DEX_ORACLE_INTERVAL_MS,
  DONATE_INSURANCE_ACTION,
  EVM_BLOCK_BODY_MAXIMUM_BYTES_V1,
  GRANT_DEX_NAME_ACTION,
  HALT_MARKET_ACTION,
  HistoryClientV1,
  INITIALIZE_POOL_RISK_ACTION,
  KEY_SCHEMES_V1,
  LABS_TIMELOCK_MS,
  LIST_MARKET_ACTION,
  LIST_OFFICIAL_MARKET_ACTION,
  LaneGatewayClientV3,
  LaneGatewayErrorV3,
  MARGIN_TRANSITION_ACTION,
  MARGIN_TRANSITION_NOTICE_HEIGHTS,
  MARKET_FEE_MIN_INTERVAL_HEIGHTS,
  MARKET_FEE_NOTICE_HEIGHTS,
  MAX_AGENTS_V1,
  MAX_AGENT_LIFETIME_MS_V1,
  MAX_AGENT_MARKETS,
  MAX_BUILDER_FEE_PPM,
  MAX_DEX_MARK_PRICES,
  MAX_LANE_ACTION_BYTES_V1,
  MAX_LANE_UNSIGNED_BYTES_V1,
  MAX_MARKET_FEE_PPM,
  MAX_MULTISIG_MEMBERS_V1,
  MAX_NATIVE_INTENT_BYTES_V2,
  MAX_NATIVE_LANE_ACTION_BYTES_V3,
  MAX_NATIVE_QUORUM_FRAME_BYTES,
  MAX_NATIVE_SPOT_OPS_PER_ACTION_V3,
  MAX_PERP_DEX_NAME,
  MAX_REBATE_TIERS,
  MAX_SHARED_DEXES,
  MAX_SPOT_PAIRS,
  MAX_SUBACCOUNTS_V1,
  MAX_TWAP_SLICES,
  MAX_VAULT_ASSETS,
  MIN_SHARED_DEXES,
  NATIVE_CONTROL_KINDS_V2,
  NATIVE_GAS_POLICY_KEY_V1,
  NATIVE_INTENT_RULES_KEY_V2,
  NO_LANE_SIGNATURE_V1,
  PAUSE_MARKET_ACTION,
  PERP_ACTION_REJECTIONS_V1,
  PERP_ALL_MARKETS,
  PERP_BOOK_LEVELS,
  PERP_CANDLE_INTERVALS,
  PERP_LEG_REJECTIONS_V3,
  PERP_LEVERAGE_REASONS,
  PERP_MARGIN_CATEGORIES,
  PERP_MARKET_PAGE,
  PERP_MARKET_POLICY_KINDS,
  PERP_NOTICE_HEIGHTS,
  PERP_OPENING_STATES,
  PERP_ORACLE_FEEDS_PAGE,
  PERP_ORDER_STATUS_KEPT,
  PERP_POLICY_AGENT,
  PERP_PRICE_LAYERS,
  PERP_REJECT_AT_LEG,
  PERP_RISK_PARAMS_DEFAULT,
  PERP_STREAM_MAX_MARKETS,
  PERP_TRADES_KEPT,
  PERP_USER_CATEGORIES,
  PERP_VIEW_HISTORY_READ,
  PLACE_TWAP_ACTION,
  POS_VALIDATORS_PAGE_MAX_V1,
  POS_VALIDATOR_ENTRY_BYTES_V1,
  PROTECTED_ROLES_KEY_V3,
  PROTECTED_ROLES_V3,
  PROTOCOL_ADDRESSES,
  PUBLISH_MARKET_POLICY_ACTION,
  PUBLISH_MARKET_SPEC_ACTION,
  RENEW_MARKET_ACTION,
  REQUEST_VAULT_WITHDRAWAL_ACTION,
  SET_AGENT_PERMISSIONS_ACTION,
  SET_ASSET_CONFIG_ACTION,
  SET_BOOK_GRANT_ACTION,
  SET_CROSS_ELIGIBLE_ACTION,
  SET_CROSS_THRESHOLDS_ACTION,
  SET_DEX_FEE_SHARE_ACTION,
  SET_DEX_ORACLE_ACTION,
  SET_DEX_ORACLE_UPDATER_ACTION,
  SET_DEX_POLICY_ACTION,
  SET_DEX_TAKEOVER_ACTION,
  SET_FEE_SCHEDULE_ACTION,
  SET_MARKET_MARGIN_ACTION,
  SET_MARKET_ORACLE_ACTION,
  SET_OI_POLICY_ACTION,
  SET_ORACLE_FEED_ACTION,
  SET_REFERRER_ACTION,
  SET_RISK_PARAMS_ACTION,
  SET_SHARED_CROSS_ACTION,
  SET_VALIDATOR_ORACLE_POLICY_ACTION,
  SHARED_POOL_DEX,
  SPOT_OWNER_AGENT,
  SPOT_PRICE_DECIMALS,
  SPOT_PRICE_DIGITS,
  SPOT_REJECTIONS_V1,
  TRANSFER_POOL_CASH_ACTION,
  TREASURY_PENDING_LIMIT_V1,
  TREASURY_ROLES_V1,
  UNSTAKE_ACTION,
  WITHDRAW_CHANGE_ACTION,
  accountBytes,
  accountOwnerV1,
  actionDigestV1,
  actionTypedDataV1,
  addressBytes,
  addressFromBytes,
  agentKeyIdV1,
  agentPossessionDigestV1,
  agentPossessionV1,
  assemblePerpLanePolicyV2,
  assembleSignedNativeIntentV2,
  assembleSpotOwnerFrameV1,
  availabilityKeyBindingBytesV1,
  availabilityKeyPossessionBytesV1,
  canonicalMultisigV1,
  chainRulesSuccessorErrorV1,
  checksumAddress,
  consensusKeyPossessionBytesV1,
  councilAccountHoldKeyV1,
  councilPairHoldKeyV1,
  decodeAccountFreezesV1,
  decodeChainRulesV1,
  decodeCouncilHoldV1,
  decodeEvmBlockDescriptorV1,
  decodeEvmExecutionContextV1,
  decodeEvmReceiptV1,
  decodeEvmRegisteredAssetV1,
  decodeEvmSettlementV1,
  decodeHydoTransferReceiptV1,
  decodeKeyProofV1,
  decodeLabsPendingV1,
  decodeMarketTermV1,
  decodeMultisigV1,
  decodeNativeAccountModeV1,
  decodeNativeAccountViewV1,
  decodeNativeAgentSlotV1,
  decodeNativeGasPolicyV1,
  decodeNativeIntentRulesV2,
  decodeNativeLedgerRevisionV1,
  decodeNativeSignerNoncesV1,
  decodeNativeSpotActionV3,
  decodeNativeSpotFeesV3,
  decodeNativeSpotQuotaV1,
  decodePerpActionResultV1,
  decodePerpAgentsV1,
  decodePerpAppliedV1,
  decodePerpBookV1,
  decodePerpCandlesV1,
  decodePerpCollateralLegV5,
  decodePerpCreateMarketV5,
  decodePerpDexCatalogV1,
  decodePerpDexNameV1,
  decodePerpDexOracleV1,
  decodePerpDexPolicyV1,
  decodePerpFeesV1,
  decodePerpFillsV1,
  decodePerpFundingV1,
  decodePerpLaneAdminBodyV2,
  decodePerpLaneAdminV1,
  decodePerpLaneBusinessV1,
  decodePerpLaneFrameV2,
  decodePerpMarginPageV1,
  decodePerpMarketCatalogV1,
  decodePerpMarketContextsV1,
  decodePerpMarketFundingV1,
  decodePerpMarketPolicyPublicationV1,
  decodePerpMarketSpecV1,
  decodePerpOracleFeedsV1,
  decodePerpOracleV1,
  decodePerpOrderStatusV1,
  decodePerpPendingChangesV1,
  decodePerpPoolRiskPolicyV1,
  decodePerpRiskParamsV1,
  decodePerpRiskRecordV1,
  decodePerpStreamFrameV1,
  decodePerpTradesV1,
  decodePerpUserPageV1,
  decodePerpUserViewV1,
  decodePerpVaultV1,
  decodePosEpochReadV1,
  decodePosRevisionReadV1,
  decodePosValidatorReadV1,
  decodePosValidatorsReadV1,
  decodeProtectedRoleSlotV3,
  decodeProtectedRolesV3,
  decodeQuoteQuotaRateV1,
  decodeSchemeKeyV1,
  decodeSpotActionResultV1,
  decodeSpotDepthV1,
  decodeSpotEffectsV1,
  decodeSpotFeeTiersV1,
  decodeSpotListingPolicyV1,
  decodeSpotOffbookPageV1,
  decodeSpotOffbookV1,
  decodeSpotOpenOrdersPageV1,
  decodeSpotOpenOrdersV1,
  decodeSpotPairV1,
  decodeTreasuryQueueV1,
  decodeTreasuryResultV1,
  decodeValidatorKeyReadV1,
  deriveEvmBlockBodyReferenceV1,
  ed25519ActionMessageV1,
  ed25519Address,
  encodeApproveAgentV1,
  encodeChainRulesUpgradeV1,
  encodeChainRulesV1,
  encodeCouncilControlV1,
  encodeCreateSpotMarketV1,
  encodeKeyProofV1,
  encodeLabsAssetControlV1,
  encodeMultisigV1,
  encodeNativeAvailabilityKeyV1,
  encodeNativeConsensusKeyV1,
  encodeNativeOracleKeyV1,
  encodeNativeSpotActionV3,
  encodePerpCreateMarketV5,
  encodePerpLaneAdminV1,
  encodePerpLaneBodyV2,
  encodePerpLaneBusinessV1,
  encodePerpMarketPolicyPublicationV1,
  encodePerpMarketPolicyV1,
  encodePerpMarketSpecV1,
  encodePerpPoolRiskPolicyV1,
  encodePerpPoolV1,
  encodePerpRiskParamsV1,
  encodeProtectedRoleControlV3,
  encodeQuoteQuotaRateV1,
  encodeSchemeKeyV1,
  encodeSchemeSignatureV1,
  encodeSetSubAccountV1,
  encodeSpotFeeTiersV1,
  encodeSpotListingPolicyV1,
  encodeTreasuryTransferV1,
  fnDsa512Address,
  fnDsa512KeyPair,
  fnDsa512Sign,
  fnDsa512SignerV1,
  fnDsa512Verify,
  formatPerpMarketNameV1,
  initialSpotPolicyV1,
  inspectLaneFrameV1,
  inspectNativeHistoryRequestV3,
  inspectNativeIntentV2,
  inspectNativeSignedRequestV3,
  inspectNativeSpotSubmissionV3,
  inspectPerpLaneSubmissionV1,
  inspectSignedNativeIntentV2,
  isPerpDexNameV1,
  isProtocolAddress,
  isReservedPerpDexNameV1,
  isTerminalLaneStatusV3,
  keccak256,
  keyProofAddressV1,
  keyProofMessageV1,
  keyProofSignerV1,
  keyProofV1,
  laneActionIdV1,
  laneActionIdV3,
  lastRulesCancelHeightV1,
  marketTermKeyV1,
  mlDsa65Address,
  mlDsa65SignerV1,
  nativeAccountModeKeyV1,
  nativeAccountViewKeyV1,
  nativeAgentAuthorizedV1,
  nativeAgentLiveV1,
  nativeAgentSlotKeyV1,
  nativeIntentTypedDataV2,
  nativeLaneSizeAllowed,
  nativeLedgerRevisionKeyV1,
  nativeLegIdV3,
  nativePerpLaneSigningDigestV1,
  nativePerpLegV5,
  nativeSignerNoncesKeyV1,
  nativeSpotDepthKeyV3,
  nativeSpotFeesKeyV3,
  nativeSpotOffbookKeyV3,
  nativeSpotOffbookPageKeyV1,
  nativeSpotOpenOrdersKeyV3,
  nativeSpotOpenOrdersPageKeyV1,
  nativeSpotQuotaKeyV1,
  nativeSpotScheduleCancelKeyV3,
  nativeSpotSigningDigestV3,
  nextNativeNonceV1,
  normalizePerpDexNameV1,
  ownerLaneFrameV1,
  parseAddress,
  parsePerpMarketNameV1,
  perpActionRejectionV1,
  perpAgentsKeyV1,
  perpBookKeyV1,
  perpCandlesKeyV1,
  perpDexLatestListingKeyV1,
  perpDexMarketIdV1,
  perpDexOracleKeyV1,
  perpFeesKeyV1,
  perpFillsKeyV1,
  perpFundingKeyV1,
  perpLegRejectionV3,
  perpMarginPageKeyV1,
  perpMarketCatalogKeyV1,
  perpMarketContextKeyV1,
  perpMarketContextsKeyV1,
  perpMarketFundingKeyV1,
  perpMarketMetadataKeyV1,
  perpMarketPolicyReferenceV1,
  perpMarketSpecReferenceV1,
  perpOfficialMarketIdsV1,
  perpOracleFeedsKeyV1,
  perpOracleKeyV1,
  perpOrderStatusByCloidKeyV1,
  perpOrderStatusKeyV1,
  perpPendingChangesKeyV1,
  perpRiskParamsKeyV1,
  perpStreamPathV1,
  perpTradesKeyV1,
  perpUserPageKeyV1,
  perpUserViewKeyV1,
  perpVaultKeyV1,
  posEpochReadKeyV1,
  posRevisionReadKeyV1,
  posValidatorReadKeyV1,
  posValidatorsReadKeyV1,
  prepareAccountMigrationV2,
  prepareChainRulesUpgradeRequestV1,
  prepareCouncilControlRequestV1,
  prepareCreateSpotMarketRequestV1,
  prepareLabsAssetControlRequestV1,
  prepareNativeAaEvmRequestV1,
  prepareNativeAccountControlV1,
  prepareNativeControlV2,
  prepareNativeGasPolicyRequestV1,
  prepareNativeIntentV2,
  prepareNativeLedgerRequestV3,
  prepareNativeModuleControlRequestV1,
  prepareNativePosRequestV3,
  preparePerpLanePolicyV2,
  preparePolicyAcceptanceV2,
  prepareProtectedRoleRequestV3,
  prepareSetCommitteeTargetSizeRequestV1,
  prepareSetValidatorJailRequestV1,
  prepareSpotOwnerFrameV1,
  prepareTreasuryTransferRequestV1,
  protectedRoleOfV3,
  protectedRoleSlotKeyV3,
  quoteQuotaRateKeyV1,
  readLabsPendingV1,
  readMarketTermV1,
  readPosEpochV1,
  readPosRevisionV1,
  readPosValidatorV1,
  readPosValidatorsV1,
  readRegisteredAssetAtV1,
  readRegisteredAssetCountV1,
  readRegisteredAssetV1,
  readSpotFeeTiersV1,
  readSpotListingPolicyV1,
  readSpotPairCountV1,
  readSpotPairsV1,
  readSpotQuoteAssetV1,
  readValidatorKeyV1,
  retainNativeSignedRequestV3,
  rolePreflightDigestV1,
  schemeKeyAddressV1,
  schemeKeyIdV1,
  secp256k1SignerV1,
  signInDigestV1,
  signInSignerV1,
  signInTypedDataV1,
  signLaneFrameV1,
  signNativeSpotActionV3,
  signPerpLaneAdminV1,
  signPerpLaneBusinessV1,
  signPerpLaneUnsignedV1,
  signingDomainSeparatorV1,
  sortMultisigProofsV1,
  splitLaneFrameV1,
  spotLotExponentV1,
  spotOffbookNeedV1,
  spotPriceOnTickV1,
  spotPriceTickV1,
  spotPriceToTickV1,
  spotQuoteAtomsPerTickLotV1,
  spotRejectionV1,
  subAccountAddressV1,
  treasuryQueueKeyV1,
  treasuryResultKeyV1,
  validatorKeyReadKeyV1,
  verifyEvmBlockBodyV1,
  verifyMultisigProofsV1,
  verifyRolePreflightV1,
  verifySchemeSignatureV1,
  walletAddress,
  walletProofFromSignatureV1
};
