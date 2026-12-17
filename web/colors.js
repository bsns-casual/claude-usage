// Shared by the server, which accepts only these for groups, and the page, which offers them.
// In the order of the color wheel, as the Projects window shows them.
export const COLORS = {
  Pink: '#e24d8b', Orange: '#e76624', Gold: '#f2b03c', Green: '#3dcb3b', Teal: '#00a888', Mint: '#74efd3',
  Sky: '#2bbdf7', Blue: '#338ced', Purple: '#9887ef', Violet: '#8d33e8', Orchid: '#f592ee', Gray: '#b4b4ba',
};
export const GROUP_COLORS = Object.values(COLORS);
// A new group gets the first of these that's free. Each is as far as possible from those before it.
export const NEXT_COLORS = ['Blue', 'Gold', 'Pink', 'Mint', 'Teal', 'Orchid', 'Violet', 'Green', 'Orange', 'Sky', 'Purple', 'Gray']
  .map(name => COLORS[name]);
// No longer offered, but groups saved with them have to keep loading.
export const RETIRED_COLORS = ['#d28e05', '#0aac23', '#eb6263'];
export const MAX_GROUPS = 12; // past this, colors start to look alike
export const OUTSIDE_COLOR = '#77777f';
