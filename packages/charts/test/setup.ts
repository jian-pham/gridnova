import '../../core/test/setup';
import { registerModules } from 'gridnova';
import { chartsModule } from '../src';

// as an app does once, at its start
registerModules(chartsModule);
