'use strict';
// Stub of 'sharp' (see package.json). Importing it works; using it for images is refused with a clear message.
function sharp() { throw new Error('Image processing (sharp) is not included in Living Ideas; only text models are used.'); }
sharp.cache = function () { return sharp; };
sharp.concurrency = function () { return 1; };
sharp.simd = function () { return false; };
sharp.versions = {};
module.exports = sharp;
module.exports.default = sharp;
