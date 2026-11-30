import { readJournal } from '../store/journal.js';
import { trustedConfig, trustedFile } from '../trust/snapshot.js';
import { trustedVerifySkill } from './verify-skill.js';

// The verify-<app> skill for a headless run (unit 49; D-37): rendered from the trust root's own
// files (the integration branch's config, feature map, journeys, compose files and MIRAI's
// template), each hashed against the manifest on the read, never from the committed
// .claude/skills/verify-<app>/SKILL.md; the approvals from the store's journal. Ivy's launch
// (unit 50) puts its text in her input. { name, text, from } or null.
export function headlessVerifySkill({ trust, store }) {
  const { events } = readJournal(store);
  return trustedVerifySkill({ trust, events, trustedFile, config: trustedConfig(trust) });
}
