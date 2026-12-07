#!/bin/bash
# Builds one side of the changes tour: tour-mock/build.sh <before|after> <checkout of that version> <fixtures dir>
# Patches a copy of the checkout's src with tour-mock.ts, builds it under /changes-tour/<side>/ into this branch's
# public/changes-tour/<side>/, and adds that side's recorded fixtures.json.
set -euo pipefail
side=$1 src=$2 fixtures=$3
here=$(cd "$(dirname "$0")" && pwd); out=$here/../public/changes-tour/$side
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp -a "$src/." "$work/" 2>/dev/null; rm -rf "$work/node_modules"; ln -s "$src/node_modules" "$work/node_modules"
cp "$here/tour-mock.ts" "$work/src/tour-mock.ts"
python3 - "$work" <<'PY'
import re, sys
w = sys.argv[1]
p = f'{w}/src/main.tsx'; s = open(p).read()
s = "import { afterRender, tourReady } from './tour-mock'\n" + s
s = re.sub(r"createRoot\((.*?)\)\.render\(", r"void tourReady.then(() => { createRoot(\1).render(", s, count=1, flags=re.S)
s = s.rstrip() + "\n  afterRender()\n})\n"
open(p, 'w').write(s)
p = f'{w}/src/App.tsx'; s = open(p).read()
s = re.sub(r"import \{ ([^}]*) \} from 'wouter'", lambda m: "import { " + ", ".join(sorted(set(m.group(1).split(', ') + ['Router']))) + " } from 'wouter'", s, count=1)
assert s.count('<Routes />') == 1
s = s.replace('<Routes />', "<Router base={import.meta.env.BASE_URL.replace(/\\/$/, '')}><Routes /></Router>")
open(p, 'w').write(s)
PY
(cd "$work" && npx vite build --base="/changes-tour/$side/" --outDir "$out" --emptyOutDir --logLevel warn)
cp "$fixtures/fixtures.json" "$out/fixtures.json"
echo "$side: $(du -sh "$out" | cut -f1)"
