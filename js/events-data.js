/**
 * The club's dates. Add a line here and it appears on the calendar.
 *
 *   on     the date, "2027-08-15", or just the month, "2027-08", when the day is not known
 *   from   start and end time (optional)
 *   kind   football, tournament, badminton, cricket, women, hike or social
 *   photo  a picture in assets/images (optional)
 *
 * Games opened for booking are not listed here: they come from Club Admin by themselves.
 */
window.CLUB_EVENTS = [
    { on: '2025-03-09', kind: 'badminton', title: 'BASCI Badminton Tournament', where: 'Baldoyle Badminton Centre', note: 'Men’s, women’s and mixed doubles, singles and a trick shot challenge.' },
    { on: '2025-03-30', kind: 'cricket', title: 'Friendship Cup v Naas, first game', where: 'Co. Kildare' },
    { on: '2025-04-27', kind: 'cricket', title: 'Friendship Cup v Naas, second game', where: 'Co. Kildare', photo: 'club/poster-friendship-cup-2025.webp' },
    { on: '2025-05-04', kind: 'cricket', title: 'Friendship Cup v Naas, third game', where: 'Co. Kildare' },
    { on: '2025-06', kind: 'tournament', title: 'Roy Sinha Memorial Derby Cup, third edition', where: 'Trinity Donaghmede, Dublin 13', photo: 'club/poster-roy-sinha-derby-cup-2025.webp' },
    { on: '2025-11-16', kind: 'women', title: 'BASCI Women’s first event: yoga', note: 'Everyone went home with a club T-shirt.', photo: 'club/womens-yoga.webp' },
    { on: '2026-01-18', from: ['17:00', '21:00'], kind: 'social', title: 'BASCI Awards Night', where: 'Lucan Sarsfields GAA Club', note: 'Our first awards night.', photo: 'club/awards-night-trophies.webp' },
    { on: '2026-07', kind: 'tournament', title: 'FACE Cup, season 4', note: 'BASCI took a team to the FACE Cup.', photo: 'club/face-cup-2026.webp' },
    { on: '2026-08-07', from: ['18:00', null], kind: 'social', title: 'BASCI Rendezvous', where: 'Lucan Sarsfields GAA Club', note: 'The summer meet and greet: a quiz, music and a lot of food.', photo: 'club/rendezvous-2026.webp' },
    { on: '2026-08-16', from: ['16:00', null], kind: 'tournament', title: 'Roy Sinha Memorial Derby Cup, fourth edition', where: 'Trinity Donaghmede Astro, Dublin 13', photo: 'film/derby-2026-everyone.webp' },
    { on: '2026-09-20', from: ['10:00', null], kind: 'hike', title: 'Howth Cliff Walk', where: 'Howth, Co. Dublin', note: 'The club hike along the cliffs.', photo: 'club/howth.webp' },
    { on: '2026-11-22', from: ['10:00', '15:00'], kind: 'tournament', title: 'BASCI One Day Tournament', where: 'St Kevin’s FC, Dublin 11', note: 'Five teams, seven a side. Won by BASCI United.', photo: 'film/the-finalists.webp' }
];

/**
 * What happens every week, and where it usually is. weekday: 0 is Sunday, 3 is Wednesday, 6 is Saturday.
 * Once a game on that day is opened for booking in Club Admin, its real time, place and price show instead.
 */
window.CLUB_WEEK = [
    { weekday: 3, title: 'Coached session', kind: 'football', where: 'Astropark Tallaght', note: 'Practice with a coach. Sign-up opens about four weeks before.' },
    { weekday: 6, title: 'Saturday football', kind: 'football', where: 'Coolmine Sports & Leisure Centre, Clonsilla', note: 'The weekly game. Sign-up opens about four weeks before.' }
];
