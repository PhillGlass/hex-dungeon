/**
 * regions.js
 *
 * Which region a floor belongs to (design-doc §2 "Piani e regioni"): a region is `Rules.generation.floorsPerRegion` (3) floors of dungeon and,
 * after them, its MINI TOWN, a floor with its own number: 1–3 and the town 4, 5–7 and the town 8… (design-doc §2 «Mini town»). The regions
 * come in the fixed order of data/regions-data.js; after the last one the descent starts again from the first. Pure functions of the floor number.
 *
 *   span()            the floors of a region, its town included (4)
 *   regionOf(floor)   the data of its region
 *   grade(floor)      `T`, the place of its region in the order (1, 2, 3…; a new cycle starts again from 1)
 *   positionIn(floor) 1, 2, 3: which floor of dungeon of its region it is; 4: its town
 *   isTown(floor)     whether it is the town of its region
 *   visitOf(floor)    which pass through a region it is, counting every region of every cycle from 0 (the secret door is drawn per visit)
 *   firstFloorOf(visit)  the number of the first floor of that pass
 */

window.Game = window.Game || {};

(function () {
  const per = () => window.Game.Rules.generation.floorsPerRegion;
  const span = () => per() + 1;

  const visitOf = (floor) => Math.floor((floor - 1) / span());

  /** `T`: 1 for the first region, 2 for the second…; a cycle that starts again counts again from 1. */
  const grade = (floor) => (visitOf(floor) % window.Game.RegionsData.length) + 1;

  const regionOf = (floor) => window.Game.RegionsData[grade(floor) - 1];

  const positionIn = (floor) => ((floor - 1) % span()) + 1;

  const isTown = (floor) => positionIn(floor) === span();

  const firstFloorOf = (visit) => visit * span() + 1;

  window.Game.Regions = { span, regionOf, grade, positionIn, isTown, visitOf, firstFloorOf };
})();
