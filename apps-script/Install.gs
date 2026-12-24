// SINGLE-FILE GOOGLE APPS SCRIPT INSTALLER. See SETUP.md.
// Contains only public source code; never put credentials in this file.
// SJCL 1.0.8: AES-GCM and codecs only. See SJCL-LICENSE.txt.
/** @fileOverview Javascript cryptography implementation.
 *
 * Crush to remove comments, shorten variable names and
 * generally reduce transmission size.
 *
 * @author Emily Stark
 * @author Mike Hamburg
 * @author Dan Boneh
 */

"use strict";
/*jslint indent: 2, bitwise: false, nomen: false, plusplus: false, white: false, regexp: false */
/*global document, window, escape, unescape, module, require, Uint32Array */

/**
 * The Stanford Javascript Crypto Library, top-level namespace.
 * @namespace
 */
var sjcl = {
  /**
   * Symmetric ciphers.
   * @namespace
   */
  cipher: {},

  /**
   * Hash functions.  Right now only SHA256 is implemented.
   * @namespace
   */
  hash: {},

  /**
   * Key exchange functions.  Right now only SRP is implemented.
   * @namespace
   */
  keyexchange: {},
  
  /**
   * Cipher modes of operation.
   * @namespace
   */
  mode: {},

  /**
   * Miscellaneous.  HMAC and PBKDF2.
   * @namespace
   */
  misc: {},
  
  /**
   * Bit array encoders and decoders.
   * @namespace
   *
   * @description
   * The members of this namespace are functions which translate between
   * SJCL's bitArrays and other objects (usually strings).  Because it
   * isn't always clear which direction is encoding and which is decoding,
   * the method names are "fromBits" and "toBits".
   */
  codec: {},
  
  /**
   * Exceptions.
   * @namespace
   */
  exception: {
    /**
     * Ciphertext is corrupt.
     * @constructor
     */
    corrupt: function(message) {
      this.toString = function() { return "CORRUPT: "+this.message; };
      this.message = message;
    },
    
    /**
     * Invalid parameter.
     * @constructor
     */
    invalid: function(message) {
      this.toString = function() { return "INVALID: "+this.message; };
      this.message = message;
    },
    
    /**
     * Bug or missing feature in SJCL.
     * @constructor
     */
    bug: function(message) {
      this.toString = function() { return "BUG: "+this.message; };
      this.message = message;
    },

    /**
     * Something isn't ready.
     * @constructor
     */
    notReady: function(message) {
      this.toString = function() { return "NOT READY: "+this.message; };
      this.message = message;
    }
  }
};

/** @fileOverview Arrays of bits, encoded as arrays of Numbers.
 *
 * @author Emily Stark
 * @author Mike Hamburg
 * @author Dan Boneh
 */

/**
 * Arrays of bits, encoded as arrays of Numbers.
 * @namespace
 * @description
 * <p>
 * These objects are the currency accepted by SJCL's crypto functions.
 * </p>
 *
 * <p>
 * Most of our crypto primitives operate on arrays of 4-byte words internally,
 * but many of them can take arguments that are not a multiple of 4 bytes.
 * This library encodes arrays of bits (whose size need not be a multiple of 8
 * bits) as arrays of 32-bit words.  The bits are packed, big-endian, into an
 * array of words, 32 bits at a time.  Since the words are double-precision
 * floating point numbers, they fit some extra data.  We use this (in a private,
 * possibly-changing manner) to encode the number of bits actually  present
 * in the last word of the array.
 * </p>
 *
 * <p>
 * Because bitwise ops clear this out-of-band data, these arrays can be passed
 * to ciphers like AES which want arrays of words.
 * </p>
 */
sjcl.bitArray = {
  /**
   * Array slices in units of bits.
   * @param {bitArray} a The array to slice.
   * @param {Number} bstart The offset to the start of the slice, in bits.
   * @param {Number} bend The offset to the end of the slice, in bits.  If this is undefined,
   * slice until the end of the array.
   * @return {bitArray} The requested slice.
   */
  bitSlice: function (a, bstart, bend) {
    a = sjcl.bitArray._shiftRight(a.slice(bstart/32), 32 - (bstart & 31)).slice(1);
    return (bend === undefined) ? a : sjcl.bitArray.clamp(a, bend-bstart);
  },

  /**
   * Extract a number packed into a bit array.
   * @param {bitArray} a The array to slice.
   * @param {Number} bstart The offset to the start of the slice, in bits.
   * @param {Number} blength The length of the number to extract.
   * @return {Number} The requested slice.
   */
  extract: function(a, bstart, blength) {
    // FIXME: this Math.floor is not necessary at all, but for some reason
    // seems to suppress a bug in the Chromium JIT.
    var x, sh = Math.floor((-bstart-blength) & 31);
    if ((bstart + blength - 1 ^ bstart) & -32) {
      // it crosses a boundary
      x = (a[bstart/32|0] << (32 - sh)) ^ (a[bstart/32+1|0] >>> sh);
    } else {
      // within a single word
      x = a[bstart/32|0] >>> sh;
    }
    return x & ((1<<blength) - 1);
  },

  /**
   * Concatenate two bit arrays.
   * @param {bitArray} a1 The first array.
   * @param {bitArray} a2 The second array.
   * @return {bitArray} The concatenation of a1 and a2.
   */
  concat: function (a1, a2) {
    if (a1.length === 0 || a2.length === 0) {
      return a1.concat(a2);
    }
    
    var last = a1[a1.length-1], shift = sjcl.bitArray.getPartial(last);
    if (shift === 32) {
      return a1.concat(a2);
    } else {
      return sjcl.bitArray._shiftRight(a2, shift, last|0, a1.slice(0,a1.length-1));
    }
  },

  /**
   * Find the length of an array of bits.
   * @param {bitArray} a The array.
   * @return {Number} The length of a, in bits.
   */
  bitLength: function (a) {
    var l = a.length, x;
    if (l === 0) { return 0; }
    x = a[l - 1];
    return (l-1) * 32 + sjcl.bitArray.getPartial(x);
  },

  /**
   * Truncate an array.
   * @param {bitArray} a The array.
   * @param {Number} len The length to truncate to, in bits.
   * @return {bitArray} A new array, truncated to len bits.
   */
  clamp: function (a, len) {
    if (a.length * 32 < len) { return a; }
    a = a.slice(0, Math.ceil(len / 32));
    var l = a.length;
    len = len & 31;
    if (l > 0 && len) {
      a[l-1] = sjcl.bitArray.partial(len, a[l-1] & 0x80000000 >> (len-1), 1);
    }
    return a;
  },

  /**
   * Make a partial word for a bit array.
   * @param {Number} len The number of bits in the word.
   * @param {Number} x The bits.
   * @param {Number} [_end=0] Pass 1 if x has already been shifted to the high side.
   * @return {Number} The partial word.
   */
  partial: function (len, x, _end) {
    if (len === 32) { return x; }
    return (_end ? x|0 : x << (32-len)) + len * 0x10000000000;
  },

  /**
   * Get the number of bits used by a partial word.
   * @param {Number} x The partial word.
   * @return {Number} The number of bits used by the partial word.
   */
  getPartial: function (x) {
    return Math.round(x/0x10000000000) || 32;
  },

  /**
   * Compare two arrays for equality in a predictable amount of time.
   * @param {bitArray} a The first array.
   * @param {bitArray} b The second array.
   * @return {boolean} true if a == b; false otherwise.
   */
  equal: function (a, b) {
    if (sjcl.bitArray.bitLength(a) !== sjcl.bitArray.bitLength(b)) {
      return false;
    }
    var x = 0, i;
    for (i=0; i<a.length; i++) {
      x |= a[i]^b[i];
    }
    return (x === 0);
  },

  /** Shift an array right.
   * @param {bitArray} a The array to shift.
   * @param {Number} shift The number of bits to shift.
   * @param {Number} [carry=0] A byte to carry in
   * @param {bitArray} [out=[]] An array to prepend to the output.
   * @private
   */
  _shiftRight: function (a, shift, carry, out) {
    var i, last2=0, shift2;
    if (out === undefined) { out = []; }
    
    for (; shift >= 32; shift -= 32) {
      out.push(carry);
      carry = 0;
    }
    if (shift === 0) {
      return out.concat(a);
    }
    
    for (i=0; i<a.length; i++) {
      out.push(carry | a[i]>>>shift);
      carry = a[i] << (32-shift);
    }
    last2 = a.length ? a[a.length-1] : 0;
    shift2 = sjcl.bitArray.getPartial(last2);
    out.push(sjcl.bitArray.partial(shift+shift2 & 31, (shift + shift2 > 32) ? carry : out.pop(),1));
    return out;
  },
  
  /** xor a block of 4 words together.
   * @private
   */
  _xor4: function(x,y) {
    return [x[0]^y[0],x[1]^y[1],x[2]^y[2],x[3]^y[3]];
  },

  /** byteswap a word array inplace.
   * (does not handle partial words)
   * @param {sjcl.bitArray} a word array
   * @return {sjcl.bitArray} byteswapped array
   */
  byteswapM: function(a) {
    var i, v, m = 0xff00;
    for (i = 0; i < a.length; ++i) {
      v = a[i];
      a[i] = (v >>> 24) | ((v >>> 8) & m) | ((v & m) << 8) | (v << 24);
    }
    return a;
  }
};

