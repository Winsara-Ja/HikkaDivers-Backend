export const experiences = [
  ['new', 'First-time diver'],
  ['certified', 'Certified and diving regularly'],
  ['returning', 'Certified and returning after a break'],
  ['mixed', 'Mixed experience in our group'],
  ['not-scuba', 'Not booking a scuba dive'],
];

export const diveTypes = [
  ['intro', 'Try scuba'],
  ['reef', 'Reef dive'],
  ['wreck', 'Wreck dive'],
  ['surfing', 'Surfing'],
  ['snorkeling', 'Snorkeling'],
  ['fishing', 'Fishing'],
  ['whale-watching', 'Whale watching'],
  ['guidance', 'Help me choose'],
];

export const todayInHikkaduwa = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
