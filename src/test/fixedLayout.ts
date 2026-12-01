import { mapLayout } from '../config/map';

// Tests of game mechanics place units by position, so they run on the scenario written in
// the map file. The random layout has its own tests in src/map/matchLayout.test.ts.
mapLayout.mode = 'fixed';
