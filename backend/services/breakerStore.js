const { emptyState, recordProbeResult } = require('./circuitBreaker');

let state = emptyState();

function get() {
  return state;
}

function set(next) {
  state = next;
  return state;
}

function noteProbe(success) {
  state = recordProbeResult(state, success);
  return state;
}

module.exports = { get, set, noteProbe };