/** @fileOverview Bit array codec implementations.
 *
 * @author Emily Stark
 * @author Mike Hamburg
 * @author Dan Boneh
 */

/**
 * UTF-8 strings
 * @namespace
 */
sjcl.codec.utf8String = {
  /** Convert from a bitArray to a UTF-8 string. */
  fromBits: function (arr) {
    var out = "", bl = sjcl.bitArray.bitLength(arr), i, tmp;
    for (i=0; i<bl/8; i++) {
      if ((i&3) === 0) {
        tmp = arr[i/4];
      }
      out += String.fromCharCode(tmp >>> 8 >>> 8 >>> 8);
      tmp <<= 8;
    }
    return decodeURIComponent(escape(out));
  },

  /** Convert from a UTF-8 string to a bitArray. */
  toBits: function (str) {
    str = unescape(encodeURIComponent(str));
    var out = [], i, tmp=0;
    for (i=0; i<str.length; i++) {
      tmp = tmp << 8 | str.charCodeAt(i);
      if ((i&3) === 3) {
        out.push(tmp);
        tmp = 0;
      }
    }
    if (i&3) {
      out.push(sjcl.bitArray.partial(8*(i&3), tmp));
    }
    return out;
  }
};

/** @fileOverview Bit array codec implementations.
 *
 * @author Emily Stark
 * @author Mike Hamburg
 * @author Dan Boneh
 */

/**
 * Hexadecimal
 * @namespace
 */
sjcl.codec.hex = {
  /** Convert from a bitArray to a hex string. */
  fromBits: function (arr) {
    var out = "", i;
    for (i=0; i<arr.length; i++) {
      out += ((arr[i]|0)+0xF00000000000).toString(16).substr(4);
    }
    return out.substr(0, sjcl.bitArray.bitLength(arr)/4);//.replace(/(.{8})/g, "$1 ");
  },
  /** Convert from a hex string to a bitArray. */
  toBits: function (str) {
    var i, out=[], len;
    str = str.replace(/\s|0x/g, "");
    len = str.length;
    str = str + "00000000";
    for (i=0; i<str.length; i+=8) {
      out.push(parseInt(str.substr(i,8),16)^0);
    }
    return sjcl.bitArray.clamp(out, len*4);
  }
};


/** @fileOverview Bit array codec implementations.
 *
 * @author Emily Stark
 * @author Mike Hamburg
 * @author Dan Boneh
 */

/**
 * Base64 encoding/decoding 
 * @namespace
 */
sjcl.codec.base64 = {
  /** The base64 alphabet.
   * @private
   */
  _chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
  
  /** Convert from a bitArray to a base64 string. */
  fromBits: function (arr, _noEquals, _url) {
    var out = "", i, bits=0, c = sjcl.codec.base64._chars, ta=0, bl = sjcl.bitArray.bitLength(arr);
    if (_url) {
      c = c.substr(0,62) + '-_';
    }
    for (i=0; out.length * 6 < bl; ) {
      out += c.charAt((ta ^ arr[i]>>>bits) >>> 26);
      if (bits < 6) {
        ta = arr[i] << (6-bits);
        bits += 26;
        i++;
      } else {
        ta <<= 6;
        bits -= 6;
      }
    }
    while ((out.length & 3) && !_noEquals) { out += "="; }
    return out;
  },
  
  /** Convert from a base64 string to a bitArray */
  toBits: function(str, _url) {
    str = str.replace(/\s|=/g,'');
    var out = [], i, bits=0, c = sjcl.codec.base64._chars, ta=0, x;
    if (_url) {
      c = c.substr(0,62) + '-_';
    }
    for (i=0; i<str.length; i++) {
      x = c.indexOf(str.charAt(i));
      if (x < 0) {
        throw new sjcl.exception.invalid("this isn't base64!");
      }
      if (bits > 26) {
        bits -= 26;
        out.push(ta ^ x>>>bits);
        ta  = x << (32-bits);
      } else {
        bits += 6;
        ta ^= x << (32-bits);
      }
    }
    if (bits&56) {
      out.push(sjcl.bitArray.partial(bits&56, ta, 1));
    }
    return out;
  }
};

sjcl.codec.base64url = {
  fromBits: function (arr) { return sjcl.codec.base64.fromBits(arr,1,1); },
  toBits: function (str) { return sjcl.codec.base64.toBits(str,1); }
};

/** @fileOverview Low-level AES implementation.
 *
 * This file contains a low-level implementation of AES, optimized for
 * size and for efficiency on several browsers.  It is based on
 * OpenSSL's aes_core.c, a public-domain implementation by Vincent
 * Rijmen, Antoon Bosselaers and Paulo Barreto.
 *
 * An older version of this implementation is available in the public
 * domain, but this one is (c) Emily Stark, Mike Hamburg, Dan Boneh,
 * Stanford University 2008-2010 and BSD-licensed for liability
 * reasons.
 *
 * @author Emily Stark
 * @author Mike Hamburg
 * @author Dan Boneh
 */

/**
 * Schedule out an AES key for both encryption and decryption.  This
 * is a low-level class.  Use a cipher mode to do bulk encryption.
 *
 * @constructor
 * @param {Array} key The key as an array of 4, 6 or 8 words.
 */
