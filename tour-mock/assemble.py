#!/usr/bin/env python3
"""Assembles public/changes-tour/tour.json and profiles.json from scenarios/*.json and hidden.json."""
import json, glob, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORDER = ['A-board', 'B-ticket1', 'C-ticket2', 'D-settings', 'E-overview', 'F-header-pages']
items, profiles = [], {}
for key in ORDER:
    f = f'{ROOT}/scenarios/{key}.json'
    if os.path.exists(f): items += json.load(open(f))
for f in sorted(glob.glob(f'{ROOT}/scenarios/profiles-*.json')): profiles.update(json.load(open(f)))
hidden = json.load(open(f'{ROOT}/tour-mock/hidden.json'))
tour = {'items': items, 'hidden': hidden}
for d in ('public', 'dist'):
    if os.path.isdir(f'{ROOT}/{d}/changes-tour'):
        json.dump(tour, open(f'{ROOT}/{d}/changes-tour/tour.json', 'w'), ensure_ascii=False)
        json.dump(profiles, open(f'{ROOT}/{d}/changes-tour/profiles.json', 'w'), ensure_ascii=False)
print(len(items), 'items,', sum(len(i['views']) for i in items), 'views,', len(hidden), 'hidden,', len(profiles), 'profiles')
