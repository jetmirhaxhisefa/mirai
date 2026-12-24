// Unit 58j (S1): what the sequences find in today's code and which row takes it away. A sequence that
// breaks a rule in one of these ways doesn't fail the test; any other way does. The row that fixes one
// deletes its line here, so it can't come back unseen. At the end of the unit the list is empty.
export const KNOWN = Object.freeze([
  { is: /^old-result: after (retry|session|restart|approve): build-handed-over, with no launch$/, what: 'a retry of a park after the hand-over goes back to in-progress, where the finished build is read as a stop (F312, F303 again)', row: 'S2' },
  { is: /^same-stop: after (retry|session): (build|fix)-(agent-failed|refused|error|needs-you), with no launch$/, what: 'only a build that ended blocked is set aside at a retry; one that timed out or said nothing is read again (F274 again)', row: 'S3' },
  { is: /^not-ours: (build refused|parked as): (epic|ticket)-busy$/, what: 'a ticket\'s own pushed start, after its branch was set aside, is taken for another machine\'s: it, or its whole epic, waits for nobody', row: 'S4' },
  { is: /^(forgotten|blocked-by-another): .*(its next step is (ship|land|rebase)|held by a stopped one)/, what: 'after a pause whose cause cleared, the ticket it stopped isn\'t taken again: the run waits, or ends as "nothing ready"', row: 'T1' },
  { is: /^decision: (red|build) launched while no decision on its plan$/, what: 'a crash between the automatic approval\'s file and its journal line: the plan is built with no approval on record', row: 'S3' },
]);
export const knownAs = (id) => KNOWN.find((k) => k.is.test(id)) ?? null;