sjcl.cipher.aes = function (key) {
  if (!this._tables[0][0][0]) {
    this._precompute();
  }
  
  var i, j, tmp,
    encKey, decKey,
    sbox = this._tables[0][4], decTable = this._tables[1],
    keyLen = key.length, rcon = 1;
  
  if (keyLen !== 4 && keyLen !== 6 && keyLen !== 8) {
    throw new sjcl.exception.invalid("invalid aes key size");
  }
  
  this._key = [encKey = key.slice(0), decKey = []];
  
  // schedule encryption keys
  for (i = keyLen; i < 4 * keyLen + 28; i++) {
    tmp = encKey[i-1];
    
    // apply sbox
    if (i%keyLen === 0 || (keyLen === 8 && i%keyLen === 4)) {
      tmp = sbox[tmp>>>24]<<24 ^ sbox[tmp>>16&255]<<16 ^ sbox[tmp>>8&255]<<8 ^ sbox[tmp&255];
      
      // shift rows and add rcon
      if (i%keyLen === 0) {
        tmp = tmp<<8 ^ tmp>>>24 ^ rcon<<24;
        rcon = rcon<<1 ^ (rcon>>7)*283;
      }
    }
    
    encKey[i] = encKey[i-keyLen] ^ tmp;
  }
  
  // schedule decryption keys
  for (j = 0; i; j++, i--) {
    tmp = encKey[j&3 ? i : i - 4];
    if (i<=4 || j<4) {
      decKey[j] = tmp;
    } else {
      decKey[j] = decTable[0][sbox[tmp>>>24      ]] ^
                  decTable[1][sbox[tmp>>16  & 255]] ^
                  decTable[2][sbox[tmp>>8   & 255]] ^
                  decTable[3][sbox[tmp      & 255]];
    }
  }
};

sjcl.cipher.aes.prototype = {
  // public
  /* Something like this might appear here eventually
  name: "AES",
  blockSize: 4,
  keySizes: [4,6,8],
  */
  
  /**
   * Encrypt an array of 4 big-endian words.
   * @param {Array} data The plaintext.
   * @return {Array} The ciphertext.
   */
  encrypt:function (data) { return this._crypt(data,0); },
  
  /**
   * Decrypt an array of 4 big-endian words.
   * @param {Array} data The ciphertext.
   * @return {Array} The plaintext.
   */
  decrypt:function (data) { return this._crypt(data,1); },
  
  /**
   * The expanded S-box and inverse S-box tables.  These will be computed
   * on the client so that we don't have to send them down the wire.
   *
   * There are two tables, _tables[0] is for encryption and
   * _tables[1] is for decryption.
   *
   * The first 4 sub-tables are the expanded S-box with MixColumns.  The
   * last (_tables[01][4]) is the S-box itself.
   *
   * @private
   */
  _tables: [[[],[],[],[],[]],[[],[],[],[],[]]],

  /**
   * Expand the S-box tables.
   *
   * @private
   */
  _precompute: function () {
   var encTable = this._tables[0], decTable = this._tables[1],
       sbox = encTable[4], sboxInv = decTable[4],
       i, x, xInv, d=[], th=[], x2, x4, x8, s, tEnc, tDec;

    // Compute double and third tables
   for (i = 0; i < 256; i++) {
     th[( d[i] = i<<1 ^ (i>>7)*283 )^i]=i;
   }
   
   for (x = xInv = 0; !sbox[x]; x ^= x2 || 1, xInv = th[xInv] || 1) {
     // Compute sbox
     s = xInv ^ xInv<<1 ^ xInv<<2 ^ xInv<<3 ^ xInv<<4;
     s = s>>8 ^ s&255 ^ 99;
     sbox[x] = s;
     sboxInv[s] = x;
     
     // Compute MixColumns
     x8 = d[x4 = d[x2 = d[x]]];
     tDec = x8*0x1010101 ^ x4*0x10001 ^ x2*0x101 ^ x*0x1010100;
     tEnc = d[s]*0x101 ^ s*0x1010100;
     
     for (i = 0; i < 4; i++) {
       encTable[i][x] = tEnc = tEnc<<24 ^ tEnc>>>8;
       decTable[i][s] = tDec = tDec<<24 ^ tDec>>>8;
     }
   }
   
   // Compactify.  Considerable speedup on Firefox.
   for (i = 0; i < 5; i++) {
     encTable[i] = encTable[i].slice(0);
     decTable[i] = decTable[i].slice(0);
   }
  },
  
  /**
   * Encryption and decryption core.
   * @param {Array} input Four words to be encrypted or decrypted.
   * @param dir The direction, 0 for encrypt and 1 for decrypt.
   * @return {Array} The four encrypted or decrypted words.
   * @private
   */
  _crypt:function (input, dir) {
    if (input.length !== 4) {
      throw new sjcl.exception.invalid("invalid aes block size");
    }
    
    var key = this._key[dir],
        // state variables a,b,c,d are loaded with pre-whitened data
        a = input[0]           ^ key[0],
        b = input[dir ? 3 : 1] ^ key[1],
        c = input[2]           ^ key[2],
        d = input[dir ? 1 : 3] ^ key[3],
        a2, b2, c2,
        
        nInnerRounds = key.length/4 - 2,
        i,
        kIndex = 4,
        out = [0,0,0,0],
        table = this._tables[dir],
        
        // load up the tables
        t0    = table[0],
        t1    = table[1],
        t2    = table[2],
        t3    = table[3],
        sbox  = table[4];
 
    // Inner rounds.  Cribbed from OpenSSL.
    for (i = 0; i < nInnerRounds; i++) {
      a2 = t0[a>>>24] ^ t1[b>>16 & 255] ^ t2[c>>8 & 255] ^ t3[d & 255] ^ key[kIndex];
      b2 = t0[b>>>24] ^ t1[c>>16 & 255] ^ t2[d>>8 & 255] ^ t3[a & 255] ^ key[kIndex + 1];
      c2 = t0[c>>>24] ^ t1[d>>16 & 255] ^ t2[a>>8 & 255] ^ t3[b & 255] ^ key[kIndex + 2];
      d  = t0[d>>>24] ^ t1[a>>16 & 255] ^ t2[b>>8 & 255] ^ t3[c & 255] ^ key[kIndex + 3];
      kIndex += 4;
      a=a2; b=b2; c=c2;
    }
        
    // Last round.
    for (i = 0; i < 4; i++) {
      out[dir ? 3&-i : i] =
        sbox[a>>>24      ]<<24 ^ 
        sbox[b>>16  & 255]<<16 ^
        sbox[c>>8   & 255]<<8  ^
        sbox[d      & 255]     ^
        key[kIndex++];
      a2=a; a=b; b=c; c=d; d=a2;
    }
    
    return out;
  }
};


/** @fileOverview GCM mode implementation.
 *
 * @author Juho Vähä-Herttua
 */

/**
 * Galois/Counter mode.
 * @namespace
 */ 
