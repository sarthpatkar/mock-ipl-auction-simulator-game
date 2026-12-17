"""Build compact rating evidence from public CSV exports. See RATINGS.md."""
import csv, hashlib, json, sys
from collections import defaultdict
from pathlib import Path

def read(path, sep=','):
    with open(path, encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f, delimiter=sep))

roster = read('supabase/imports/2027.psv', '|')
# Each row is in roster order. A dash means the full name is already used.
aliases = """
RD Gaikwad|SV Samson|-|S Dube|-|RD Chahar|A Kamboj|D Brevis|-|AJ Hosein|J Overton|SN Khan|A Mhatre|-|RS Ghosh|S Gopal|-|-|-|-|TU Deshpande|-|N Rana|-|PR Veer
AR Patel|-|T Stubbs|-|-|-|DA Miller|KA Jamieson|L Ngidi|-|PP Shaw|V Nigam|M Tiwari|T Vijay|RR Pant|-|-|-|-|JD Unadkat|-|-|-|SU Parakh|-
-| -|JC Buttler|-|K Rabada|M Prasidh Krishna|B Sai Sudharsan|JO Holder|R Tewatia|-|GD Phillips|R Sai Kishore|T Banton|Arshad Khan (2)|-|J Yadav|-|-|MJ Suthar|N Sindhu|HV Patel|-|A Nortje|-|-
C Green|RK Singh|SP Narine|CV Varun|-|-|A Raghuvanshi|FH Allen|VG Arora|R Powell|TL Seifert|MK Pandey|AS Roy|-|PH Solanki|-|SR Dubey|BA Stokes|-|N Wadhera|RA Tripathi|S Joseph|-|-|Yudhvir Singh
N Pooran|MP Yadav|JP Inglis|-|A Badoni|-|MD Choudhary|-|-|AK Markram|Akash Singh|-|AA Kulkarni|DS Rathi|-|-|SM Curran|-|-|DL Chahar|SH Johnson|PVD Chameera|-|-|-
JJ Bumrah|SA Yadav|RG Sharma|-|-|WG Jacks|SE Rutherford|MJ Santner|SN Thakur|Q de Kock|RD Rickelton|C Bosch|-|-|RA Bawa|-|M Pathirana|-|-|-|-|-|-|-
SS Iyer|YS Chahal|MP Stoinis|-|BJ Dwarshuis|P Simran Singh|-|C Connolly|-|-|-|-|-|XC Bartlett|-|-|HH Pandya|-|TA Boult|-|RJ Gleeson|-|T Dahiya|-|Aman Hakim Khan
YBK Jaiswal|-|RA Jadeja|R Parag|JC Archer|-|-|N Burger|MD Shanaka|V Suryavanshi|D Ferreira|SS Mishra|SB Dubey|-|-|LG Pretorius|-|-|M Siddharth|-|-|-|-|-|-
V Kohli|JR Hazlewood|PD Salt|JM Sharma|RM Patidar|B Kumar|VR Iyer|Rasikh Salam|KH Pandya|-|TH David|-|D Padikkal|JA Duffy|N Thushara|R Shepherd|JM Cox|-|-|-|TK Curran|M Shahrukh Khan|-|-|-
H Klaasen|PJ Cummins|-|-|Nithish Kumar Reddy|S Arora|E Malinga|-|-|-|-|PP Hinge|-|-|R Smaran|-|KK Ahmed|NT Ellis|-|SD Hope|-|-|R Ravindra|SO Hetmyer|-
""".strip().replace('\n','|').split('|')
assert len(roster) == len(aliases) == 249
lookup = {p['name']:p['name'] for p in roster}
for p, short in zip(roster, aliases):
    short = short.strip()
    if short != '-':
        assert short not in lookup
        lookup[short] = p['name']
assert hashlib.sha256('|'.join(p['name'] for p in roster).encode()).hexdigest() == '141a79444345c36d10a6c443e120eea641a7344e688edb8a3833d2a82e95f2f5'
balls, fixtures = sys.argv[1:]
dates = {row['match_id']: row['date'] for row in read(fixtures)}
assert len(dates) == 1243 and sum(d.startswith('2026') for d in dates.values()) == 74
games = defaultdict(lambda: defaultdict(lambda:[0]*6))
with open(balls, encoding='utf-8-sig', newline='') as f:
    for x in csv.DictReader(f):
        if int(x['inning']) > 2: continue
        match = dates[x['match_id']] + ':' + x['match_id']
        bat = games[lookup.get(x['batter'])][match]
        bowl = games[lookup.get(x['bowler'])][match]
        bat[0] += int(x['batter_runs'])
        bat[1] += int(x['wides']) == 0
        bowl[2] += x['dismissal_kind'] in ('caught','bowled','lbw','caught and bowled','stumped','hit wicket')
        bowl[3] += int(x['is_legal_delivery'])
        bowl[4] += int(x['batter_runs']) + int(x['wides']) + int(x['noballs'])
        if x['player_out'] and x['dismissal_kind'] != 'retired hurt':
            games[lookup.get(x['player_out'])][match][5] += 1
def total(name, index):
    return sum(g[index] for date,g in games[name].items() if date.startswith('2026'))
assert total('Vaibhav Sooryavanshi',0) == 776
assert total('Kagiso Rabada',2) == 29
assert total('Shubman Gill',0) == 732
out = {}
for p in roster:
    history = sorted(games[p['name']].items())
    out[p['name']] = [[int(date[:4]),*v] for date,v in history]
print('No sample:',[n for n,s in out.items() if not s])
print('Season',sum(bool(s and s[-1][0]==2026) for s in out.values()), 'career',sum(map(bool,out.values())))
Path('supabase/imports/ipl-evidence.json').write_text(json.dumps(out,separators=(',',':'))+'\n',encoding='utf8')
