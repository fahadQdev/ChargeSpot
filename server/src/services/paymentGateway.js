const crypto = require('crypto');

/**
 * Simulated payment gateway (SES-04, DRV-02). The real card number never reaches
 * our database: tokenize() returns an opaque token and the last 4 digits only.
 * Test card 4000 0000 0000 0002 always gets declined, like real gateway sandboxes.
 */
function luhnValid(num) {
  let sum = 0;
  let dbl = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = Number(num[i]);
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

function brandOf(num) {
  if (/^4/.test(num)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'Mastercard';
  return 'Card';
}

function tokenize(cardNumber) {
  const declined = cardNumber === '4000000000000002';
  const token = (declined ? 'tok_fail_' : 'tok_') + crypto.randomBytes(12).toString('hex');
  return { token, last4: cardNumber.slice(-4), brand: brandOf(cardNumber) };
}

async function charge(token, amount) {
  if (!token || token.startsWith('tok_fail_')) {
    return { approved: false, reference: null, message: 'Card declined by issuer' };
  }
  return { approved: true, reference: 'GW-' + crypto.randomBytes(6).toString('hex').toUpperCase(), amount };
}

module.exports = { luhnValid, tokenize, charge };
