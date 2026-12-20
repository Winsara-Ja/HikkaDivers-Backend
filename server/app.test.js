import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.js';
import { openStore } from './store.js';
import { hashPassword } from './passwords.js';
import { todayInHikkaduwa } from './booking-options.js';

test('booking validation, persistence, duplicate retries and admin session boundaries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hikka-api-'));
  const database = join(directory, 'test.sqlite');
  let db = openStore(database);
  let server;
  let base;
  async function serve() {
    server = createApp({ db, origin: null, secureCookies: false }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}/api`;
  }
  function post(path, body, headers = {}) {
    return fetch(`${base}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  try {
    const password = randomUUID();
    db.prepare('INSERT INTO admin VALUES (1, ?, ?)').run('test-admin', await hashPassword(password));
    await serve();
    assert.equal((await fetch(`${base}/admin/bookings`)).status, 401);
    const rejected = await post('bookings', { id: randomUUID(), name: 'A', date: '2028-02-30' });
    assert.equal(rejected.status, 422);
    assert.ok((await rejected.json()).fields.date);
    const booking = {
      id: randomUUID(), name: 'Test Diver', email: 'diver@example.test', date: todayInHikkaduwa(),
      groupSize: 2, experience: 'new', diveType: 'reef', notes: 'Morning preferred.',
    };
    assert.equal((await post('bookings', booking, { Origin: 'https://other.example.test' })).status, 403);
    assert.equal((await post('bookings', booking)).status, 201);
    assert.equal((await post('bookings', booking)).status, 201);
    assert.equal((await post('admin/login', { username: 'test-admin', password: 'wrong' })).status, 401);
    const login = await post('admin/login', { username: 'test-admin', password });
    assert.equal(login.status, 200);
    const cookieHeader = login.headers.get('set-cookie');
    assert.match(cookieHeader, /HttpOnly/);
    assert.match(cookieHeader, /SameSite=Strict/);
    const Cookie = cookieHeader.split(';')[0];

    await new Promise((resolve) => server.close(resolve));
    db.close();
    db = openStore(database);
    await serve();
    const beforeLogout = await fetch(`${base}/admin/bookings`, { headers: { Cookie } });
    assert.equal(beforeLogout.status, 200);
    assert.equal(beforeLogout.headers.get('cache-control'), 'no-store');
    const { bookings, hasNext } = await beforeLogout.json();
    assert.equal(hasNext, false);
    assert.equal(bookings.length, 1);
    assert.equal(bookings[0].id, booking.id);
    assert.equal(bookings[0].notes, booking.notes);
    assert.equal((await post('admin/logout', {}, { Cookie })).status, 204);
    assert.equal((await fetch(`${base}/admin/bookings`, { headers: { Cookie } })).status, 401);

    const renewed = await post('admin/login', { username: 'test-admin', password });
    const renewedCookie = renewed.headers.get('set-cookie').split(';')[0];
    db.exec('UPDATE sessions SET expires_at = 0');
    assert.equal((await fetch(`${base}/admin/bookings`, { headers: { Cookie: renewedCookie } })).status, 401);
  } finally {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('production gateway requires its credential and public HTTPS origin', async () => {
  const db = openStore(':memory:');
  const token = randomUUID();
  const site = 'https://diving.example.test';
  const server = createApp({ db, gatewayToken: token, origin: null, secureCookies: true }).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const gateway = {
      'x-hikka-gateway-token': token,
      'x-hikka-public-origin': site,
    };
    assert.equal((await fetch(`${base}/admin/bookings`)).status, 403);
    assert.equal((await fetch(`${base}/admin/bookings`, {
      headers: { ...gateway, 'x-hikka-public-origin': 'http://diving.example.test' },
    })).status, 403);
    assert.equal((await fetch(`${base}/admin/bookings`, { headers: gateway })).status, 401);
    assert.equal((await fetch(`${base}/admin/logout`, {
      method: 'POST', headers: { ...gateway, Origin: 'https://other.example.test' },
    })).status, 403);
    const logout = await fetch(`${base}/admin/logout`, { method: 'POST', headers: { ...gateway, Origin: site } });
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get('set-cookie'), /; Secure/);
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
