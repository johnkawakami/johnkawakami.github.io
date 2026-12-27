/* ===== EVENT DISPATCHER (Observer Pattern) ===== */
/**
 * Lightweight pub/sub with milestone counting. Game modules emit events;
 * overlay triggers registered in config.js subscribe to them and decide
 * whether to fire an overlay based on counters or raw payloads.
 *
 * Event names are lowercase snake_case strings. Payloads are plain objects
 * carrying whatever context the emitter wants to share.
 *
 * Defined events:
 *   runner_freed        — { count: N }         total freed so far
 *   runner_caught       — { count: N }         total captured so far
 *   runner_killed       — { count: N }         total killed so far
 *   runner_jailed       — { count: N }         total sent to jail so far
 *   station_converted   — { count: N }         total stations by player
 *   npc_station_created — { count: N }         total stations by NPC conductor
 *   arsonist_killed     — { count: N }         total arsonists slain by anyone
 *   patrol_eliminated   — { count: N }         total patrols removed by fighters
 *   fighter_died        — { count: N }         total fighters killed
 *   station_burned      — { count: N }         total stations burned so far
 *   game_started        — {}                   game began
 *   game_over           — {}                   all runners accounted for
 */

const _listeners = {};  // eventName -> Array<{ fn, once, id }>
let _nextId = 0;

/**
 * Emit an event to all subscribers.
 * @param {string} name  Event name
 * @param {object} [payload] Arbitrary data passed to listeners
 */
function emitEvent(name, payload = {}) {
  const subs = _listeners[name];
  if (!subs) return;
  // Snapshot — listeners added during iteration won't fire this tick
  const snapshot = [...subs];
  const toRemove = [];
  for (const sub of snapshot) {
    sub.fn(payload);
    if (sub.once) toRemove.push(sub.id);
  }
  // Clean up one-shot listeners
  if (toRemove.length) {
    _listeners[name] = subs.filter(s => !toRemove.includes(s.id));
  }
}

/**
 * Subscribe to an event.
 * @param {string}   name   Event name
 * @param {Function} fn     Callback receiving the payload
 * @param {boolean}  [once] If true, unsubscribe after first fire
 * @returns {number} Subscription id (for manual removal via off())
 */
function onEvent(name, fn, once = false) {
  const id = ++_nextId;
  if (!_listeners[name]) _listeners[name] = [];
  _listeners[name].push({ fn, once, id });
  return id;
}

/**
 * Remove a subscription by id, or remove all for a given event.
 * @param {string}  name  Event name
 * @param {number}  [id]  Specific subscription id; omit to clear all
 */
function offEvent(name, id) {
  if (!id) {
    delete _listeners[name];
    return;
  }
  const subs = _listeners[name];
  if (!subs) return;
  _listeners[name] = subs.filter(s => s.id !== id);
}

/**
 * Milestone watcher: fires exactly once when a counter reaches a target value.
 * Returns a promise-like setup that wires up an onEvent listener internally.
 *
 * Usage:
 *   watchMilestone('runner_freed', 'count', 5, () => showOverlayFromFile('five-freed'));
 *
 * @param {string}   eventName  The event to listen on
 * @param {string}   key        Property in the payload to check (e.g. 'count')
 * @param {number}   target     The exact value to match
 * @param {Function} callback   Called once when the milestone is hit
 */
function watchMilestone(eventName, key, target, callback) {
  const subId = onEvent(eventName, (payload) => {
    if (payload[key] === target) {
      offEvent(eventName, subId);
      callback(payload);
    }
  });
}