sjcl.mode.gcm = {
  /**
   * The name of the mode.
   * @constant
   */
  name: "gcm",
  
  /** Encrypt in GCM mode.
   * @static
   * @param {Object} prf The pseudorandom function.  It must have a block size of 16 bytes.
   * @param {bitArray} plaintext The plaintext data.
   * @param {bitArray} iv The initialization value.
   * @param {bitArray} [adata=[]] The authenticated data.
   * @param {Number} [tlen=128] The desired tag length, in bits.
   * @return {bitArray} The encrypted data, an array of bytes.
   */
  encrypt: function (prf, plaintext, iv, adata, tlen) {
    var out, data = plaintext.slice(0), w=sjcl.bitArray;
    tlen = tlen || 128;
    adata = adata || [];

    // encrypt and tag
    out = sjcl.mode.gcm._ctrMode(true, prf, data, adata, iv, tlen);

    return w.concat(out.data, out.tag);
  },
  
  /** Decrypt in GCM mode.
   * @static
   * @param {Object} prf The pseudorandom function.  It must have a block size of 16 bytes.
   * @param {bitArray} ciphertext The ciphertext data.
   * @param {bitArray} iv The initialization value.
   * @param {bitArray} [adata=[]] The authenticated data.
   * @param {Number} [tlen=128] The desired tag length, in bits.
   * @return {bitArray} The decrypted data.
   */
  decrypt: function (prf, ciphertext, iv, adata, tlen) {
    var out, data = ciphertext.slice(0), tag, w=sjcl.bitArray, l=w.bitLength(data);
    tlen = tlen || 128;
    adata = adata || [];

    // Slice tag out of data
    if (tlen <= l) {
      tag = w.bitSlice(data, l-tlen);
      data = w.bitSlice(data, 0, l-tlen);
    } else {
      tag = data;
      data = [];
    }

    // decrypt and tag
    out = sjcl.mode.gcm._ctrMode(false, prf, data, adata, iv, tlen);

    if (!w.equal(out.tag, tag)) {
      throw new sjcl.exception.corrupt("gcm: tag doesn't match");
    }
    return out.data;
  },

  /* Compute the galois multiplication of X and Y
   * @private
   */
  _galoisMultiply: function (x, y) {
    var i, j, xi, Zi, Vi, lsb_Vi, w=sjcl.bitArray, xor=w._xor4;

    Zi = [0,0,0,0];
    Vi = y.slice(0);

    // Block size is 128 bits, run 128 times to get Z_128
    for (i=0; i<128; i++) {
      xi = (x[Math.floor(i/32)] & (1 << (31-i%32))) !== 0;
      if (xi) {
        // Z_i+1 = Z_i ^ V_i
        Zi = xor(Zi, Vi);
      }

      // Store the value of LSB(V_i)
      lsb_Vi = (Vi[3] & 1) !== 0;

      // V_i+1 = V_i >> 1
      for (j=3; j>0; j--) {
        Vi[j] = (Vi[j] >>> 1) | ((Vi[j-1]&1) << 31);
      }
      Vi[0] = Vi[0] >>> 1;

      // If LSB(V_i) is 1, V_i+1 = (V_i >> 1) ^ R
      if (lsb_Vi) {
        Vi[0] = Vi[0] ^ (0xe1 << 24);
      }
    }
    return Zi;
  },

  _ghash: function(H, Y0, data) {
    var Yi, i, l = data.length;

    Yi = Y0.slice(0);
    for (i=0; i<l; i+=4) {
      Yi[0] ^= 0xffffffff&data[i];
      Yi[1] ^= 0xffffffff&data[i+1];
      Yi[2] ^= 0xffffffff&data[i+2];
      Yi[3] ^= 0xffffffff&data[i+3];
      Yi = sjcl.mode.gcm._galoisMultiply(Yi, H);
    }
    return Yi;
  },

  /** GCM CTR mode.
   * Encrypt or decrypt data and tag with the prf in GCM-style CTR mode.
   * @param {Boolean} encrypt True if encrypt, false if decrypt.
   * @param {Object} prf The PRF.
   * @param {bitArray} data The data to be encrypted or decrypted.
   * @param {bitArray} iv The initialization vector.
   * @param {bitArray} adata The associated data to be tagged.
   * @param {Number} tlen The length of the tag, in bits.
   */
  _ctrMode: function(encrypt, prf, data, adata, iv, tlen) {
    var H, J0, S0, enc, i, ctr, tag, last, l, bl, abl, ivbl, w=sjcl.bitArray;

    // Calculate data lengths
    l = data.length;
    bl = w.bitLength(data);
    abl = w.bitLength(adata);
    ivbl = w.bitLength(iv);

    // Calculate the parameters
    H = prf.encrypt([0,0,0,0]);
    if (ivbl === 96) {
      J0 = iv.slice(0);
      J0 = w.concat(J0, [1]);
    } else {
      J0 = sjcl.mode.gcm._ghash(H, [0,0,0,0], iv);
      J0 = sjcl.mode.gcm._ghash(H, J0, [0,0,Math.floor(ivbl/0x100000000),ivbl&0xffffffff]);
    }
    S0 = sjcl.mode.gcm._ghash(H, [0,0,0,0], adata);

    // Initialize ctr and tag
    ctr = J0.slice(0);
    tag = S0.slice(0);

    // If decrypting, calculate hash
    if (!encrypt) {
      tag = sjcl.mode.gcm._ghash(H, S0, data);
    }

    // Encrypt all the data
    for (i=0; i<l; i+=4) {
       ctr[3]++;
       enc = prf.encrypt(ctr);
       data[i]   ^= enc[0];
       data[i+1] ^= enc[1];
       data[i+2] ^= enc[2];
       data[i+3] ^= enc[3];
    }
    data = w.clamp(data, bl);

    // If encrypting, calculate hash
    if (encrypt) {
      tag = sjcl.mode.gcm._ghash(H, S0, data);
    }

    // Calculate last block from bit lengths, ugly because bitwise operations are 32-bit
    last = [
      Math.floor(abl/0x100000000), abl&0xffffffff,
      Math.floor(bl/0x100000000), bl&0xffffffff
    ];

    // Calculate the final tag block
    tag = sjcl.mode.gcm._ghash(H, tag, last);
    enc = prf.encrypt(J0);
    tag[0] ^= enc[0];
    tag[1] ^= enc[1];
    tag[2] ^= enc[2];
    tag[3] ^= enc[3];

    return { tag:w.bitSlice(tag, 0, tlen), data:data };
  }
};

