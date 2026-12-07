const config = require('../config');

const WAIT_MS = 15000;

async function waitUntilVoiceReady(cfg = config, fetchImpl = fetch) {
  const base = cfg.voiceServiceUrl;
  if (!base) throw new Error('Voice service not configured. Set VOICE_SERVICE_URL.');
  const expected = cfg.voiceContractVersion || 1;
  const deadline = Date.now() + WAIT_MS;
  let last = 'Voice service did not become ready.';
  while (Date.now() < deadline) {
    try {
      const res = await fetchImpl(`${base.replace(/\/$/, '')}/voice/prepare`, {
        method: 'POST',
        headers: { 'x-voice-secret': cfg.voiceSecret || '' },
        signal: AbortSignal.timeout(4000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        last = 'Voice service refused the prepare check.';
      } else if (Number(body.contract) < expected) {
        throw new Error('Voice service contract is older than this API. No call was placed.');
      } else if (body.draining) {
        last = 'Voice service is draining. No call was placed.';
      } else if (body.ready) {
        return body;
      } else {
        last = 'Voice service is not ready.';
      }
    } catch (err) {
      if (err.message && err.message.includes('contract')) throw err;
      last = 'Voice service did not respond.';
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(last);
}

module.exports = { waitUntilVoiceReady, WAIT_MS };
