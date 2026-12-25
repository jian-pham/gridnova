import '../../core/test/setup';
import { registerModules } from 'gridnova';
import { schedulerModule, timelineModule } from '../src';

// as an app does once, at its start
registerModules(timelineModule, schedulerModule);
