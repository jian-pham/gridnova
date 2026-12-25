// The global build imports the CSS of the grid and the charts as text (tsup `loader: { '.css': 'text' }`).
declare module 'gridnova/style.css' {
  const css: string;
  export default css;
}
declare module 'gridnova-charts/style.css' {
  const css: string;
  export default css;
}
