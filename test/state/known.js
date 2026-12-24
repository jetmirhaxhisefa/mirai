// Unit 58j (S1): what the sequences find in today's code and which row takes it away. A sequence that
// breaks a rule in one of these ways doesn't fail the test; any other way does. The row that fixes one
// deletes its line here, so it can't come back unseen. At the end of the unit the list is empty.
export const KNOWN = Object.freeze([
]);
export const knownAs = (id) => KNOWN.find((k) => k.is.test(id)) ?? null;
