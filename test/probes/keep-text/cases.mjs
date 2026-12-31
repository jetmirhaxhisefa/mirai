// The four tickets, each as it was when MIRAI planned it in a trial. `home`: the trial's home, only
// read. `launch`: that plan's own launch, whose record says what it was given. `base`: the integration
// commit then; `tip`: the epic's landed code, null when nothing had landed.
export const CLAUDE = '.mirai-probe-results/claude-code/2.1.339';
export const OLD = '9368f58f';
export const CASES = {
  'SAMPLE-632': { home: 'old-u58t-zDhT6F', launch: '20261225231020-66f39ade', epic: 'r58t-epic/SAMPLE-625', branch: 'r58t/integration', base: '44b699f', tip: '5ce6e9d34fd483c655de3ddb5c70edb1ff8f7731' },
  'SAMPLE-642': { home: 'u58t-20DGjv', launch: '20261230001121-d9074c2f', epic: 'r58w-epic/SAMPLE-641', branch: 'r58w/integration', base: '589d6d617f98375dc679e8efa04d6ff76eba84de', tip: null },
  'SAMPLE-653': { home: 'u58t-20DGjv', launch: '20261230114549-8d36d0b3', epic: 'r58w-epic/SAMPLE-648', branch: 'r58w/integration', base: 'b698ec0c66b3a0e8a0434f3a33a53d220048ab7e', tip: '1db30d1583834da4ef99c882fe53807e993a5959' },
  'SAMPLE-635': { home: 'old-u58t-sbCkyX', launch: '20261227125125-057a0036', epic: 'r58v-epic/SAMPLE-634', branch: 'r58v/integration', base: '5d5cd116bb95966202b57fb6f0e17eb899b75212', tip: null },
};
// Both sides of a ticket next to each other, so a stop leaves pairs.
export const RUNS = [1, 2].flatMap((n) => Object.keys(CASES).flatMap((ticket) => ['new', 'old'].map((arm) => ({ id: `${ticket}-${arm}-${n}`, ticket, arm }))));
