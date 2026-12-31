# BASCI - Bengal Amateur Sports Club of Ireland

The website of BASCI, a sports club in Dublin for players from anywhere: weekly football, tournaments, badminton, cricket and social nights.

![BASCI Logo](assets/images/logo.png)

## 🌟 What changes by itself

The homepage follows the date in Dublin (`js/today.js`), so it is different every day:

- the opening photo and headline (`js/hero.js`), and a countdown to the next bookable game
- "Take your spot": the next Wednesday and Saturday, with a shirt on the pitch for every place (`js/home.js`)
- which "More than football" door stands open, the penalty of the day and the closing picture
- the calendar, which opens on today and moves dates from "coming up" to "most recent" (`js/calendar.js`)

Add `?date=2027-01-02` to the homepage or events page address to see another day.

Movement shared by every page:

- `js/intro.js` is the page loader: the club crest is drawn, the tiger lands and the motto runs in. The full version plays on the first page of a visit and when the homepage is reloaded; other pages get a short one. Add `?intro` to an address to watch it again. Any key, click or scroll skips it.
- `js/motion.js` has the ball in the header and the pitch-side boards, whose Pause button stops everything that moves by itself.
- Visitors who ask their device for less movement get none of it.

Match day (everything here comes from Club Admin and is drawn by `js/matchday.js`, styles in `css/matchday.css`):

- **Line-ups on a pitch.** Once a football game is confirmed its teams are drawn in formation on the homepage and on the booking page. Captain/Coach can shuffle, move players and save; the website follows within a minute. The Website screen has a switch to keep teams back until "Show on website" is pressed.
- **Match report.** After a game Captain/Coach enters the score, Player of the match, stars (1 to 5) and a remark for each player. Stars and remarks start as suggestions and go public only on Publish. The optional switch "Stars by themselves" publishes the suggestions the morning after a game nobody reported on.
- **Player of the month.** Worked out from published reports, or chosen by hand in Club Admin.
- **Training plans.** A practice session gets a timed plan from the drill library in `backend/src/drills.js`. Captain/Coach can reorder, swap, edit, add their own drill or video. The YouTube links were checked on 31 December 2026: check them again now and then, a video can be taken down.
- **A player's own card** on the booking page: next game and team, last stars and remark, the coach's note, badges. Skill ratings stay inside Club Admin. Players who hid their name stay hidden everywhere.
- **A profile for every player in Club Admin** (`js/club/person-admin.js`, server `backend/src/person.js`): contact details, what they paid by week and by month, every payment, their games, stars and awards. It refreshes by itself while open. Contact details need the Players permission and money needs Money; a plain Captain/Coach sees how the player plays and nothing private.
- **Pop-up, weather, headlines, sounds.** The homepage pop-up shows the next game and next event once a day. Weather is from Open-Meteo (free, no key; only the place and date are sent). Headlines link to BBC Sport's football feed. Sounds are made in the browser by `js/sfx.js` (no audio files) and have a mute button. Each has a switch on the Website screen.

Where things are kept:

- **Games to book** come from Club Admin.
- **The weekly sessions and their usual places** are in `CLUB_WEEK` in `js/events-data.js`. A game opened in Club Admin replaces the plain entry on that day.
- **Tournaments, hikes, meet-ups and other big days** are one line each in `CLUB_EVENTS`, in the same file.

## 📁 Project Structure

```
index.html            Homepage
pages/                About, team, play, events, gallery, contact, join, jersey, payment, privacy
club-admin.html       Club Admin (games, players, payments, teams)
admin.html            Poster and formation tools
css/main.css          Imports the shared styles; home.css, tournament.css, club.css and admin.css are page-specific
js/                   Page scripts; js/club/ is booking, payments and Club Admin
assets/images/film/   Match photos. *-bg and *-fg are the two layers of an opening photo: hall and cut-out player
assets/video/         The match-day film and the five penalties, without sound or location data
backend/              Booking service (Cloudflare Worker)
```

## 🎨 Design System

### Colors

Defined in `css/variables.css`, taken from the club's own match photos.

| Token | Value | Used for |
|------|-------|-------|
| `--night` | `#08160f` | Dark sections |
| `--ink` | `#0d1f17` | Text and buttons on light |
| `--chalk` | `#f2f6f3` | Light sections, text on dark |
| `--volt` | `#d9f23c` | The match ball: main buttons on dark, live numbers |
| `--turf` | `#0f6b3a` | Links, weekly football |
| `--tango` | `#d23a12` | Tournaments |
| `--blue` | `#3b57d6` | Badminton, keyboard focus on light |

### Typography

One typeface, Archivo: stretched wide for headlines, normal for text, narrow for scoreboard numbers.

