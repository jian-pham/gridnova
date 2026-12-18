// Every test runs with the feature modules registered, as an app that imports `gridnova` does
// (tests that import a source file directly, such as the formula engine, need the functions).
// test/lite.test.ts loads `src/lite` in a fresh module graph to check the grid without them.
import '../src';
