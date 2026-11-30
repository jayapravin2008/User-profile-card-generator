'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAppServer } = require('../server');
const {
  computeInitials,
  createHandle,
  processProfileInput,
  validateImageUrl
} = require('../lib/profileProcessor');

test('computeInitials and createHandle format names predictably', () => {
  assert.equal(computeInitials('Ada Lovelace'), 'AL');
  assert.equal(computeInitials('Plato'), 'PL');
  assert.equal(createHandle('Ada Lovelace'), '@ada-lovelace');
  assert.equal(createHandle('   '), '@member');
});

test('validateImageUrl accepts http/https and rejects unsafe protocols', () => {
  assert.deepEqual(validateImageUrl(''), { valid: true, normalized: '' });
  assert.equal(validateImageUrl('https://example.com/avatar.png').valid, true);
  assert.equal(validateImageUrl('javascript:alert(1)').valid, false);
  assert.equal(validateImageUrl('not-a-url').valid, false);
});

test('processProfileInput validates fields and returns enriched card with escaped HTML', () => {
  const invalid = processProfileInput({
    name: 'A',
    bio: 'Too short',
    imageUrl: 'ftp://example.com/pic.png'
  });

  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.name);
  assert.ok(invalid.errors.bio);
  assert.ok(invalid.errors.imageUrl);

  const valid = processProfileInput({
    name: 'Grace <Hopper>',
    role: 'Compiler Pioneer',
    location: 'New York',
    bio: 'Created the first linker and championed machine-independent programming languages.\n\nLoved debugging.',
    imageUrl: 'https://example.com/grace.png',
    accent: 'emerald'
  });

  assert.equal(valid.ok, true);
  assert.equal(valid.card.initials, 'GH');
  assert.equal(valid.card.handle, '@grace-hopper');
  assert.equal(valid.card.bioParagraphs.length, 2);
  assert.equal(valid.card.stats.wordCount, 11);
  assert.equal(valid.card.accent, 'emerald');
  assert.match(valid.card.cardHtml, /Grace &lt;Hopper&gt;/);
  assert.doesNotMatch(valid.card.cardHtml, /<Hopper>/);
});

test('HTTP server handles GET /, POST /api/profile, GET /api/profiles, and POST /profile', async (t) => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  // 1. Static assets and path traversal protection
  const indexRes = await fetch(`${baseUrl}/`);
  assert.equal(indexRes.status, 200);
  const indexHtml = await indexRes.text();
  assert.match(indexHtml, /Profile Card Studio/);

  const cssRes = await fetch(`${baseUrl}/styles.css`);
  assert.equal(cssRes.status, 200);
  assert.match(cssRes.headers.get('content-type') || '', /text\/css/);

  const jsRes = await fetch(`${baseUrl}/app.js`);
  assert.equal(jsRes.status, 200);

  const svgRes = await fetch(`${baseUrl}/sample-avatar.svg`);
  assert.equal(svgRes.status, 200);

  const traversalRes = await fetch(`${baseUrl}/../package.json`);
  assert.notEqual(traversalRes.status, 200);

  // 2. Malformed JSON returns 400
  const badJsonRes = await fetch(`${baseUrl}/api/profile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad json'
  });
  assert.equal(badJsonRes.status, 400);

  // 3. Validation error returns 400 with errors object
  const invalidRes = await fetch(`${baseUrl}/api/profile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '', bio: 'short', imageUrl: 'javascript:void(0)' })
  });
  assert.equal(invalidRes.status, 400);
  const invalidPayload = await invalidRes.json();
  assert.equal(invalidPayload.success, false);
  assert.ok(invalidPayload.errors.name);
  assert.ok(invalidPayload.errors.bio);
  assert.ok(invalidPayload.errors.imageUrl);

  // 4. Valid POST /api/profile returns 201 and formatted card
  const createRes = await fetch(`${baseUrl}/api/profile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Katherine Johnson',
      role: 'Orbital Mathematician',
      location: 'Hampton, VA',
      bio: 'Calculated orbital mechanics trajectories critical to the success of crewed spaceflights.',
      imageUrl: 'https://example.com/kj.jpg',
      accent: 'amber'
    })
  });
  assert.equal(createRes.status, 201);
  const createPayload = await createRes.json();
  assert.equal(createPayload.success, true);
  assert.equal(createPayload.card.handle, '@katherine-johnson');
  assert.equal(createPayload.card.initials, 'KJ');
  assert.equal(createPayload.meta.method, 'POST');
  assert.match(createPayload.card.cardHtml, /Katherine Johnson/);

  // 5. GET /api/profiles includes the created profile
  const listRes = await fetch(`${baseUrl}/api/profiles`);
  assert.equal(listRes.status, 200);
  const listPayload = await listRes.json();
  assert.equal(listPayload.count, 1);
  assert.equal(listPayload.profiles[0].id, createPayload.card.id);

  // 6. Form-urlencoded POST /profile returns rendered HTML card
  const formBody = new URLSearchParams({
    name: 'Alan Turing',
    bio: 'Formalized computation and algorithms with the Turing machine.',
    imageUrl: ''
  });
  const formRes = await fetch(`${baseUrl}/profile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString()
  });
  assert.equal(formRes.status, 201);
  const formHtml = await formRes.text();
  assert.match(formHtml, /Alan Turing/);
  assert.match(formHtml, /@alan-turing/);
});
