import './env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskAccount, QrError, readQr } from '../src/services/qr.js';
import { emvQr, tlv } from './fixtures.js';

const gcash = (extra: [string, string][] = []) =>
  emvQr([
    ['00', '01'],
    ['01', '11'],
    ['27', tlv('00', 'com.p2pqrpay') + tlv('01', 'GXCHPHM2XXX') + tlv('04', '09171234567')],
    ['53', '608'],
    ['58', 'PH'],
    ['59', 'MARIA SANTOS'],
    ['60', 'Manila'],
    ...extra,
  ]);

test('reads who a GCash QR code pays', () => {
  assert.deepEqual(readQr(gcash(), 'USD/PHP'), { bank: 'GCash', account: '09171234567', name: 'MARIA SANTOS', city: 'Manila' });
});

test('reads a Brazilian Pix key', () => {
  const qr = emvQr([['00', '01'], ['26', tlv('00', 'br.gov.bcb.pix') + tlv('01', 'ana@example.com')], ['53', '986'], ['58', 'BR'], ['59', 'ANA LIMA']]);
  assert.equal(readQr(qr, 'USD/BRL').account, 'ana@example.com');
});

test('refuses a code that was changed or cut short', () => {
  const qr = gcash();
  assert.throws(() => readQr(qr.slice(0, -1) + (qr.endsWith('0') ? '1' : '0'), 'USD/PHP'), QrError);
  assert.throws(() => readQr('hello', 'USD/PHP'), QrError);
});

test('refuses a code from another country', () => {
  assert.throws(() => readQr(gcash(), 'USD/BRL'), /country/);
});

test('refuses a one-time code or a fixed amount, since it cannot wait for a rate', () => {
  assert.throws(() => readQr(gcash([['54', '500.00']]), 'USD/PHP'), /one payment/);
  const charge = emvQr([['00', '01'], ['26', tlv('00', 'br.gov.bcb.pix') + tlv('25', 'pix.example.com/charge/1')], ['53', '986'], ['58', 'BR'], ['59', 'ANA LIMA']]);
  assert.throws(() => readQr(charge, 'USD/BRL'), /one payment/);
});

test('refuses countries it cannot pay yet', () => {
  assert.throws(() => readQr(gcash(), 'USD/TRY'), QrError);
});

test('masks account numbers on screen', () => {
  assert.equal(maskAccount('09171234567'), '••4567');
  assert.equal(maskAccount('ana@example.com'), 'an••@');
});