/* Sia RSVP. All helpers end in _ and are inaccessible to google.script.run. */
const RSVP = Object.freeze({
  sender: 'siamonaprt@gmail.com', backup: 'prithwirajt@yahoo.com',
  repo: 'prithwirajt/shivanshidance', branch: 'main',
  file: 'data/registrations.enc.txt', publicFile: 'rsvp-blessings.json',
  zone: 'America/Toronto', aad: 'shivanshi.ca/rsvp/v1',
  event: 'Saturday, April 24, 2027\nArrival: 4:00 PM Toronto time\nPerformance: 4:30 PM\nLester B. Pearson Memorial Theatre\n150 Central Park Drive, Brampton, ON L6T 1B4\nVegetarian dinner follows the recital.'
});
function props_() { return PropertiesService.getScriptProperties(); }
function sender_() {
  if (Session.getEffectiveUser().getEmail().toLowerCase() !== RSVP.sender) throw new Error('Run this project as ' + RSVP.sender);
}
function owner_() {
  sender_();
  if (Session.getActiveUser().getEmail().toLowerCase() !== RSVP.sender) throw new Error('Organizer sign-in required.');
}
function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('Busy. Please try again without closing the page.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function key_() {
  const hex = props_().getProperty('ENCRYPTION_KEY');
  if (!/^[a-f0-9]{64}$/i.test(hex || '')) throw new Error('Encryption is not configured.');
  return sjcl.codec.hex.toBits(hex);
}
function keyId_() {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, props_().getProperty('ENCRYPTION_KEY').toLowerCase())
    .map(x => ('0' + (x & 255).toString(16)).slice(-2)).join('');
}
function seal_(records) {
  // Reserve counter BEFORE encryption/write; failed writes must never reuse a nonce.
  const p = props_(), current = Number(p.getProperty('NONCE_COUNTER'));
  if (!Number.isSafeInteger(current) || current < 0 || current >= Number.MAX_SAFE_INTEGER - 1) throw new Error('Invalid encryption counter.');
  const n = current + 1;
  p.setProperty('NONCE_COUNTER', String(n));
  const iv = [0, Math.floor(n / 4294967296), n >>> 0];
  const cipher = sjcl.mode.gcm.encrypt(new sjcl.cipher.aes(key_()), sjcl.codec.utf8String.toBits(JSON.stringify(records)), iv, sjcl.codec.utf8String.toBits(RSVP.aad), 128);
  return JSON.stringify({version: 1, algorithm: 'AES-256-GCM', keyId: keyId_(), counter: n,
    iv: sjcl.codec.base64.fromBits(iv), ciphertext: sjcl.codec.base64.fromBits(cipher)}) + '\n';
}
function unseal_(text) {
  const e = JSON.parse(text);
  if (e.version !== 1 || e.algorithm !== 'AES-256-GCM' || e.keyId !== keyId_() || !Number.isSafeInteger(e.counter) || e.counter < 1) throw new Error('Unexpected encrypted file or key.');
  const iv = sjcl.codec.base64.toBits(e.iv);
  if (sjcl.codec.hex.fromBits(iv) !== sjcl.codec.hex.fromBits([0, Math.floor(e.counter / 4294967296), e.counter >>> 0])) throw new Error('Invalid nonce.');
  const bits = sjcl.mode.gcm.decrypt(new sjcl.cipher.aes(key_()), sjcl.codec.base64.toBits(e.ciphertext), iv, sjcl.codec.utf8String.toBits(RSVP.aad), 128);
  const records = JSON.parse(sjcl.codec.utf8String.fromBits(bits));
  if (!Array.isArray(records)) throw new Error('Invalid registration file.');
  if (e.counter > Number(props_().getProperty('NONCE_COUNTER') || 0)) props_().setProperty('NONCE_COUNTER', String(e.counter));
  return records;
}
function github_(path, method, body) {
  const token = props_().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('GitHub access is not configured.');
  const options = {method: method || 'get', muteHttpExceptions: true,
    headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'}};
  if (body) { options.contentType = 'application/json'; options.payload = JSON.stringify(body); }
  const response = UrlFetchApp.fetch('https://api.github.com/repos/' + RSVP.repo + '/contents/' + path + (method ? '' : '?ref=' + RSVP.branch), options);
  const status = response.getResponseCode();
  if (status === 404 && !method) return null;
  if (status < 200 || status >= 300) throw new Error('GitHub storage failed (' + status + ').');
  return JSON.parse(response.getContentText());
}
function read_() {
  const f = github_(RSVP.file);
  if (!f || !f.content) throw new Error('Registration storage is unavailable.');
  const records = unseal_(Utilities.newBlob(Utilities.base64Decode(f.content.replace(/\s/g, ''))).getDataAsString());
  return {records: records, sha: f.sha};
}
function write_(state) {
  const text = seal_(state.records);
  if (text.length > 900000) throw new Error('Registration storage is full. Please contact the family.');
  const result = github_(RSVP.file, 'put', {message: 'Update encrypted RSVP records', branch: RSVP.branch,
    content: Utilities.base64Encode(text), sha: state.sha});
  state.sha = result.content.sha;
}
function sign_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('rsvp-challenge:' + text, props_().getProperty('ENCRYPTION_KEY')));
}
function challenge_() {
  const payload = Date.now() + ':' + Utilities.getUuid();
  return payload + ':' + sign_(payload);
}
function verify_(token) {
  if (typeof token !== 'string' || token.length > 200) throw new Error('Please reload the form.');
  const parts = token.split(':'), payload = parts.slice(0, 2).join(':');
  if (parts.length !== 3 || parts[2] !== sign_(payload)) throw new Error('Please reload the form.');
  const age = Date.now() - Number(parts[0]);
  if (!Number.isFinite(age) || age < 1500 || age > 7200000) throw new Error('Please reload the form and try again.');
  return parts[1];
}
function clean_(x, max) {
  if (typeof x !== 'string' || x.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x)) throw new Error('Please check your information.');
  return x.trim();
}
function validate_(x) {
  if (!x || typeof x !== 'object' || x.website) throw new Error('Unable to accept this reply.');
  const name = clean_(x.name, 100), email = clean_(x.email, 254).toLowerCase(), phone = clean_(x.phone, 30);
  if (!name || /[\r\n]/.test(name) || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) || !/^[+\d ().-]{7,30}$/.test(phone) || phone.replace(/\D/g, '').length < 7) throw new Error('Enter a valid name, email address and phone number.');
  if (!['yes', 'no', 'blessing'].includes(x.attendance)) throw new Error('Choose an attendance option.');
  let adults = 0, children = 0;
  if (x.attendance === 'yes') {
    adults = Number(x.adults); children = Number(x.children);
    if (x.adults === '' || x.children === '' || !Number.isInteger(adults) || !Number.isInteger(children) || adults < 0 || children < 0 || adults + children < 1 || adults + children > 100) throw new Error('Enter 1–100 guests including yourself.');
  }
  const blessing = clean_(x.blessing || '', 400);
  if (Array.from(blessing).length > 200) throw new Error('Keep your blessing within 200 characters.');
  if (x.attendance === 'blessing' && !blessing) throw new Error('Please write a blessing or choose an attendance option.');
  return {name: name, email: email, phone: phone, attendance: x.attendance, adults: adults, children: children,
    total: adults + children, blessing: blessing, publishConsent: x.publishConsent === true,
    blessingStatus: blessing && x.publishConsent === true ? 'pending' : 'private'};
}
function doGet() {
  sender_();
  if (props_().getProperty('READY') !== 'yes') return HtmlService.createHtmlOutput('RSVP is being prepared. Please check back soon.');
  const template = HtmlService.createTemplate(RSVP_FORM_HTML);
  template.challenge = challenge_();
  return template.evaluate().setTitle('Sia’s Arangetram RSVP').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function submitRsvp(input) {
  sender_();
  if (props_().getProperty('READY') !== 'yes') throw new Error('RSVP is not open yet.');
  const requestId = verify_(input && input.challenge), row = validate_(input);
  return locked_(() => {
    const state = read_();
    let record = state.records.find(r => r.requestId === requestId);
    if (!record) {
      const now = Date.now();
      const recent = state.records.filter(r => now - Date.parse(r.createdAt) < 86400000);
      if (recent.length >= 200 || recent.filter(r => now - Date.parse(r.createdAt) < 3600000).length >= 50 || recent.filter(r => r.email === row.email).length >= 3) throw new Error('Reply limit reached. Please try later or contact the family.');
      record = Object.assign(row, {id: Utilities.getUuid(), requestId: requestId, createdAt: new Date().toISOString(), emailStatus: 'pending', organizerEmailStatus: 'pending'});
      state.records.push(record);
      write_(state); // Receipt is returned ONLY after durable encrypted storage.
    }
    try { sendConfirmation_(state, record); } catch (_) { /* Saved reply remains valid; worker will handle pending mail. */ }
    try { notifyOrganizers_(state, record); } catch (_) { /* Preserve the guest receipt. */ }
    return {saved: true, reference: record.id, emailStatus: record.emailStatus};
  });
}
function sendConfirmation_(state, row) {
  if (row.emailStatus !== 'pending' || MailApp.getRemainingDailyQuota() <= 5) return;
  row.emailStatus = 'sending'; write_(state);
  const reply = row.attendance === 'yes' ? 'Attending' : row.attendance === 'no' ? 'Unable to attend' : 'Blessing only (no attendance reservation)';
  try {
    MailApp.sendEmail({to: row.email, name: 'Sia’s Arangetram', replyTo: RSVP.sender,
      subject: 'Your reply for Sia’s Arangetram',
      body: 'Thank you, ' + row.name + '!\n\nWe have saved your reply.\nReference: ' + row.id + '\nReply: ' + reply +
        '\nAdults: ' + row.adults + '\nChildren: ' + row.children + '\nTotal guests including you: ' + row.total +
        '\nEmail: ' + row.email + '\nPhone: ' + row.phone +
        (row.blessing ? '\n\nYour blessing: ' + row.blessing + '\n' + (row.publishConsent ? 'Awaiting family approval before public display.' : 'Your blessing will remain private.') : '') +
        '\n\n' + RSVP.event + '\n\nFor corrections, reply to this email.\nhttps://shivanshi.ca/'});
    row.emailStatus = 'sent'; row.emailSentAt = new Date().toISOString();
  } catch (_) { row.emailStatus = 'uncertain'; }
  write_(state); // If this fails, stored 'sending' is NOT automatically re-sent.
}


function reviewSignature_(value) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(
    'sia-organizer-review-v1:'+value, props_().getProperty('ENCRYPTION_KEY'))).replace(/=+$/,'');
}
function reviewContent_(r) { return reviewSignature_(JSON.stringify([r.name,r.blessing])); }
function reviewToken_(r) {
  const value = [r.id,Date.now()+14*86400000,reviewContent_(r)].join('.');
  return value+'.'+reviewSignature_(value);
}
function reviewFromMail_(req) {
  const fail = code => ({ok:false,code:code});
  if (!req || !['approve','hide'].includes(req.decision) || typeof req.token !== 'string'
    || !/^[a-f0-9-]{36}\.\d{13}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/i.test(req.token)) return fail('INVALID_LINK');
  const parts = req.token.split('.'), signature=reviewSignature_(parts.slice(0,3).join('.'));
  let diff=0; for(let i=0;i<43;i++) diff |= signature.charCodeAt(i)^parts[3].charCodeAt(i);
  if(diff || Number(parts[1]) < Date.now()) return fail('INVALID_LINK');
  return locked_(() => {
    const state=read_(), r=state.records.find(row=>row.id===parts[0]);
    if (!r || !r.blessing || r.publishConsent !== true || reviewContent_(r)!==parts[2]) return fail('INVALID_LINK');
    const next=req.decision==='approve'?'approved':'hidden';
    if (r.blessingStatus !== 'pending' && (r.blessingStatus!==next || r.mailDecision!==next)) return fail('ALREADY_REVIEWED');
    if (r.blessingStatus==='pending') {
      r.blessingStatus=next; r.mailDecision=next; r.wallSyncPending=next==='approved'; write_(state);
    }
    // Persist the decision first. A failed public write can be retried without changing it.
    if (r.wallSyncPending) { publishBlessings_(state); r.wallSyncPending=false; write_(state); }
    return {ok:true,status:next};
  });
}