### Breakpoints

```css
--breakpoint-sm: 640px;   /* Small phones */
--breakpoint-md: 768px;   /* Tablets */
--breakpoint-lg: 1024px;  /* Laptops */
--breakpoint-xl: 1280px;  /* Desktops */
```

## 🚀 Getting Started

### Prerequisites

No build tools required! This is a pure HTML/CSS/JavaScript project.

### Running Locally

1. Clone the repository:
   ```bash
   git clone https://github.com/yourusername/lottery.git
   cd lottery
   ```

2. Open in a browser:
   - Simply open `index.html` in your browser
   - Or use a local server for best results:
   
   **Using Python:**
   ```bash
   python -m http.server 8000
   ```
   
   **Using Node.js:**
   ```bash
   npx serve
   ```
   
   **Using VS Code:**
   - Install "Live Server" extension
   - Right-click `index.html` → "Open with Live Server"

3. Navigate to `http://localhost:8000` (or the port shown)

## 💳 Club system (booking, payments, teams)

`backend/` is a Cloudflare Worker with a D1 database. It serves this website and its `/api`. On plain static hosting (such as GitHub Pages) the pages still work, but link to WhatsApp and the club's SumUp pages instead of booking online.

```bash
cd backend && npm install && npm run setup   # first time: creates .dev.vars and the local database
npm run dev                                  # http://localhost:8787, admin at /club-admin.html
npm test                                     # end-to-end tests
```

