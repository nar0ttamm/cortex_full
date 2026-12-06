const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classifyCampaignOutcome, canDialLead, clampAttempts, clampRetryMinutes } = require('../services/campaignPolicy');
const { inWindow, nextWindowStart, toE164, isValidPhone, zonesForLead } = require('../services/callingWindow');
const { chunkText, searchTerms } = require('../services/kbText');

test('search terms drop filler words and stay tsquery-safe', () => {
  assert.equal(searchTerms('What is the price of 3BHK?'), 'price:* | 3bhk:*');
  assert.equal(searchTerms('possession kab hai?'), 'possession:*');
  assert.equal(searchTerms("x'); DROP TABLE kb_chunks; --"), 'drop:* | table:* | kb:* | chunks:*');
  assert.equal(searchTerms('kya hai'), '');
  assert.match(searchTerms('कीमत क्या है'), /कीमत:\*/);
});
const { subscriptionState, effectiveLimits } = require('../services/entitlements');

const window = { start: '09:00', end: '20:00', days: [1, 2, 3, 4, 5, 6], last_dial_buffer_minutes: 0 };

test('india numbers normalise and validate', () => {
  assert.equal(toE164('9876543210'), '+919876543210');
  assert.equal(isValidPhone('9876543210'), true);
  assert.equal(isValidPhone('12345'), false);
  assert.deepEqual(zonesForLead({ phone: '+919876543210', metadata: {} }), ['Asia/Kolkata']);
});

test('calling window is monday to saturday 9 to 8 in the recipient zone', () => {
  const mondayMorning = new Date('2026-06-01T03:30:00Z'); // 09:00 IST, Monday
  const mondayEarly = new Date('2026-06-01T03:00:00Z'); // 08:30 IST
  const sunday = new Date('2026-06-07T06:00:00Z'); // 11:30 IST Sunday
  assert.equal(inWindow(mondayMorning, ['Asia/Kolkata'], window), true);
  assert.equal(inWindow(mondayEarly, ['Asia/Kolkata'], window), false);
  assert.equal(inWindow(sunday, ['Asia/Kolkata'], window), false);
  const next = nextWindowStart(sunday, ['Asia/Kolkata'], window);
  assert.ok(next && next.getTime() > sunday.getTime());
  assert.equal(inWindow(next, ['Asia/Kolkata'], window), true);
});

test('an explicit lead timezone overrides the country guess', () => {
  const zones = zonesForLead({ phone: '+919876543210', metadata: { timezone: 'Asia/Dubai' } });
  assert.deepEqual(zones, ['Asia/Dubai']);
});

test('campaign outcomes stop retries after success, rejection, or three attempts', () => {
  assert.equal(classifyCampaignOutcome({ outcome: 'interested', attemptCount: 1 }).retry, false);
  assert.equal(classifyCampaignOutcome({ outcome: 'not_interested' }).status, 'not_interested');
  assert.equal(classifyCampaignOutcome({ outcome: 'appointment_booked' }).status, 'meeting_booked');
  assert.equal(classifyCampaignOutcome({ outcome: 'callback' }).scheduleCallback, true);
  assert.equal(classifyCampaignOutcome({ outcome: 'do_not_call' }).status, 'opted_out');
  const third = classifyCampaignOutcome({ outcome: 'no_answer', attemptCount: 3, maxAttempts: 3 });
  assert.equal(third.retry, false);
  assert.equal(third.status, 'no_answer');
  const first = classifyCampaignOutcome({ outcome: 'no_answer', attemptCount: 1, maxAttempts: 3 });
  assert.equal(first.retry, true);
  assert.equal(first.consumeAttempt, true);
  const outage = classifyCampaignOutcome({ outcome: 'technical_failure', systemFailure: true, attemptCount: 1 });
  assert.equal(outage.consumeAttempt, false);
});

test('a lead outside the window or without consent is not dialed', () => {
  assert.equal(canDialLead({ campaignStatus: 'running', leadStatus: 'pending', inWindow: false }).reason, 'outside_window');
  assert.equal(canDialLead({ campaignStatus: 'paused', leadStatus: 'pending' }).ok, false);
  assert.equal(canDialLead({ campaignStatus: 'running', leadStatus: 'pending', consentAllowed: false }).reason, 'no_consent');
  assert.equal(canDialLead({ campaignStatus: 'running', leadStatus: 'pending', attemptCount: 3 }).reason, 'max_attempts');
  assert.equal(canDialLead({ campaignStatus: 'running', leadStatus: 'interested' }).reason, 'terminal');
  assert.equal(canDialLead({ campaignStatus: 'running', leadStatus: 'pending' }).ok, true);
});

test('attempt and retry settings cannot exceed the platform cap', () => {
  assert.equal(clampAttempts(9, 3), 3);
  assert.equal(clampRetryMinutes(5, { min_retry_minutes: 60, max_retry_minutes: 240 }), 60);
});

test('chunks keep a heading and stay bounded', () => {
  const text = `HEADING:\n${'Price is 80 lakh. '.repeat(80)}\n\nNEXT:\n${'Amenities include a pool. '.repeat(40)}`;
  const chunks = chunkText(text, { size: 500, overlap: 40 });
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.content.length >= 40));
  assert.equal(chunks[0].heading, 'HEADING:');
});

test('an expired trial cannot call and a paid period can', () => {
  const ended = subscriptionState({ subscription_status: 'trialing', trial_ends_at: '2020-01-01T00:00:00Z', settings: {} });
  assert.equal(ended.active, false);
  const paid = subscriptionState({ subscription_status: 'active', current_period_end: '2099-01-01T00:00:00Z', settings: {}, plan: 'starter' });
  assert.equal(paid.active, true);
  const limits = effectiveLimits({ plan: 'starter', settings: {} }, paid);
  assert.equal(limits.limits.ai_calls, 1000);
  assert.ok(limits.features.includes('campaigns'));
});
