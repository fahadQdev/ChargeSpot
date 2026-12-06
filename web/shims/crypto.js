// Browser stand-in for the parts of Node's crypto module the server code uses.
class Bytes extends Uint8Array {
  toString(enc) {
    if (enc === 'hex') return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('');
    if (enc === 'base64') return btoa(String.fromCharCode(...this));
    return super.toString();
  }
}
function randomBytes(n) { const b = new Bytes(n); globalThis.crypto.getRandomValues(b); return b; }
module.exports = { randomBytes, default: { randomBytes } };