- A game starts by collecting players, who register and pay. The admin gets an alert when there are enough, books the pitch and confirms the game. One that is never confirmed is called off at its start time, and what players paid stays on their balance.
- Club Admin → Games holds the weekly games, events (tournaments, socials and so on) and the game log. Money holds payments, costs, memberships, jerseys and reports. Settings holds prices, plans and rules.
- `admin.html` (posters and formations) uses the same sign-in as Club Admin.
- The site runs in the club's own Cloudflare account (bengalsportsireland). The publishing tool is signed in to it separately, so start every command with `XDG_CONFIG_HOME=~/.config/basci-cloudflare`. To publish: `npx wrangler d1 migrations apply DB --remote` when there is a new file in `backend/migrations/`, then `npx wrangler deploy`. `sh backend/scripts/copy-secrets.sh` copies the four secret settings in `.dev.vars` to the live site without showing them.
- Club Admin has a **Website** page for the Super Admin: a notice on every page, contact details and links, the homepage's opening words, which parts show, and the people on the Our Team page (`backend/src/website.js`, `js/site.js`, `js/team.js`). **Settings** has a one-file backup of everything recorded. **Money, Costs** records any cost with its type, who paid, receipt number and note; a Captain/Coach can add what they spent on a game from that game's page, and the Super Admin gets an alert to pay them back.
- **Settings, Who can sign in** lets the Super Admin choose what each Captain/Coach login can use on top of games and events: Players, Money, Website (`staff.can`, checked on every request in `backend/src/index.js`). Refunds, deleting, merging, private links, prices, rules, logins and the backup always stay with the Super Admin.
- The club's address: `www.bascisports.com/*` and `bascisports.com/*` are attached to the site in Cloudflare, set once with `npx wrangler deploy --route "www.bascisports.com/*" --route "bascisports.com/*"`; later publishes keep them. They are not in `backend/wrangler.jsonc`, or the practice copy would answer as the live site. In Cloudflare's DNS, `www` must not point at Wix (`cdn3.wixdns.net`), or Wix answers in place of the site. The first address, `basci.basci-backend.workers.dev`, no longer exists: that site and its database were deleted on 31 Dec 2026, after the move.
- Search engines: `sitemap.xml` is written from the pages by `backend/scripts/sitemap.mjs` on every build, so don't edit it by hand. A new page in `pages/` needs its own title, description, `og:image` and `<link rel="canonical">` (without `.html`), or `noindex` to stay out. Pages open without `.html`; the old form is redirected.
- The admin password is in `backend/.dev.vars`. Never commit that file.
- Club Admin has two kinds of login. The Super Admin can do everything. A Captain/Coach runs games and events only, and never sees money, contacts or member details. Add them, or change their passwords, in Settings → Who can sign in.
- Events added in Club Admin are highlighted on the homepage and the Events page until they end (`js/highlights.js`). Members who agreed appear on the homepage and the Team page (`js/members.js`). Open pages pick up changes within a minute.
- The Saturday and Wednesday games add themselves four weeks ahead (`backend/src/weekly.js`, every ten minutes). Times, price and place are under Club Admin → Games → Every week, for both logins. A game that was moved or cancelled is never added again for the same date.
- `/g/<first 8 characters of a game's id>` is the short link for WhatsApp. It shows the game's name, time and price in the chat and opens it ready to pay (`backend/src/share.js`; preview pictures in `assets/images/share/`).
- Avatars are drawn in the browser (`js/club/profile.js`); the photo is never uploaded.
- Without SumUp keys, payments use a practice checkout that only works on localhost.
- To connect SumUp, put the secret key after `SUMUP_API_KEY=` in `backend/.dev.vars`, run `node scripts/sumup.mjs` in `backend/` (it finds the merchant code) and restart. Payments are then real, also on localhost. Empty `SUMUP_MERCHANT_CODE=` to go back to practice.
- Place search uses [Photon](https://photon.komoot.io) with OpenStreetMap data: free, no key, fair use only. If it is down, an Eircode or a Google Maps link still works.
- To bring in the old balances spreadsheet, see the notes at the top of `backend/scripts/import-sheet.py`. Its output is personal data and stays in `backend/private/`, which git ignores.

## 📝 Adding New Pages

### Step 1: Create the HTML file

Create a new file in the `pages/` directory:

```html
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="description" content="Your page description">
    <title>Page Title - BASCI</title>
    
    <!-- Google Fonts -->
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800;900&family=Oswald:wght@400;500;600;700&family=Poppins:wght@300;400;500;600;700&display=swap" rel="stylesheet">
    
    <!-- CSS -->
    <link rel="stylesheet" href="../css/main.css">
    
    <!-- Favicon -->
    <link rel="icon" type="image/png" href="../assets/images/logo.png">
</head>
<body>
    <!-- Page Loader -->
    <div class="page-loader" id="pageLoader">
        <div class="loader-content">
            <div class="loader-spinner"></div>
            <p>Loading BASCI...</p>
        </div>
    </div>

    <!-- Header (copy from existing page) -->
    
    <!-- Page Header -->
    <section class="page-header">
        <div class="page-header-bg">
            <video autoplay muted loop playsinline>
                <source src="../assets/videos/your-video.mp4" type="video/mp4">
            </video>
            <div class="page-header-overlay"></div>
        </div>
        <div class="container">
            <div class="page-header-content" data-animate="fade-up">
                <span class="page-badge">Badge Text</span>
                <h1>Page Title</h1>
                <p>Page description goes here.</p>
            </div>
        </div>
    </section>

    <!-- Your Content Here -->

    <!-- Footer (copy from existing page) -->

    <!-- JavaScript -->
    <script src="../js/main.js"></script>
</body>
</html>
```

### Step 2: Add navigation link

Update the navigation in all pages to include your new page:

```html
<li><a href="your-page.html" class="nav-link">Your Page</a></li>
```

## 🧩 Using Components

Copy a section from an existing page. The main building blocks:

- `.world` is a light section, `.world world--dark` a dark one. Buttons, lines and focus colours adjust by themselves.
- `.btn btn--primary`, `.btn btn--outline`, plus `btn--sm`, `btn--lg` and `btn--block`
- `.page-header` with a `.page-header__photo` for the top of an inner page, `.cta` with a `.cta__photo` for the bottom
- `data-animate` on an element fades it in as it scrolls into view

## 📱 Responsive Design

The site is built mobile-first with these breakpoints:

- **Mobile**: 0-639px (base styles)
- **Tablet**: 640px-767px
- **Small Laptop**: 768px-1023px
- **Desktop**: 1024px-1279px
- **Large Desktop**: 1280px+

## 🔧 Customization

### Changing Colors

Edit `css/variables.css`:

```css
:root {
    --color-primary: #1a5f2a;      /* Change main color */
    --color-secondary: #d4a012;    /* Change accent color */
    --color-accent: #e74c3c;       /* Change highlight color */
}
```

### Changing Fonts

1. Update Google Fonts link in HTML `<head>`
2. Update font families in `css/variables.css`:

```css
:root {
    --font-heading: 'Your Font', sans-serif;
    --font-body: 'Your Font', sans-serif;
}
```

### Adding New Animations

Add to `css/animations.css`:

```css
@keyframes your-animation {
    from {
        opacity: 0;
        transform: translateY(20px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

[data-animate="your-animation"].animate {
    animation: your-animation 0.6s ease-out forwards;
}
```

## 📞 Contact Information

- **Email**: bengalsportsireland@gmail.com
- **Phone**: +353-087-9912745
- **Facebook**: [BASCI Dublin](https://www.facebook.com/groups/BASCI.Dublin/)
- **YouTube**: [Bengal Sports Ireland](https://www.youtube.com/@bengalsportsireland)

## 📄 License

This project is created for the Bengal Amateur Sports Club of Ireland. All rights reserved.

---

Built with ❤️ for the Bengali community in Ireland