function organizerBody_(r) {
  const answer = {yes:'Attending', no:'Not attending', blessing:'Blessing only'}[r.attendance];
  return ['New RSVP for Sia’s Arangetram', '', 'Guest: '+r.name, 'Reply: '+answer,
    'Adults: '+r.adults+'   Children: '+r.children+'   Total: '+r.total,
    'Email: '+r.email, 'Phone: '+r.phone, 'Reference: '+r.id,
    r.blessing ? '\nBlessing: '+r.blessing : '\nNo blessing included.',
    r.blessing ? (r.publishConsent ? 'Permission to publish: yes. Family review required.' : 'Private blessing — do not publish.') : ''].join('\n');
}
function notifyOrganizers_(state,r) {
  if (r.organizerEmailStatus !== 'pending' || MailApp.getRemainingDailyQuota() < 4) return;
  let body = organizerBody_(r);
  if (r.blessing && r.publishConsent === true && r.blessingStatus === 'pending') {
    const link='https://shivanshi.ca/blessing-review.html#'+reviewToken_(r);
    body += '\n\nApprove blessing: '+link+'/approve\nKeep off the wall: '+link+'/hide'+
      '\nConfirm your choice on the next screen. The first decision counts for all organizers. Links expire in 14 days; do not forward.';
  }
  r.organizerEmailStatus = 'sending'; write_(state);
  try {
    MailApp.sendEmail({to:'prithwirajt@yahoo.com,nmims.monalisa@gmail.com,siamonaprt@gmail.com',
      name:'Sia’s Arangetram',subject:'New RSVP for Sia’s Arangetram',body:body});
    r.organizerEmailStatus = 'sent';
  } catch (_) { r.organizerEmailStatus = 'uncertain'; }
  write_(state);
}

