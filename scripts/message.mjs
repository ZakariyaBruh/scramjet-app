// The optional message on birthday items, without Whop: what is kept of what is typed, which things carry one, that the
// artwork gains the line and nothing else changes without it, and that the artwork link carries it, signed.
//   node scripts/message.mjs
process.env.ART_SECRET ??= 'test-secret-for-message-checks';
const { cleanMessage, birthdayArt, LAYOUTS, LAYOUT_NAMES, MESSAGE_MAX } = await import('../src/lib/birthday-art.ts');
const { artName, artFor } = await import('../src/art.server.ts');
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

check('nothing typed is no message', cleanMessage('') === null && cleanMessage('   ') === null && cleanMessage(undefined) === null && cleanMessage(12) === null);
check('curly quotes and dashes become the keyboard\'s', cleanMessage('It’s “you” – always') === 'It\'s "you" - always', cleanMessage('It’s “you” – always'));
check('letters the lettering has no outline for are dropped', cleanMessage('Café 🌙 moon') === 'Caf moon', cleanMessage('Café 🌙 moon'));
check(`it stops at ${MESSAGE_MAX} characters`, cleanMessage('x'.repeat(100)).length === MESSAGE_MAX);

const carry = LAYOUT_NAMES.filter((n) => LAYOUTS[n].message);
const bare = LAYOUT_NAMES.filter((n) => !LAYOUTS[n].message);
check('the pin, the magnet and the cap carry none; the rest do', bare.sort().join() === 'cap,magnet,pin' && carry.length === LAYOUT_NAMES.length - 3, bare.join());
const note = 'Happy birthday, Sam';
for (const layout of LAYOUT_NAMES) {
  const plain = birthdayArt(layout, '1996-03-10');
  const withNote = birthdayArt(layout, '1996-03-10', note);
  if (LAYOUTS[layout].message) check(`${layout}: the line is drawn`, withNote.svg.length > plain.svg.length + 1000 && /viewBox/.test(withNote.svg));
  else check(`${layout}: a message changes nothing`, withNote.svg === plain.svg);
}
check('without a message the artwork is exactly as before', birthdayArt('poster-12x18', '1996-03-10').svg === birthdayArt('poster-12x18', '1996-03-10', '   ').svg);

const name = await artName('mug', '1996-03-10', 2000, 2000, note);
check('the link carries the message', /^mug~1996-03-10~2000x2000~[A-Za-z0-9_-]+~[0-9a-f]{24}\.svg$/.test(name), name);
const drawn = await artFor(name);
check('the link draws the artwork with the message', !!drawn && drawn.length > (await artFor(await artName('mug', '1996-03-10', 2000, 2000)) ?? '').length);
const plainName = await artName('mug', '1996-03-10', 2000, 2000);
check('a link made without a message has no message part, as before', /^mug~1996-03-10~2000x2000~[0-9a-f]{24}\.svg$/.test(plainName), plainName);
const [a, b, c, sealed, sig] = name.replace('.svg', '').split('~');
const forged = `${a}~${b}~${c}~${Buffer.from('Something else').toString('base64url')}~${sig}.svg`;
check('a message swapped into a signed link draws nothing', (await artFor(forged)) === null);
check('a bad signature draws nothing', (await artFor(name.replace(/[0-9a-f]\.svg$/, (m) => (m[0] === '0' ? '1' : '0') + '.svg'))) === null);
console.log(results.filter(Boolean).length + '/' + results.length + ' passed');
process.exit(results.every(Boolean) ? 0 : 1);
