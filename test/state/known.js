// Unit 58j (S1): what the sequences find in today's code and which row takes it away. A sequence that
// breaks a rule in one of these ways doesn't fail the test; any other way does. The row that fixes one
// deletes its line here, so it can't come back unseen. At the end of the unit only what is left
// open on purpose is here, each with its finding; the runs count it apart.
export const KNOWN = Object.freeze([
  { is: /^known: F315: /, what: 'F315, open until after the proof: main merged into the epic twice by hand before the accept is refused for good', row: 'F315' },
]);
export const knownAs = (id) => KNOWN.find((k) => k.is.test(id)) ?? null;