function csv_(records) {
  const fields = ['id','createdAt','name','email','phone','attendance','adults','children','total','blessing','publishConsent','blessingStatus','emailStatus'];
  const cell = x => {
    let value = x == null ? '' : String(x);
    if (/^[\s]*[=+@-]/.test(value) || /^[\t\r\n]/.test(value)) value = "'" + value;
    return '"' + value.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + [fields, ...records.map(r => fields.map(k => r[k]))].map(row => row.map(cell).join(',')).join('\r\n');
}
function backup_(state, stamp) {
  const p = props_();
  if (p.getProperty('BACKUP_ATTEMPT') === stamp || MailApp.getRemainingDailyQuota() < 1) return;
  // Fail closed on ambiguous mail delivery rather than repeatedly mailing the full guest list.
  p.setProperty('BACKUP_ATTEMPT', stamp);
  MailApp.sendEmail({to: RSVP.backup, name: 'Sia’s Arangetram', subject: 'Sia RSVP backup — ' + stamp,
    body: 'Attached is the complete current RSVP list. It contains private contact details and pending blessings. Keep it private.\n\nRecords: ' + state.records.length + '\nFor approval instructions, see apps-script/SETUP.md in the website repository.',
    attachments: [Utilities.newBlob(csv_(state.records), 'text/csv', 'sia-rsvp-' + stamp + '.csv')]});
  p.setProperty('BACKUP_SENT', stamp);
}
function maintenance_() {
  sender_();
  if (props_().getProperty('READY') !== 'yes') return;
  locked_(() => {
    const state = read_(), local = Utilities.formatDate(new Date(), RSVP.zone, 'yyyy-MM-dd|u|HH');
    const [date, day, hour] = local.split('|');
    if (day === '5' && Number(hour) >= 20) backup_(state, date);
    state.records.filter(r => r.emailStatus === 'pending').slice(0, 10).forEach(r => sendConfirmation_(state, r));
    if (state.records.some(r => r.wallSyncPending)) { publishBlessings_(state); state.records.forEach(r=>{ if(r.wallSyncPending) r.wallSyncPending=false; }); write_(state); }
    state.records.filter(r => r.organizerEmailStatus === 'pending').slice(0, 10).forEach(r => notifyOrganizers_(state,r));
  });
}
function setup_() {
  owner_();
  locked_(() => {
    key_();
    const p = props_(), fingerprint = keyId_();
    if (p.getProperty('KEY_ID') && p.getProperty('KEY_ID') !== fingerprint) throw new Error('Key changed. Restore the original ENCRYPTION_KEY.');
    const existing = github_(RSVP.file);
    if (existing) {
      // Never recover/reset a lost nonce counter automatically: unpublished failed writes may have consumed nonces.
      if (!p.getProperty('NONCE_COUNTER') || !p.getProperty('KEY_ID')) throw new Error('Existing data needs the original script properties. Do not reset counters or reuse this key in another project.');
      read_();
    } else {
      if (p.getProperty('STORAGE_INITIALIZED') === 'yes' || p.getProperty('READY') === 'yes') throw new Error('Previously initialized storage is missing. Restore data; do not reset.');
      if (p.getProperty('KEY_ID')) {
        // A failed first GitHub write may already have reserved a nonce.
        // Retry with the SAME key and the NEXT counter, never resetting it.
        const counter = Number(p.getProperty('NONCE_COUNTER'));
        if (!p.getProperty('NONCE_COUNTER') || !Number.isSafeInteger(counter) || counter < 1) throw new Error('Incomplete encryption state. Preserve the key and counter; contact the maintainer.');
      } else {
        if (p.getProperty('NONCE_COUNTER')) throw new Error('Unexpected encryption state. Do not reset the counter.');
        p.setProperties({KEY_ID: fingerprint, NONCE_COUNTER: '0'});
      }
      const content = seal_([]);
      github_(RSVP.file, 'put', {message: 'Initialize encrypted RSVP storage', branch: RSVP.branch, content: Utilities.base64Encode(content)});
    }
    p.setProperty('STORAGE_INITIALIZED', 'yes');
    p.setProperty('READY', 'yes');
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'maintenance_').forEach(t => ScriptApp.deleteTrigger(t));
    ScriptApp.newTrigger('maintenance_').timeBased().everyMinutes(5).create();
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Email quota unavailable. Try again later.');
    MailApp.sendEmail({to: RSVP.sender, subject: 'Sia RSVP setup check', body: 'Your RSVP mail authorization is working. Publish the web app and send its /exec URL to finish connecting shivanshi.ca. Weekly CSV backups target Friday 8 PM America/Toronto.'});
  });
}
function publishBlessings_(state) {
  const blessings = state.records.filter(r => r.publishConsent && r.blessingStatus === 'approved' && r.blessing)
    .map(r => ({name: r.name, message: r.blessing}));
  const existing = github_(RSVP.publicFile);
  const body = {message: 'Publish family-approved blessings', branch: RSVP.branch, content: Utilities.base64Encode(JSON.stringify({blessings: blessings}, null, 2) + '\n', Utilities.Charset.UTF_8)};
  if (existing) body.sha = existing.sha;
  github_(RSVP.publicFile, 'put', body);
}
function republishApprovedBlessings_() {
  owner_();
  locked_(() => publishBlessings_(read_()));
}
function reviewBlessings_() {
  owner_();
  locked_(() => {
    const p = props_(), state = read_();
    const ids = key => (p.getProperty(key) || '').split(',').map(s => s.trim()).filter(Boolean);
    const approve = ids('APPROVE_IDS'), hide = ids('HIDE_IDS');
    if (approve.some(id => hide.includes(id))) throw new Error('An ID cannot be approved and hidden together.');
    [...approve, ...hide].forEach(id => { if (!state.records.some(r => r.id === id)) throw new Error('Unknown registration ID.'); });
    approve.forEach(id => { const r = state.records.find(r => r.id === id); if (!r.publishConsent || !r.blessing) throw new Error('Cannot publish a private or empty blessing.'); });
    state.records.forEach(r => { if (approve.includes(r.id)) r.blessingStatus = 'approved'; if (hide.includes(r.id)) r.blessingStatus = 'hidden'; });
    write_(state); publishBlessings_(state);
    p.deleteProperty('APPROVE_IDS'); p.deleteProperty('HIDE_IDS');
  });
}
function sendBackupNow_() {
  owner_(); locked_(() => backup_(read_(), 'manual-' + Utilities.formatDate(new Date(), RSVP.zone, 'yyyy-MM-dd-HHmmss')));
}
function retrySelectedEmails_() {
  owner_(); locked_(() => {
    const ids = (props_().getProperty('RETRY_EMAIL_IDS') || '').split(',').map(s => s.trim()).filter(Boolean), state = read_();
    ids.forEach(id => { const r = state.records.find(r => r.id === id); if (!r) throw new Error('Unknown registration ID.'); if (r.emailStatus !== 'sent') r.emailStatus = 'pending'; });
    write_(state); props_().deleteProperty('RETRY_EMAIL_IDS');
  });
}

