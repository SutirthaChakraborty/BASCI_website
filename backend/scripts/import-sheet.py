"""Turn the club's old "Weekly Football Balances" spreadsheet into SQL for the new database.

    python3 -I scripts/import-sheet.py "<file>.xlsx" 2026 > private/import.sql

Every game, player, charge and payment is kept, so each player's balance matches the spreadsheet to the cent.
The output holds personal data: keep it in backend/private/, which is never committed. Needs openpyxl.
"""
import json, re, sys, uuid
from datetime import date
import openpyxl

path, year = sys.argv[1], int(sys.argv[2])
ws = openpyxl.load_workbook(path, data_only=True).active
MONTHS = {m: i + 1 for i, m in enumerate('jan feb mar apr may jun jul aug sep oct nov dec'.split())}
NS = uuid.UUID('6f1d8c1e-0d52-4c0b-9a64-7a6b61736369')
uid = lambda *k: str(uuid.uuid5(NS, '|'.join(map(str, k))))   # same input, same id: importing twice can't duplicate anything
q = lambda v: 'NULL' if v is None else str(v) if isinstance(v, (int, float)) else "'" + str(v).replace("'", "''") + "'"
num = lambda v: v if isinstance(v, (int, float)) else 0
out = []
def row(table, **f): out.append(f"INSERT INTO {table} ({', '.join(f)}) VALUES ({', '.join(map(q, f.values()))});")

label = next(r for r in range(2, ws.max_row + 1) if str(ws.cell(r, 1).value).strip() == 'Pitch Cost')
last = max(r for r in range(2, label) if ws.cell(r, 1).value)

# Columns run newest to oldest: "Played on ..." / "Balance as of ...". Some headings leave out the month, so take the nearest one after it.
games, month = [], None
for c in range(3, ws.max_column, 2):
    head = str(ws.cell(1, c).value or '')
    if not head.lower().startswith('played'): break
    both = f'{head} {ws.cell(1, c + 1).value or ""}'.lower()
    d = int(re.search(r'\d+', head)[0])
    m = re.search(r'\d+(?:st|nd|rd|th)?\s*(?:of\s+)?(' + '|'.join(MONTHS) + ')', both)
    if m: month = MONTHS[m[1]]
    elif games and d > games[-1][1].day: month = games[-1][1].month - 1   # e.g. "29th" to the right of "1st"
    games.append((c, date(year, month, d)))
opening_col = games[-1][0] + 2
assert 'carry' in str(ws.cell(1, opening_col).value).lower(), 'Opening balance column not found'
games.reverse()
assert all(a[1] < b[1] for a, b in zip(games, games[1:])), [str(g[1]) for g in games]

stamp = lambda d: f'{d}T12:00:00.000Z'
names = {}
people = []
for r in range(2, last + 1):
    name = ws.cell(r, 1).value
    if not name: continue
    name = re.sub(r'\s+', ' ', str(name)).strip()
    n = names[name.lower()] = names.get(name.lower(), 0) + 1
    if n > 1: name = f'{name} ({n})'
    pid = uid('person', name.lower())
    member = str(ws.cell(r, 2).value or '').strip().lower() == 'yes'
    people.append((r, pid, name, member))
    row('people', id=pid, name=name, member_flag=int(member), created_at=stamp(f'{year}-01-01'))

terms = {}
for c, d in games:
    pitch, sur, disc, heads, each = (num(ws.cell(label + i, c + 1).value) for i in range(5))
    played = [p for p in people if str(ws.cell(p[0], c).value or '').strip().lower() == 'yes']
    terms[c] = (each, disc)
    sid = uid('session', d)
    row('sessions', id=sid, sport='football', title='Weekly Football', starts_at=f'{d}T00:00', ends_at=f'{d}T23:59', venue='Not recorded', pricing='split', price_cents=round(each * 100),
        pitch_cost_cents=round(pitch * 100), capacity=max(1, len(played)), status='closed', settled_at=stamp(d), settle_note='sheet', source='sheet', created_at=stamp(d), confirmed_at=stamp(d))
    if pitch: row('expenses', id=f'pitch-{sid}', spent_on=str(d), category='Pitch hire', description=f'Weekly Football, {d:%d/%m/%Y}', amount_cents=round(pitch * 100), session_id=sid, created_at=stamp(d))

stats = dict(people=len(people), games=len(games), places=0, payments=0, paid=0, adjustments=0, adjusted=0)
for r, pid, name, member in people:
    def ledger(key, cents, kind, on, note, **more): row('ledger', id=uid('ledger', key, pid, on), person_id=pid, amount_cents=cents, kind=kind, note=note, on_date=str(on), created_at=stamp(on), **more)
    prev = round(num(ws.cell(r, opening_col).value) * 100)
    if prev: ledger('open', prev, 'opening', date(year, 1, 1), f'Carried over from {year - 1}')
    total = prev
    for c, d in games:
        cur = round(num(ws.cell(r, c + 1).value) * 100)
        each, disc = terms[c]
        rest = cur - prev
        if str(ws.cell(r, c).value or '').strip().lower() == 'yes':
            stats['places'] += 1
            bid = uid('booking', d, pid)
            share = round(each * (1 - disc if member else 1) * 100)
            if abs(rest + share) <= 2: share = -rest                    # rounding, not a payment
            rest += share
            row('bookings', id=bid, session_id=uid('session', d), person_id=pid, name=name, price_cents=share, status='confirmed', attended=1, created_at=stamp(d))
            if share: ledger('game', -share, 'game', d, f'Weekly Football, {d:%d/%m/%Y}', booking_id=bid); total -= share
        if rest > 2:
            pay = uid('payment', d, pid)
            row('payments', id=pay, person_id=pid, payer_name=name, kind='football', description='Payment (old spreadsheet)', amount_cents=rest, wallet=1, status='paid', method='sheet', created_at=stamp(d), paid_at=stamp(d), paid_on=str(d))
            ledger('pay', rest, 'payment', d, 'Payment (old spreadsheet)', payment_id=pay); stats['payments'] += 1; stats['paid'] += rest
        elif rest:
            ledger('adj', rest, 'adjustment', d, 'Correction (old spreadsheet)'); stats['adjustments'] += 1; stats['adjusted'] += rest
        total += rest
        prev = cur
    assert total == prev == round(num(ws.cell(r, 4).value) * 100), name
print('\n'.join(out))
print(json.dumps(stats | {'first': str(games[0][1]), 'last': str(games[-1][1])}), file=sys.stderr)
