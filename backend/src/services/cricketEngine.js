export const MAX_OVERS = 20;
export const MAX_BALLS_PER_INNINGS = MAX_OVERS * 6;
export const MAX_WICKETS = 10;

const BATSMEN = [
  'R. Sharma',
  'V. Kohli',
  'S. Gill',
  'S. Yadav',
  'H. Pandya',
  'R. Jadeja',
  'KL Rahul',
];

const BOWLERS = [
  'P. Cummins',
  'M. Starc',
  'J. Hazlewood',
  'A. Zampa',
  'G. Maxwell',
];

const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'run out', 'stumped'];

export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, legalBalls);
  const overs = Math.floor(safeBalls / 6);
  const balls = safeBalls % 6;
  return `${overs}.${balls}`;
}

export function calculateRunRate(totalRuns, legalBalls) {
  if (!legalBalls || legalBalls <= 0) {
    return 0;
  }
  return Number(((totalRuns * 6) / legalBalls).toFixed(2));
}

export function getOverAndBall(legalBallsBefore, legalDelivery) {
  if (!legalDelivery) {
    const overNumber = Math.floor(legalBallsBefore / 6);
    const ballNumber = (legalBallsBefore % 6) + 1;
    return { overNumber, ballNumber };
  }
  const overNumber = Math.floor(legalBallsBefore / 6);
  const ballNumber = (legalBallsBefore % 6) + 1;
  return { overNumber, ballNumber };
}

export function applyDelivery(state, delivery) {
  const totalRuns = state.totalRuns + delivery.batsmanRuns + delivery.extras;
  const wickets = Math.min(MAX_WICKETS, state.wickets + (delivery.isWicket ? 1 : 0));
  const legalBalls = Math.min(
    MAX_BALLS_PER_INNINGS,
    state.legalBalls + (delivery.legalDelivery ? 1 : 0)
  );

  const inningsEnded = wickets >= MAX_WICKETS || legalBalls >= MAX_BALLS_PER_INNINGS;
  const targetChased =
    state.innings === 2 &&
    state.targetRuns !== null &&
    state.targetRuns !== undefined &&
    totalRuns >= state.targetRuns;

  const matchEnded = state.innings === 2 && (inningsEnded || targetChased);

  return {
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    inningsEnded,
    matchEnded,
  };
}

export function generateRealisticDelivery(seq = 1) {
  const batsman = BATSMEN[seq % BATSMEN.length];
  const bowler = BOWLERS[Math.floor(seq / 6) % BOWLERS.length];
  const roll = Math.random();

  if (roll < 0.28) {
    return {
      batsman,
      bowler,
      batsmanRuns: 0,
      extras: 0,
      totalRuns: 0,
      extraType: null,
      isWicket: false,
      wicketType: null,
      legalDelivery: true,
      commentary: `${bowler} to ${batsman}, no run. Good length delivery defended solidly.`,
    };
  }
  if (roll < 0.56) {
    return {
      batsman,
      bowler,
      batsmanRuns: 1,
      extras: 0,
      totalRuns: 1,
      extraType: null,
      isWicket: false,
      wicketType: null,
      legalDelivery: true,
      commentary: `${bowler} to ${batsman}, 1 run. Tucked into the gap for a quick single.`,
    };
  }
  if (roll < 0.68) {
    return {
      batsman,
      bowler,
      batsmanRuns: 2,
      extras: 0,
      totalRuns: 2,
      extraType: null,
      isWicket: false,
      wicketType: null,
      legalDelivery: true,
      commentary: `${bowler} to ${batsman}, 2 runs. Driven through the covers, they come back for two.`,
    };
  }
  if (roll < 0.71) {
    return {
      batsman,
      bowler,
      batsmanRuns: 3,
      extras: 0,
      totalRuns: 3,
      extraType: null,
      isWicket: false,
      wicketType: null,
      legalDelivery: true,
      commentary: `${bowler} to ${batsman}, 3 runs. Great running between the wickets!`,
    };
  }
  if (roll < 0.83) {
    return {
      batsman,
      bowler,
      batsmanRuns: 4,
      extras: 0,
      totalRuns: 4,
      extraType: null,
      isWicket: false,
      wicketType: null,
      legalDelivery: true,
      commentary: `${bowler} to ${batsman}, FOUR! Cracked through extra cover to the boundary.`,
    };
  }
  if (roll < 0.90) {
    return {
      batsman,
      bowler,
      batsmanRuns: 6,
      extras: 0,
      totalRuns: 6,
      extraType: null,
      isWicket: false,
      wicketType: null,
      legalDelivery: true,
      commentary: `${bowler} to ${batsman}, SIX! Massive hit over long-on!`,
    };
  }
  if (roll < 0.94) {
    const wicketType = WICKET_TYPES[seq % WICKET_TYPES.length];
    return {
      batsman,
      bowler,
      batsmanRuns: 0,
      extras: 0,
      totalRuns: 0,
      extraType: null,
      isWicket: true,
      wicketType,
      legalDelivery: true,
      commentary: `OUT! ${bowler} to ${batsman}, ${wicketType}! Big breakthrough!`,
    };
  }
  if (roll < 0.965) {
    return {
      batsman,
      bowler,
      batsmanRuns: 0,
      extras: 1,
      totalRuns: 1,
      extraType: 'wide',
      isWicket: false,
      wicketType: null,
      legalDelivery: false,
      commentary: `${bowler} to ${batsman}, WIDE. Drifts down the leg side.`,
    };
  }
  if (roll < 0.985) {
    return {
      batsman,
      bowler,
      batsmanRuns: 0,
      extras: 1,
      totalRuns: 1,
      extraType: 'noball',
      isWicket: false,
      wicketType: null,
      legalDelivery: false,
      commentary: `${bowler} to ${batsman}, NO BALL! Overstepped the crease.`,
    };
  }
  if (roll < 0.993) {
    return {
      batsman,
      bowler,
      batsmanRuns: 0,
      extras: 1,
      totalRuns: 1,
      extraType: 'bye',
      isWicket: false,
      wicketType: null,
      legalDelivery: true,
      commentary: `${bowler} to ${batsman}, 1 bye. Beats the bat and keeper.`,
    };
  }
  return {
    batsman,
    bowler,
    batsmanRuns: 0,
    extras: 1,
    totalRuns: 1,
    extraType: 'legbye',
    isWicket: false,
    wicketType: null,
    legalDelivery: true,
    commentary: `${bowler} to ${batsman}, 1 leg bye. Off the pads into the leg side.`,
  };
}
