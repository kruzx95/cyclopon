const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const dashboardSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'admin-dashboard.js'), 'utf8');

class FakeElement {
  constructor(tag, attrs = {}) {
    this.tagName = tag;
    this.dataset = { ...attrs };
    this.children = [];
    this.parent = null;
    this.style = {};
    this.textContent = '';
    this.innerHTML = '';
    this.removed = false;
  }
  appendChild(child) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  remove() {
    this.removed = true;
    if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this);
  }
  querySelectorAll(selector) {
    if (selector === '.event-card') return this.children.filter(c => c.tagName === 'event-card');
    return [];
  }
  querySelector(selector) {
    const match = /^\.event-card\[data-event-id="(\d+)"\]$/.exec(selector);
    if (match) return this.children.find(c => c.tagName === 'event-card' && String(c.dataset.eventId) === match[1]) || null;
    return null;
  }
  closest(selector) {
    if (selector === '.event-card') return this.parent && this.parent.tagName === 'event-card' ? this.parent : null;
    return null;
  }
}

test('deleting an event removes its card without scrolling the dashboard to top', async () => {
  const grid = new FakeElement('div');
  const activeCard = new FakeElement('event-card', { eventId: '11', eventActive: '1', riderCount: '3' });
  const finishedCard = new FakeElement('event-card', { eventId: '12', eventActive: '0', riderCount: '9' });
  grid.appendChild(activeCard);
  grid.appendChild(finishedCard);
  const deleteBtn = new FakeElement('button', { eventId: '11', eventName: 'Test Event' });
  activeCard.appendChild(deleteBtn);
  const indicator = new FakeElement('span');
  const elements = { eventsGrid: grid, activeRidersIndicator: indicator };

  const fetchCalls = [];
  const sandbox = {
    window: {
      scrollX: 0,
      scrollY: 640,
      scrollToCalls: [],
      scrollTo(x, y) { this.scrollToCalls.push([x, y]); }
    },
    confirm: () => true,
    showToast: () => {},
    fetch: async (url, opts) => {
      fetchCalls.push({ url, method: opts && opts.method });
      return { ok: true, json: async () => ({ success: true }) };
    },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    navigator: {},
    location: { pathname: '/winata' },
    document: {
      getElementById(id) { return elements[id] || null; },
      querySelector(selector) {
        const btn = /^\.btn-delete-event\[data-event-id="(\d+)"\]$/.exec(selector);
        if (btn) return grid.children.some(c => c.dataset.eventId === btn[1]) ? deleteBtn : null;
        const card = /^\.event-card\[data-event-id="(\d+)"\]$/.exec(selector);
        if (card) return grid.querySelector(selector);
        return null;
      }
    }
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.window = sandbox.window;

  vm.runInNewContext(
    dashboardSrc + '\n;renderAdminDashboard = async function(){ window.__rerenderCalled = (window.__rerenderCalled || 0) + 1; };',
    sandbox,
    { filename: 'admin-dashboard.js' }
  );

  await sandbox.window.confirmDeleteEvent(11, 'Test Event');

  assert.deepEqual(fetchCalls, [{ url: '/api/events/admin/11', method: 'DELETE' }]);
  assert.equal(sandbox.window.__rerenderCalled || 0, 0, 'delete must not full-rerender the dashboard');
  assert.equal(activeCard.removed, true);
  assert.equal(grid.children.some(c => c.dataset.eventId === '11'), false);
  assert.equal(grid.children.some(c => c.dataset.eventId === '12'), true);
  assert.match(indicator.textContent, /0 Rider Aktif/);
  assert.equal(sandbox.window.scrollY, 640);
  assert.equal(sandbox.window.scrollToCalls.every(([x, y]) => x === 0 && y === 640), true);
});