const RSVP_FORM_HTML = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><base target=\"_top\"><title>Sia\u2019s Arangetram RSVP</title><style>\nbody{margin:0;background:#fffaf2;color:#30251f;font:16px/1.6 system-ui,sans-serif}main{max-width:42rem;margin:auto;padding:1rem}h1{font-family:Georgia,serif;font-size:2rem;color:#684815}label{display:block;margin-top:1rem;font-weight:600}label span,.field-help{font-size:.9rem;font-weight:400}input:not([type=checkbox]),select,textarea{box-sizing:border-box;width:100%;font:inherit;padding:.75rem;border:1px solid #857568;border-radius:.4rem;background:white;color:#30251f}input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #996c26;outline-offset:3px}fieldset{border:1px solid #857568;margin-top:1rem}.guest-counts{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.rsvp-consent{display:flex;gap:.5rem;font-weight:400}.rsvp-consent input{margin-top:.4rem;flex:none}button,.return-home{display:inline-block;border:0;border-radius:.4rem;background:#654717;color:white;font:inherit;padding:.8rem 1.2rem;margin-top:1rem}button:disabled{opacity:.6}[hidden]{display:none!important}.trap{position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden}a{color:#684815}.skip-link{position:absolute;top:-100px}.skip-link:focus{top:0}#success{padding:1.5rem;background:#f4ead7;border-radius:.4rem}\n</style></head>\n<body><a class=\"skip-link\" href=\"#main\">Skip to content</a>\n\n<main id=\"main\" class=\"rsvp-page\"><span class=\"eyebrow\">Join the celebration</span><h1>RSVP for Sia\u2019s Arangetram</h1>\n<p>Please send one reply for your family or group. Include yourself in the guest count.</p>\n<p>April 24, 2027 \u00b7 Arrival 4 PM \u00b7 Lester B. Pearson Memorial Theatre, Brampton</p>\n<form id=\"nativeRsvp\"><input type=\"hidden\" id=\"challenge\" value=\"<?= challenge ?>\"><div class=\"trap\" aria-hidden=\"true\"><label for=\"website\">Website</label><input id=\"website\" name=\"website\" tabindex=\"-1\" autocomplete=\"off\"></div>\n<label for=\"guestName\">Your full name <span>(required)</span></label><input id=\"guestName\" name=\"name\" autocomplete=\"name\" maxlength=\"100\" required>\n<label for=\"guestEmail\">Email address <span>(required)</span></label><input id=\"guestEmail\" name=\"email\" type=\"email\" autocomplete=\"email\" maxlength=\"254\" required aria-describedby=\"emailHelp\"><p id=\"emailHelp\" class=\"field-help\">We\u2019ll use this address for your confirmation and event updates.</p>\n<label for=\"guestPhone\">Phone number <span>(required)</span></label><input id=\"guestPhone\" name=\"phone\" type=\"tel\" autocomplete=\"tel\" maxlength=\"30\" required>\n<label for=\"attendance\">Will you join us?</label><select id=\"attendance\" name=\"attendance\" required><option value=\"\">Please choose</option><option value=\"yes\">Yes, I / we will attend</option><option value=\"no\">Sorry, I / we cannot attend</option><option value=\"blessing\">I\u2019m here to leave a blessing only</option></select>\n<fieldset id=\"party\" hidden disabled><legend>Guests attending, including you</legend><div class=\"guest-counts\"><div><label for=\"adults\">Adults</label><input id=\"adults\" name=\"adults\" type=\"number\" min=\"0\" max=\"100\" step=\"1\" value=\"1\" required></div><div><label for=\"children\">Children</label><input id=\"children\" name=\"children\" type=\"number\" min=\"0\" max=\"100\" step=\"1\" value=\"0\" required></div></div><p>Total guests: <output id=\"total\" for=\"adults children\" aria-live=\"polite\">1</output></p></fieldset>\n<label for=\"blessing\">A blessing for Sia <span>(optional)</span></label><textarea id=\"blessing\" name=\"blessing\" rows=\"5\" maxlength=\"200\" placeholder=\"Share a wish, a memory, or a few words from your heart\u2026\" aria-describedby=\"blessingHelp blessingCounter\"></textarea><p id=\"blessingHelp\" class=\"field-help\">Up to 200 characters. Blessings appear on the blessings board only after family approval.</p><output id=\"blessingCounter\" for=\"blessing\" aria-live=\"polite\">0 / 200</output>\n<label class=\"rsvp-consent\"><input type=\"checkbox\" name=\"publishConsent\" id=\"publishConsent\"> You may display my name and blessing after family approval. Leave unchecked to keep the blessing private.</label>\n<p class=\"field-help\">Your email address, phone number and attendance details will not appear on the public website.</p>\n<button id=\"send\" type=\"submit\">Send my reply</button>\n<p id=\"rsvpStatus\" role=\"status\"></p>\n</form><section id=\"success\" hidden tabindex=\"-1\" aria-labelledby=\"successTitle\"><h2 id=\"successTitle\">Your reply is saved</h2><p id=\"receipt\"></p><p id=\"emailResult\"></p><p>Any blessing shared for publication will appear only after family approval.</p><a class=\"return-home\" href=\"https://shivanshi.ca/\" target=\"_top\">Confirmed \u2014 return to the home page</a></section></main>\n<script>\n(() => {\nconst byId = id => document.getElementById(id), form = byId('nativeRsvp');\nlet busy = false, saved = false;\nfunction party() {\n const yes = byId('attendance').value === 'yes';\n byId('party').hidden = !yes; byId('party').disabled = !yes;\n const a = Number(byId('adults').value), c = Number(byId('children').value);\n const valid = Number.isInteger(a) && Number.isInteger(c) && a >= 0 && c >= 0 && a+c >= 1 && a+c <= 100;\n byId('adults').setCustomValidity(yes && !valid ? 'Enter 1\u2013100 total guests including yourself.' : '');\n byId('total').textContent = yes && valid ? a+c : 0;\n byId('blessing').required = byId('attendance').value === 'blessing';\n}\n['attendance','adults','children'].forEach(id => byId(id).addEventListener('input',party));\nbyId('blessing').addEventListener('input', () => {\n const n = Array.from(byId('blessing').value).length;\n byId('blessingCounter').textContent = n + ' / 200';\n byId('blessing').setCustomValidity(n > 200 ? 'Maximum 200 characters.' : '');\n});\nform.addEventListener('submit', event => {\n event.preventDefault(); party();\n if (busy || saved || !form.reportValidity()) return;\n busy = true; byId('send').disabled = true;\n byId('rsvpStatus').textContent = 'Saving your reply\u2026 Please keep this page open.';\n const input = {};\n ['name','email','phone','attendance','adults','children','blessing','website'].forEach(name => input[name] = form.elements[name].value);\n input.publishConsent = byId('publishConsent').checked; input.challenge = byId('challenge').value;\n google.script.run.withSuccessHandler(result => {\n   if (!result || !result.saved) { failed(); return; }\n   saved = true; busy = false; form.hidden = true; byId('success').hidden = false;\n   byId('receipt').textContent = 'Reference: ' + result.reference;\n   byId('emailResult').textContent = result.emailStatus === 'sent' ? 'Your confirmation email has been sent. Please check your inbox and spam folder.' :\n     'Your reply is saved. Your confirmation email is pending; please do not submit another reply.';\n   byId('success').focus();\n }).withFailureHandler(failed).submitRsvp(input);\n function failed(error) {\n   busy = false; byId('send').disabled = false;\n   byId('rsvpStatus').textContent = (error && error.message ? error.message.replace(/^Error: /,'') : 'We could not confirm the save. Please try again.') + ' Your entries are still here.';\n }\n});\nparty();\n})();\n</script></body></html>\n\n";

// Visible organizer commands for the Apps Script Run menu.
// These are callable names, so authenticate BEFORE any privileged operation.
function runSetup() { owner_(); return setup_(); }
function sendBackupNow() { owner_(); return sendBackupNow_(); }
function reviewBlessings() { owner_(); return reviewBlessings_(); }
function retrySelectedEmails() { owner_(); return retrySelectedEmails_(); }


/* Public RSVP transport for the website server. Email moderation requires a signed, expiring, single-blessing capability.
 * Existing installations: add this as Api.gs, then update the existing deployment.
 * New installations: this is already included in Install.gs; do not add it twice.
 */
function rsvpJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  const answer = value => rsvpJson_(Object.assign({api: 'sia-rsvp-v1'}, value));
  let request;
  try {
    const text = e && e.postData && e.postData.contents;
    if (typeof text !== 'string' || text.length > 12000) throw new Error('Invalid request.');
    request = JSON.parse(text);
    if (!request || request.api !== 'sia-rsvp-v1' || !['challenge', 'submit', 'email-review'].includes(request.action)) throw new Error('Invalid request.');
  } catch (_) { return answer({ok: false, code: 'INVALID_REQUEST'}); }
  try {
    sender_();
    if (props_().getProperty('READY') !== 'yes') return answer({ok: false, code: 'NOT_READY'});
    if (request.action === 'email-review') return answer(reviewFromMail_(request));
    if (request.action === 'challenge') return answer({ok: true, challenge: challenge_()});
  } catch (_) { return answer({ok: false, code: 'NOT_READY'}); }
  // Validate before any write, so field errors can safely unlock the form.
  try { verify_(request.input && request.input.challenge); }
  catch (_) { return answer({ok: false, code: 'SESSION_EXPIRED'}); }
  try { validate_(request.input); }
  catch (error) { return answer({ok: false, code: 'INVALID_INPUT', message: error.message}); }
  try {
    const receipt = submitRsvp(request.input);
    return answer({ok: true, saved: receipt.saved === true, reference: receipt.reference, emailStatus: receipt.emailStatus});
  } catch (_) {
    // A write might have completed: retry the SAME challenge and payload.
    // Do not expose stack traces, GitHub responses, or guest records.
    return answer({ok: false, code: 'RETRY_SAME_REPLY'});
  }
}
