// The global build imports the core CSS as text (tsup `loader: { '.css': 'text' }`).
declare module 'gridnova/style.css' {
  const css: string;
  export default css;
}
