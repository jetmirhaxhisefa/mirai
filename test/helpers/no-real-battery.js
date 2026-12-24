// Unit 58i (58i-18): the test suite never reads the real battery (a suite at 19% once failed four
// baseline tests on the 20% rule). Loaded by `npm test` (--import) before any test file: MIRAI's
// default power reader then answers "on the charger" (src/platform/power.js, testPower). A test
// that is about the battery passes its own reader, which is always used as given.
process.env.MIRAI_TEST_POWER ??= 'ac';
