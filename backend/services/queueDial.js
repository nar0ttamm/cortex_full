/**
 * The only statuses the worker is allowed to dial.
 * Failed and cancelled rows are never dialed. Retention deletes those after 30 days.
 */

const DIALABLE_STATUSES = ['queued', 'retry_scheduled'];

function isDialableStatus(status) {
  return DIALABLE_STATUSES.includes(String(status || ''));
}

module.exports = { DIALABLE_STATUSES, isDialableStatus };
