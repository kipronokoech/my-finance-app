/**
 * Masks statement text for diagnostics: keeps M-PESA's own wording, replaces
 * every other word with X and every digit with 9. Names, phone numbers,
 * receipt numbers and amounts never appear in a masked string.
 */

const KNOWN = new Set(
  `m-pesa mpesa statement customer name mobile number email address period request date summary transaction transactions
  type paid in out total send sent money received receive agent deposit withdrawal withdraw withdrawn lipa na paybill
  pay bill buy goods others other detailed receipt no completion time details status balance completed failed pending
  transfer to from of funds charge charges online merchant payment at till airtime purchase bundle bundles safaricom
  overdraft overdraw credit party od loan repayment m-shwari mshwari kcb lock savings reversal reversed business account
  acc page disclaimer verification code fuliza sms data the and for by on a an is this any all your you please contact
  via tel call terms conditions apply issued generated record records cost fee fees interest daily unknown buygoods
  sim card promotion bonga points redeem redemption utility service services customer's recipient sender
  b2c c2b b2b bank cash out outward inward via app pochi la biashara global mali investment unit trust`
    .split(/\s+/)
    .filter(Boolean),
);

function maskToken(token: string): string {
  if (token.includes('@')) return 'x@x';
  if (/\d/.test(token)) return token.replace(/[A-Z]/g, 'A').replace(/[a-z]/g, 'a').replace(/\d/g, '9');
  const m = token.match(/^([^\p{L}]*)([\p{L}'.-]*?)([^\p{L}]*)$/u);
  if (!m) return 'X';
  const [, lead, word, trail] = m;
  if (!word || KNOWN.has(word.toLowerCase().replace(/\.$/, ''))) return token;
  return `${lead}X${trail}`;
}

export function maskText(text: string): string {
  return text.split(/(\s+)/).map((part) => (/^\s*$/.test(part) ? part : maskToken(part))).join('');
}
