// The club's drill library and the automatic training plan. A plan is a list of drills with minutes that fill the session:
// warm-up, three blocks of practice, a small game, cool-down. Staff can change every part of it.
import { bad, int, optional, text } from './util.js';

/** phase: where it belongs in a session. q: words that find a good video of it.
 *  video: a link checked to exist on YouTube (31 Dec 2026), by: the channel that made it. Staff can put their own link on any drill. */
export const DRILLS = [
  { id: 'dynamic-warmup', phase: 'warmup', name: 'Dynamic warm-up', how: 'Jog across the pitch, then high knees, heel flicks, side steps, open and close the gate, and short sprints.', coach: 'Start slow and finish sharp. Nobody stretches cold.', q: 'football dynamic warm up routine', video: 'https://www.youtube.com/watch?v=uFzCTrY5shg', by: 'Progressive Soccer' },
  { id: 'rondo-warmup', phase: 'warmup', name: 'Rondo 5 v 2', how: 'Five on the outside keep the ball from two in the middle. Lose it and you swap in.', coach: 'Two touches at most. Open your body before the ball arrives.', q: 'rondo 5v2 football drill', video: 'https://www.youtube.com/watch?v=blPiTpQdZoM', by: 'Soccer Source Coaching' },
  { id: 'ball-mastery', phase: 'warmup', name: 'Ball mastery', how: 'A ball each in a small square: toe taps, sole rolls, inside-outside, pull-push. Change on the whistle.', coach: 'Small touches, head up between them.', q: 'ball mastery warm up football', video: 'https://www.youtube.com/watch?v=4sWJj59O-UA', by: 'Progressive Soccer' },
  { id: 'passing-gates', phase: 'warmup', name: 'Passing through gates', how: 'Pairs pass through as many cone gates as they can in a minute, never the same gate twice in a row.', coach: 'Move after every pass. Talk to your partner.', q: 'passing gates warm up football drill', video: 'https://www.youtube.com/watch?v=VbeasV7u_UQ', by: 'Teach PE' },

  { id: 'cone-dribbling', phase: 'technical', name: 'Dribbling through cones', how: 'Weave through a line of cones with both feet, turn at the end and sprint back with the ball.', coach: 'Keep the ball close enough to change direction at any moment.', q: 'cone dribbling drill football', video: 'https://www.youtube.com/watch?v=vnngDOCy9C8', by: 'Kreider Academy' },
  { id: 'first-touch', phase: 'technical', name: 'First touch in pairs', how: 'Partner serves by hand or foot: control with thigh, chest or foot and pass back. Ten each, then swap.', coach: 'Your first touch sets up the second. Take it away from pressure.', q: 'first touch drill football pairs', video: 'https://www.youtube.com/watch?v=UDJZ7V7sd9w', by: 'Fast Feet Home Soccer Workouts' },
  { id: 'one-v-one', phase: 'technical', name: '1 v 1 to small goals', how: 'Attacker against defender in a narrow channel. Score in the mini goal or dribble over the line.', coach: 'Attack the defender’s front foot, then change speed.', q: '1v1 attacking drill football', video: 'https://www.youtube.com/watch?v=dQc6o5fYdxY', by: 'The Coaching Manual' },
  { id: 'turns', phase: 'technical', name: 'Turns and changes of direction', how: 'Dribble to a cone and turn: inside hook, outside hook, drag-back, Cruyff. Accelerate out every time.', coach: 'Sell the turn with your shoulders. The burst after it matters most.', q: 'football turns drill cruyff drag back', video: 'https://www.youtube.com/watch?v=V4dn6Y1yp4g', by: 'Jack Folan - Club Kick' },
  { id: 'receive-on-the-turn', phase: 'technical', name: 'Receiving on the half-turn', how: 'In threes: the middle player checks away, receives side-on and plays forward to the other side.', coach: 'Look over your shoulder before the ball comes.', q: 'receiving on the half turn football drill', video: 'https://www.youtube.com/watch?v=I9D0iJxrvQU', by: 'Foot-Tech Academy' },

  { id: 'passing-square', phase: 'passing', name: 'Passing square', how: 'Players at four cones pass and follow their pass. Add a second ball, then one-twos at each corner.', coach: 'Pass to the back foot and follow at game speed.', q: 'passing square drill football pass and follow', video: 'https://www.youtube.com/watch?v=_JBXejijenw', by: 'The Online Football Academy' },
  { id: 'triangle-passing', phase: 'passing', name: 'Triangle passing', how: 'Three cones, three or four players. Pass, move to the next cone, and add a wall pass round the corner.', coach: 'Firm passes along the ground. Play with both feet.', q: 'triangle passing drill football', video: 'https://www.youtube.com/watch?v=w8PbZQHf83M', by: 'AD Football Training Videos' },
  { id: 'long-passing', phase: 'passing', name: 'Long passing in pairs', how: 'Pairs 25 to 30 metres apart drive and clip passes to each other: one touch to control, one to play.', coach: 'Lock the ankle and strike through the middle of the ball.', q: 'long passing technique drill football', video: 'https://www.youtube.com/watch?v=f6hm1n6JDEQ', by: 'AllAttack' },
  { id: 'third-man', phase: 'passing', name: 'Third-man runs', how: 'A plays into B, B sets it back, and C runs beyond to receive the through ball. Rotate positions.', coach: 'The runner goes as the set-back is played, not after.', q: 'third man run passing drill football', video: 'https://www.youtube.com/watch?v=Pi4lJNpeOpY', by: 'Onside - Training' },

  { id: 'possession-4v4-2', phase: 'possession', name: 'Possession 4 v 4 + 2', how: 'Two teams of four keep the ball in a grid with two neutral players who always play for the team in possession.', coach: 'Make the pitch big when you have it and small when you lose it.', q: '4v4+2 possession drill football', video: 'https://www.youtube.com/watch?v=wsPP_hPJ6oE', by: 'KS Performance' },
  { id: 'keep-ball-zones', phase: 'possession', name: 'Keep-ball across zones', how: 'Three zones. Make five passes in one end zone, then switch to the other end past the team in the middle.', coach: 'Be patient. Switch when the gap opens, not before.', q: 'three zone possession switching play drill', video: 'https://www.youtube.com/watch?v=3zfhRLXLyyY', by: 'KS Performance' },
  { id: 'rondo-4v2-transition', phase: 'possession', name: 'Rondo with transition', how: 'Four against two. When the two win it they break out to a mini goal while the four press at once.', coach: 'React in the first two seconds after the ball changes sides.', q: 'transition rondo drill football', video: 'https://www.youtube.com/watch?v=VwgfBW5LagE', by: 'Soccer Source Coaching' },

  { id: 'shooting-layoff', phase: 'finishing', name: 'Lay-off and shoot', how: 'Play into a team-mate at the edge of the box, take the lay-off and shoot first time. Both sides.', coach: 'Pick your corner before you strike. Low and across the keeper.', q: 'lay off and shoot finishing drill football', video: 'https://www.youtube.com/watch?v=uIoFWfrLDJc', by: 'Teach PE' },
  { id: 'crossing-finishing', phase: 'finishing', name: 'Crossing and finishing', how: 'Wide player dribbles and crosses. Two attackers time runs to the near and far post.', coach: 'Attackers arrive late and fast. Crosser picks an area, not a person.', q: 'crossing and finishing drill football', video: 'https://www.youtube.com/watch?v=xU0qLagETyU', by: 'The Coaching Manual' },
  { id: 'one-v-one-keeper', phase: 'finishing', name: '1 v 1 against the keeper', how: 'Start from the halfway side, run at the keeper and finish. Add a chasing defender to speed it up.', coach: 'Decide early: round the keeper or slot it. Don’t change your mind.', q: '1v1 finishing against goalkeeper drill', video: 'https://www.youtube.com/watch?v=ViqoUoLT3Dc', by: 'Progressive Soccer' },
  { id: 'two-v-one-goal', phase: 'finishing', name: '2 v 1 to goal', how: 'Two attackers against one defender and a keeper. Finish within eight seconds.', coach: 'Commit the defender, then release the pass.', q: '2v1 attacking drill to goal football', video: 'https://www.youtube.com/watch?v=TYECdqSrZNk', by: 'AD Football Training Videos' },

  { id: 'defending-1v1', phase: 'defending', name: 'Defending 1 v 1', how: 'Defender passes to the attacker and closes down. Win it and you score in the gate behind the attacker.', coach: 'Close fast, slow down, side-on, and show them one way.', q: '1v1 defending drill football jockeying', video: 'https://www.youtube.com/watch?v=GQn7tIZ1InE', by: 'England Football Learning' },
  { id: 'pressing-in-threes', phase: 'defending', name: 'Pressing in threes', how: 'Three press four across a grid. First player presses the ball, the other two cover the passing lanes.', coach: 'Press together or not at all. The nearest player sets the trigger.', q: 'pressing drill football small group', video: 'https://www.youtube.com/watch?v=GzUwGD5bZlQ', by: 'KS Performance' },
  { id: 'back-four-shape', phase: 'defending', name: 'Defensive shape', how: 'A back line shuffles across as the coach moves the ball: press, cover, balance, then squeeze up together.', coach: 'Stay connected: about ten metres between you.', q: 'back four defensive shape drill football', video: 'https://www.youtube.com/watch?v=P05XSNR59Wc', by: '360Player' },

  { id: 'small-sided-game', phase: 'game', name: 'Small-sided game', how: 'Two teams, small goals, no keepers. Three touches at most, then free play for the last five minutes.', coach: 'Use what we practised today. Praise it when you see it.', q: 'small sided game football training', video: 'https://www.youtube.com/watch?v=9ojC_3pd-3k', by: 'KS Performance' },
  { id: 'two-touch-game', phase: 'game', name: 'Two-touch game', how: 'A normal game where everyone has two touches. A goal scored with one touch counts double.', coach: 'Think before the ball reaches you.', q: 'two touch small sided game football' },
  { id: 'four-goal-game', phase: 'game', name: 'Four-goal game', how: 'Each team defends two mini goals and attacks two. Switching play is the quickest way to score.', coach: 'Heads up: if one side is crowded, the other goal is free.', q: 'four goal game football switching play', video: 'https://www.youtube.com/watch?v=hfE2uTCKw3A', by: 'WORLD CLASS COACHING' },
  { id: 'match-play', phase: 'game', name: 'Match play', how: 'Full game with the teams of the day. The coach stops it only once or twice to make a point.', coach: 'Enjoy it. Encourage the player next to you.', q: 'football training match play coaching points', video: 'https://www.youtube.com/watch?v=S_fJKncWyP8', by: 'England Football Learning' },

  { id: 'cooldown-stretch', phase: 'cooldown', name: 'Cool-down and stretch', how: 'Easy jog and walk, then hold each stretch for 20 seconds: calves, hamstrings, quads, groin, hips.', coach: 'Breathe out slowly. This is what saves your legs for next week.', q: 'football cool down stretching routine', video: 'https://www.youtube.com/watch?v=yPIXhMuibXw', by: 'Hospital for Special Surgery' },
  { id: 'cooldown-keepy', phase: 'cooldown', name: 'Keepy-uppy circle and chat', how: 'Keep the ball up as a group while the heart rate comes down, then two minutes on what went well.', coach: 'Everyone says one thing a team-mate did well.', q: 'football cool down fun game', video: 'https://www.youtube.com/watch?v=hQDiCkmBP6A', by: 'YFutbol' },
];
const BY_ID = new Map(DRILLS.map((d) => [d.id, d]));
export const PHASES = { warmup: 'Warm-up', technical: 'Technique', passing: 'Passing', possession: 'Possession', finishing: 'Finishing', defending: 'Defending', game: 'Game', cooldown: 'Cool-down' };

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const minutesOf = (s) => Math.max(20, Math.round((new Date(`${s.ends_at}:00Z`) - new Date(`${s.starts_at}:00Z`)) / 60000) || 60);
const five = (n) => Math.max(5, Math.round(n / 5) * 5);
const VIDEO = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/watch\?(?:[^#\s]*&)?v=|youtu\.be\/)([\w-]{11})(?:[?&#][^\s]*)?$/;
const search = (words) => `https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`;

/** A plan that fills the session, different each week: the same game always gets the same plan until someone changes it. */
export function autoPlan(s, salt = 0) {
  const total = minutesOf(s), seed = hash(s.id) + salt;
  const pick = (phase, n = 0) => { const list = DRILLS.filter((d) => d.phase === phase); return list[(seed + n) % list.length]; };
  const warm = five(total * 0.15), cool = 5, game = five(total * 0.25);
  const blocks = [pick('technical'), pick(seed % 2 ? 'passing' : 'possession', 1), pick((seed >> 1) % 2 ? 'finishing' : 'defending', 2)];
  let left = Math.max(15, total - warm - cool - game);
  const each = Math.max(5, Math.floor(left / 3 / 5) * 5);
  const plan = [{ ...pick('warmup'), minutes: warm }, ...blocks.map((d) => ({ ...d, minutes: each })), { ...pick('game', 3), minutes: game + Math.max(0, left - each * 3) }, { ...pick('cooldown', 4), minutes: cool }];
  return plan.map(({ id, minutes }) => ({ id, minutes }));
}

/** What staff sent: checked, and kept small. A drill from the library keeps its id; anything else is the club's own. */
export function checkPlan(list) {
  if (!Array.isArray(list) || !list.length || list.length > 12) throw bad('A plan has between 1 and 12 parts.');
  return list.map((d) => {
    const known = d?.id ? BY_ID.get(d.id) : null;
    if (d?.id && !known) throw bad('That drill is not in the library.');
    const item = { id: known ? known.id : null, minutes: int(d?.minutes, 'Minutes', 1, 180) };
    const name = optional(d?.name, 'The name', 80); if (!known && !name) throw bad('Give your own drill a name.');
    if (name && name !== known?.name) item.name = name;
    const how = optional(d?.how, 'What to do', 400); if (how && how !== known?.how) item.how = how;
    const note = optional(d?.note, 'The note', 200); if (note) item.note = note;
    if (d?.video) { const m = text(d.video, 'The video link', 200).match(VIDEO); if (!m) throw bad('Paste a YouTube link, like https://www.youtube.com/watch?v=…'); item.video = `https://www.youtube.com/watch?v=${m[1]}`; }
    return item;
  });
}

/** The plan as the website and Club Admin show it: every part with its words, minutes and a video to watch. */
export function resolvePlan(s) {
  let saved = null;
  try { saved = s.plan ? JSON.parse(s.plan) : null; } catch { saved = null; }
  const list = Array.isArray(saved) && saved.length ? saved : autoPlan(s);
  let at = 0;
  return {
    auto: !(Array.isArray(saved) && saved.length), minutes: minutesOf(s),
    parts: list.map((d) => {
      const lib = d.id ? BY_ID.get(d.id) : null, name = d.name || lib?.name || 'Drill';
      const part = { id: lib?.id || null, name, phase: lib?.phase || 'technical', minutes: d.minutes, from: at, how: d.how || lib?.how || '', coach: lib?.coach || '', note: d.note || '', video: d.video || lib?.video || null, by: d.video ? null : lib?.by || null, search: search(lib?.q || `${name} football drill`) };
      at += d.minutes;
      return part;
    }),
  };
}
